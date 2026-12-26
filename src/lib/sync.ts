// Shared books: a copy of the book lives on each device and syncs through Supabase functions
// (supabase/shared-books.sql). Every call carries this device's secret member key for that book.
import { useEffect, useRef, useState } from "react";
import { emptyKitchen, type Kitchen, MEALS, type PlanItem } from "@/lib/plan";
import { parseJson, type Recipe } from "@/lib/recipe";

const API = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
/** Shared books only show up in builds that have a sync server configured. */
export const SYNC = Boolean(API && KEY);

export type Role = "owner" | "editor" | "viewer";
export type Book = { id: string; key: string; role: Role; name: string };
export type Member = { id: string; name: string; role: Role };
type Item = { id: string; kind: "recipe" | "kitchen"; data: unknown; deleted?: boolean };

export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: KEY!, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  } catch {
    throw new Error("Can't reach the shared book. Check your internet connection.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ?? "The shared book didn't answer. Try again in a moment.");
  return body as T;
}

const toBook = (o: { book_id: string; key: string; role: Role; name: string }): Book => ({ id: o.book_id, key: o.key, role: o.role, name: o.name });
export const createBook = async (name: string, me: string) => toBook(await rpc("rb_create_book", { book_name: name, member_name: me }));
/** Accepts the whole invite link or just the code after #join=. */
export const joinBook = async (link: string, me: string) => toBook(await rpc("rb_join", { invite_code: link.trim().replace(/^.*#join=/, ""), member_name: me }));

// Links open the web app, which works for anyone; the desktop app also accepts them pasted into Join.
const APP = location.protocol.startsWith("http") && !/^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? location.origin + location.pathname : "https://pixcel-pirate.github.io/RecipeBook/";
export const inviteLink = async (b: Book, role: "editor" | "viewer") => `${APP}#join=${await rpc<string>("rb_invite", { member_key: b.key, invite_role: role })}`;

/** Shared data is untrusted: coerce it to the Kitchen shape so a bad value can't crash the app. */
export function toKitchen(d: any): Kitchen {
  const k = emptyKitchen();
  if (!d || typeof d !== "object") return k;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  if (Array.isArray(d.plan))
    k.plan = d.plan.filter((p: any) => p && /^\d{4}-\d\d-\d\d$/.test(p.date) && MEALS.includes(p.meal)).map((p: any): PlanItem => ({
      id: s(p.id) || crypto.randomUUID(), date: p.date, meal: p.meal, servings: Math.max(1, Number(p.servings) || 1),
      ...(p.recipeId ? { recipeId: s(p.recipeId) } : {}), ...(p.note ? { note: s(p.note) } : {}),
    }));
  if (Array.isArray(d.manual)) k.manual = d.manual.filter((m: any) => m && s(m.name)).map((m: any) => ({ id: s(m.id) || crypto.randomUUID(), name: s(m.name), aisle: s(m.aisle) || "Other" }));
  if (Array.isArray(d.checked)) k.checked = d.checked.filter((c: unknown) => typeof c === "string");
  if (d.aisleOf && typeof d.aisleOf === "object") for (const [n, a] of Object.entries(d.aisleOf)) if (typeof a === "string") k.aisleOf[n] = a;
  return k;
}

export type SyncState = { status: "loading" | "synced" | "saving" | "offline" | "removed"; error: string };

/**
 * Keeps one shared book in step with the server: pulls changes every 15 seconds (and when the app comes back
 * into view), and pushes local edits a moment after they happen. Each recipe syncs on its own; the plan and
 * shopping list sync as one piece. The last save wins.
 * ponytail: polling, not realtime; edits made while offline are sent with the next edit after reconnecting.
 */
export function useBookSync(book: Book | null, recipes: Recipe[], setRecipes: (r: Recipe[]) => void, kitchen: Kitchen, setKitchen: (k: Kitchen) => void): SyncState {
  const [state, setState] = useState<SyncState>({ status: "loading", error: "" });
  const snap = useRef(new Map<string, string>()); // what the server has, as JSON ("null" = deleted)
  const since = useRef<string | null>(null);
  const cur = useRef({ recipes, kitchen, setRecipes, setKitchen });
  cur.current = { recipes, kitchen, setRecipes, setKitchen };
  const ready = state.status !== "loading" && state.status !== "removed";

  useEffect(() => {
    if (!book) return;
    snap.current = new Map();
    since.current = null;
    let first = true, stop = false;
    setState({ status: "loading", error: "" });
    async function pull() {
      if (document.hidden && !first) return;
      try {
        const from = since.current && new Date(Date.parse(since.current) - 30_000).toISOString(); // overlap: late commits
        const res = await rpc<{ now: string; items: Item[] }>("rb_pull", { member_key: book!.key, since: from });
        if (stop) return;
        since.current = res.now;
        let { recipes: rs, kitchen: k } = cur.current;
        let changedR = false, changedK = false;
        for (const it of res.items) {
          const rec = it.kind === "recipe" && !it.deleted ? parseJson(JSON.stringify(it.data))[0] : undefined;
          const value = it.kind === "kitchen" ? (it.deleted ? emptyKitchen() : toKitchen(it.data)) : rec ?? null;
          const json = JSON.stringify(value);
          const before = snap.current.get(it.id);
          if (before === json) continue;
          snap.current.set(it.id, json);
          const local = JSON.stringify(it.kind === "kitchen" ? k : rs.find((r) => r.id === it.id) ?? null);
          if (!first && book!.role !== "viewer" && before !== undefined && local !== before) continue; // an unsaved local edit wins; it's pushed next
          if (it.kind === "kitchen") { k = value as Kitchen; changedK = true; }
          else {
            const i = rs.findIndex((r) => r.id === it.id);
            rs = rec ? (i < 0 ? [rec, ...rs] : rs.map((r) => (r.id === it.id ? rec : r))) : rs.filter((r) => r.id !== it.id);
            changedR = true;
          }
        }
        if (changedR) cur.current.setRecipes(rs);
        if (changedK) cur.current.setKitchen(k);
        first = false;
        setState((s) => (s.status === "saving" ? s : { status: "synced", error: "" }));
      } catch (e) {
        if (stop) return;
        const msg = (e as Error).message;
        setState(/not a member/.test(msg) ? { status: "removed", error: "You're no longer in this book." } : { status: first ? "loading" : "offline", error: msg });
      }
    }
    pull();
    const t = setInterval(pull, 15_000);
    const onShow = () => !document.hidden && pull();
    document.addEventListener("visibilitychange", onShow);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [book?.id, book?.key]);

  useEffect(() => {
    if (!book || book.role === "viewer" || !ready) return;
    const t = setTimeout(async () => {
      const items: Item[] = [];
      const ids = new Set<string>();
      for (const r of recipes) { ids.add(r.id); if (snap.current.get(r.id) !== JSON.stringify(r)) items.push({ id: r.id, kind: "recipe", data: r }); }
      for (const [id, json] of snap.current) if (id !== "kitchen" && json !== "null" && !ids.has(id)) items.push({ id, kind: "recipe", data: {}, deleted: true });
      if (snap.current.get("kitchen") !== JSON.stringify(kitchen)) items.push({ id: "kitchen", kind: "kitchen", data: kitchen });
      if (!items.length) return;
      setState({ status: "saving", error: "" });
      try {
        for (let i = 0; i < items.length; i += 200) await rpc("rb_push", { member_key: book.key, items: items.slice(i, i + 200) });
        for (const it of items) snap.current.set(it.id, it.deleted ? "null" : JSON.stringify(it.data));
        setState({ status: "synced", error: "" });
      } catch (e) {
        setState({ status: "offline", error: (e as Error).message });
      }
    }, 700);
    return () => clearTimeout(t);
  }, [book?.id, book?.role, ready, state.status, recipes, kitchen]); // a status change retries a failed save

  return book ? state : { status: "synced", error: "" };
}
