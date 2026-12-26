// Shared books: a folder that a cloud drive (OneDrive, Dropbox, Google Drive) keeps in step between people.
// Layout: book.json ({id, name}), kitchen.json (plan and shopping list), recipes/<id>.json (one file per recipe,
// so two people editing different recipes never touch the same file). Who can edit or only view is whatever
// the folder's sharing allows: if this device can't write there, the book opens view only.
import { useEffect, useRef, useState } from "react";
import { filesystem, os } from "@neutralinojs/lib";
import { connectDesktop, DESKTOP } from "@/lib/desktop";
import { emptyKitchen, type Kitchen, MEALS, type PlanItem } from "@/lib/plan";
import { parseJson, type Recipe } from "@/lib/recipe";

export type Files = {
  pickFolder: (title: string) => Promise<string>;
  read: (path: string) => Promise<string>;
  write: (path: string, data: string) => Promise<void>;
  list: (dir: string) => Promise<string[]>; // file names
  mkdir: (dir: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
};

const neutralino: Files = {
  pickFolder: async (title) => { await connectDesktop(); return os.showFolderDialog(title); },
  read: async (p) => { await connectDesktop(); return filesystem.readFile(p); },
  write: async (p, d) => { await connectDesktop(); return filesystem.writeFile(p, d); },
  list: async (d) => { await connectDesktop(); return (await filesystem.readDirectory(d)).filter((e) => e.type === "FILE").map((e) => e.entry); },
  mkdir: async (d) => { await connectDesktop(); await filesystem.createDirectory(d).catch(() => {}); },
  remove: async (p) => { await connectDesktop(); return filesystem.remove(p); },
};
// The browser tests swap in a fake disk; nothing else sets this.
const files: Files = (globalThis as { __recipeBookFiles?: Files }).__recipeBookFiles ?? neutralino;

/** Shared folders need the Windows app: a web page can't keep reading a folder on disk. */
export const SYNC = DESKTOP || files !== neutralino;

export type Book = { id: string; name: string; path: string; role: "editor" | "viewer" };

const join = (...p: string[]) => p.join("/").replace(/[\\/]+/g, "/");
const fileName = (id: string) => `${id.replace(/[^\w-]/g, "_").slice(0, 80) || "recipe"}.json`;

async function canWrite(path: string) {
  const probe = join(path, ".recipebook-check");
  try { await files.write(probe, "ok"); await files.remove(probe); return true; } catch { return false; }
}

/** Opens a folder someone shared with you (it has a book.json), or makes a new book in an empty folder. */
export async function openFolder(newName?: string): Promise<Book | null> {
  const path = await files.pickFolder(newName ? "Pick a folder in OneDrive, Dropbox or Google Drive for the shared book" : "Pick the shared book's folder");
  if (!path) return null;
  let meta: { id?: unknown; name?: unknown } | null = null;
  try { meta = JSON.parse(await files.read(join(path, "book.json"))); } catch { /* no book here yet */ }
  if (meta && typeof meta.id === "string") {
    return { id: meta.id.replace(/[^\w-]/g, "").slice(0, 80), name: typeof meta.name === "string" ? meta.name.slice(0, 80) : "Shared book", path, role: (await canWrite(path)) ? "editor" : "viewer" };
  }
  if (!newName) throw new Error("That folder doesn't have a Recipe Book in it. Pick the folder that was shared with you, the one with book.json inside.");
  if ((await files.list(path)).length) throw new Error("Pick an empty folder, or make a new one in the folder picker.");
  const book: Book = { id: crypto.randomUUID(), name: newName.slice(0, 80), path, role: "editor" };
  try {
    await files.write(join(path, "book.json"), JSON.stringify({ id: book.id, name: book.name, app: "Recipe Book" }, null, 2));
    await files.mkdir(join(path, "recipes"));
  } catch {
    throw new Error("Recipe Book can't save in that folder. Pick one you can change.");
  }
  return book;
}

/** Shared files are untrusted: coerce to the Kitchen shape so a bad value can't crash the app. */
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

export type SyncState = { status: "loading" | "synced" | "saving" | "offline"; error: string };

/**
 * Keeps one shared book in step with its folder: reads it every 5 seconds (and when the app comes back into view),
 * and writes local edits a moment after they happen. The cloud drive carries the files between people.
 * If two people change the same recipe at once, the last save wins.
 * ponytail: reads every recipe file each pass; fine for hundreds of recipes, add a file watcher if books get huge.
 */
export function useBookSync(book: Book | null, recipes: Recipe[], setRecipes: (r: Recipe[]) => void, kitchen: Kitchen, setKitchen: (k: Kitchen) => void): SyncState {
  const [state, setState] = useState<SyncState>({ status: "loading", error: "" });
  const snap = useRef(new Map<string, string>()); // what the folder has, as JSON
  const filesOf = useRef(new Map<string, string[]>()); // recipe id -> its file names (a drive may add conflict copies)
  const cur = useRef({ recipes, kitchen, setRecipes, setKitchen });
  cur.current = { recipes, kitchen, setRecipes, setKitchen };
  const busy = useRef(false); // one read or write at a time
  const ready = state.status !== "loading";

  useEffect(() => {
    if (!book) return;
    snap.current = new Map();
    filesOf.current = new Map();
    let first = true, stop = false;
    setState({ status: "loading", error: "" });
    async function pull() {
      if ((document.hidden && !first) || busy.current) return;
      busy.current = true;
      try {
        const dir = join(book!.path, "recipes");
        const found = new Map<string, Recipe>(), names = new Map<string, string[]>();
        for (const name of (await files.list(dir)).filter((n) => n.endsWith(".json"))) {
          let rec: Recipe | undefined;
          try { rec = parseJson(await files.read(join(dir, name)))[0]; } catch { continue; } // half-synced file: next pass
          if (!rec) continue;
          names.set(rec.id, [...(names.get(rec.id) ?? []), name]);
          if (!found.has(rec.id) || rec.updatedAt > found.get(rec.id)!.updatedAt) found.set(rec.id, rec);
        }
        let k: Kitchen | null = null;
        try { k = toKitchen(JSON.parse(await files.read(join(book!.path, "kitchen.json")))); } catch { /* none yet */ }
        if (stop) return;
        filesOf.current = names;

        let { recipes: rs, kitchen: lk } = cur.current;
        let changedR = false, changedK = false;
        const pending = (id: string, local: unknown) => !first && book!.role !== "viewer" && snap.current.has(id) && JSON.stringify(local) !== snap.current.get(id);
        for (const [id, rec] of found) {
          const json = JSON.stringify(rec);
          if (snap.current.get(id) === json) continue;
          const local = rs.find((r) => r.id === id) ?? null;
          const keepMine = pending(id, local);
          snap.current.set(id, json);
          if (keepMine) continue; // an unsaved local edit wins; it's written next
          rs = local ? rs.map((r) => (r.id === id ? rec : r)) : [rec, ...rs];
          changedR = true;
        }
        for (const [id] of snap.current) {
          if (id === "kitchen" || found.has(id)) continue;
          const local = rs.find((r) => r.id === id) ?? null;
          const keepMine = pending(id, local);
          snap.current.delete(id);
          if (!keepMine && local) { rs = rs.filter((r) => r.id !== id); changedR = true; } // someone deleted it
        }
        if (first) for (const r of rs) if (!found.has(r.id)) snap.current.delete(r.id); // made here while away: written next
        if (k && snap.current.get("kitchen") !== JSON.stringify(k)) {
          const keepMine = pending("kitchen", lk);
          snap.current.set("kitchen", JSON.stringify(k));
          if (!keepMine) { lk = k; changedK = true; }
        }
        if (changedR) cur.current.setRecipes(rs);
        if (changedK) cur.current.setKitchen(lk);
        first = false;
        setState((s) => (s.status === "saving" ? s : { status: "synced", error: "" }));
      } catch {
        if (!stop) setState({ status: first ? "loading" : "offline", error: "Can't open the shared book's folder. Is the drive connected?" });
      } finally {
        busy.current = false;
      }
    }
    pull();
    const t = setInterval(pull, 5_000);
    const onShow = () => !document.hidden && pull();
    document.addEventListener("visibilitychange", onShow);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [book?.id, book?.path]);

  useEffect(() => {
    if (!book || book.role === "viewer" || !ready) return;
    const t = setTimeout(async () => {
      if (busy.current) return;
      const dir = join(book.path, "recipes");
      const writes: [string, string, string][] = []; // [id, path, json]
      const removes: string[] = [];
      const ids = new Set(recipes.map((r) => r.id));
      for (const r of recipes) { const json = JSON.stringify(r); if (snap.current.get(r.id) !== json) writes.push([r.id, join(dir, fileName(r.id)), json]); }
      for (const [id] of snap.current) if (id !== "kitchen" && !ids.has(id)) removes.push(id);
      const kj = JSON.stringify(kitchen);
      if (snap.current.get("kitchen") !== kj) writes.push(["kitchen", join(book.path, "kitchen.json"), kj]);
      if (!writes.length && !removes.length) return;
      busy.current = true;
      setState({ status: "saving", error: "" });
      try {
        for (const [id, path, json] of writes) { await files.write(path, json); snap.current.set(id, json); }
        for (const id of removes) {
          for (const name of filesOf.current.get(id) ?? [fileName(id)]) await files.remove(join(dir, name)).catch(() => {});
          snap.current.delete(id);
        }
        setState({ status: "synced", error: "" });
      } catch {
        setState({ status: "offline", error: "Couldn't save to the shared book's folder. Is the drive connected?" });
      } finally {
        busy.current = false;
      }
    }, 700);
    return () => clearTimeout(t);
  }, [book?.id, book?.role, ready, state.status, recipes, kitchen]); // a status change retries a failed save

  return book ? state : { status: "synced", error: "" };
}
