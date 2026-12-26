import { useEffect, useState } from "react";
import { BookOpen, Check, ChevronDown, CloudOff, Copy, Link2, LogOut, Plus, RefreshCw, Share2, Trash2, Users, X } from "lucide-react";
import { Dialog } from "@/components/planner";
import { type Book, createBook, inviteLink, joinBook, type Member, rpc, type SyncState } from "@/lib/sync";
import { cn, useStored } from "@/lib/utils";

const ROLE: Record<Book["role"], string> = { owner: "Owner", editor: "Can edit", viewer: "Can view" };
const primary = "btn inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60";
const soft = "btn-soft inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap disabled:opacity-60";

/** Header button: which book you're in, and how its sync is doing. */
export function BookButton({ book, sync, onClick }: { book: Book | null; sync: SyncState; onClick: () => void }) {
  const Icon = !book ? BookOpen : sync.status === "offline" || sync.status === "removed" ? CloudOff : sync.status === "synced" ? Users : RefreshCw;
  return (
    <button type="button" onClick={onClick} title={sync.error || undefined} className="btn-soft inline-flex h-9 max-w-52 items-center gap-2 rounded-full pr-2.5 pl-3 text-sm font-medium">
      <Icon className={cn("size-4 shrink-0", book && "text-accent", (sync.status === "saving" || sync.status === "loading") && book && "animate-spin")} />
      <span className="truncate">{book?.name ?? "My recipes"}</span>
      <ChevronDown className="size-4 shrink-0 text-ink-faint" />
    </button>
  );
}

/** Pick a book, start a shared one, join one, and (for the owner) invite people. */
export function BooksDialog({ books, setBooks, active, setActive, sync, joinCode, onClose, copyLocal }: {
  books: Book[];
  setBooks: (b: Book[]) => void;
  active: Book | null;
  setActive: (id: string) => void;
  sync: SyncState;
  joinCode: string;
  onClose: () => void;
  /** Seeds a new shared book with this device's recipes and plan. */
  copyLocal: (b: Book) => void;
}) {
  const [me, setMe] = useStored("recipe-book-name", () => "");
  const [mode, setMode] = useState<"list" | "new" | "join">(joinCode ? "join" : "list");
  const [name, setName] = useState("");
  const [link, setLink] = useState(joinCode);
  const [seed, setSeed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const add = (b: Book) => { setBooks([...books.filter((x) => x.id !== b.id), b]); setActive(b.id); onClose(); };

  const nameField = (
    <div>
      <label className="label" htmlFor="me">Your name, so others know who's who</label>
      <input id="me" className="field" value={me} maxLength={60} placeholder="e.g. Sam" onChange={(e) => setMe(e.target.value)} />
    </div>
  );

  return (
    <Dialog title={mode === "new" ? "New shared book" : mode === "join" ? "Join a shared book" : "Your books"} onClose={onClose}>
      {mode === "list" && (
        <div className="space-y-5">
          <ul className="space-y-1.5">
            {[null, ...books].map((b) => {
              const on = (b?.id ?? "") === (active?.id ?? "");
              return (
                <li key={b?.id ?? "local"}>
                  <button type="button" onClick={() => { setActive(b?.id ?? ""); onClose(); }} className={cn("flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition-colors hover:border-accent", on && "border-accent bg-accent-soft/50")}>
                    {b ? <Users className="size-5 text-accent" /> : <BookOpen className="size-5 text-ink-soft" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{b?.name ?? "My recipes"}</span>
                      <span className="text-xs text-ink-faint">{b ? `Shared · ${ROLE[b.role]}` : "Only on this device"}</span>
                    </span>
                    {on && <Check className="size-4 text-accent" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={soft} onClick={() => setMode("new")}><Plus className="size-4" /> New shared book</button>
            <button type="button" className={soft} onClick={() => setMode("join")}><Link2 className="size-4" /> Join with a link</button>
          </div>
          {active && <SharePanel book={active} sync={sync} onGone={() => { setBooks(books.filter((b) => b.id !== active.id)); setActive(""); onClose(); }} />}
        </div>
      )}

      {mode === "new" && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { const b = await createBook(name.trim() || "Our recipes", me); if (seed) copyLocal(b); add(b); }); }}>
          <p className="text-sm text-ink-soft">A shared book has its own recipes, plan and shopping list. Invite people with a link, and choose whether each person can edit or only view.</p>
          <div>
            <label className="label" htmlFor="book-name">Book name</label>
            <input id="book-name" className="field" autoFocus maxLength={80} value={name} placeholder="Our recipes" onChange={(e) => setName(e.target.value)} />
          </div>
          {nameField}
          <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" className="size-4 accent-accent" checked={seed} onChange={(e) => setSeed(e.target.checked)} /> Start with a copy of my recipes and plan</label>
          {error && <p role="alert" className="text-sm font-semibold text-alert">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={soft} onClick={() => setMode("list")}>Back</button>
            <button type="submit" disabled={busy} className={cn(primary, "flex-1")}><Users className="size-4" /> {busy ? "Making it…" : "Make shared book"}</button>
          </div>
        </form>
      )}

      {mode === "join" && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => add(await joinBook(link, me))); }}>
          <p className="text-sm text-ink-soft">Paste the invite link someone sent you. Each link works once.</p>
          <div>
            <label className="label" htmlFor="join-link">Invite link</label>
            <input id="join-link" className="field" autoFocus={!joinCode} required value={link} placeholder="https://…#join=…" onChange={(e) => setLink(e.target.value)} />
          </div>
          {nameField}
          {error && <p role="alert" className="text-sm font-semibold text-alert">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={soft} onClick={() => setMode("list")}>Back</button>
            <button type="submit" disabled={busy} className={cn(primary, "flex-1")}><Check className="size-4" /> {busy ? "Joining…" : "Join book"}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** People in the current shared book; the owner invites and removes, others can leave. */
function SharePanel({ book, sync, onGone }: { book: Book; sync: SyncState; onGone: () => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [meId, setMeId] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(sync.error);
  const owner = book.role === "owner";

  const load = () => rpc<{ me: string; members: Member[] }>("rb_info", { member_key: book.key }).then((i) => { setMembers(i.members); setMeId(i.me); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [book.key]);
  const act = (fn: () => Promise<unknown>) => fn().catch((e) => setError((e as Error).message));

  return (
    <section className="space-y-4 border-t border-line pt-5">
      <h3 className="display text-lg">People in {book.name}</h3>
      <ul className="space-y-1">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium">{m.name || "Someone"}{m.id === meId && <span className="text-ink-faint"> (you)</span>}</span>
            <span className="text-xs text-ink-faint">{ROLE[m.role]}</span>
            {owner && m.id !== meId && (
              <button type="button" aria-label={`Remove ${m.name || "this person"}`} className="text-ink-faint hover:text-alert" onClick={() => confirm(`Remove ${m.name || "this person"} from ${book.name}?`) && act(async () => { await rpc("rb_remove_member", { member_key: book.key, member_id: m.id }); load(); })}>
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>

      {owner && (
        <div className="space-y-2 rounded-xl bg-raised p-3">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="What the invited person can do" className="field h-10 w-auto flex-1 rounded-full py-0" value={role} onChange={(e) => { setRole(e.target.value as "editor" | "viewer"); setLink(""); }}>
              <option value="editor">Can edit</option>
              <option value="viewer">Can only view</option>
            </select>
            <button type="button" className={primary} onClick={() => act(async () => { setLink(await inviteLink(book, role)); setCopied(false); })}><Share2 className="size-4" /> Make invite link</button>
          </div>
          {link && (
            <div className="flex gap-2">
              <input readOnly className="field h-10 min-w-0 flex-1 text-xs" value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
              <button
                type="button"
                className={soft}
                onClick={async () => {
                  if (navigator.share && matchMedia("(pointer: coarse)").matches) return navigator.share({ title: `Join ${book.name}`, url: link }).catch(() => {});
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                }}
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
          <p className="text-xs text-ink-faint">Each link works for one person, once. Send it only to the person you mean.</p>
        </div>
      )}

      {error && <p role="alert" className="text-sm font-semibold text-alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {owner ? (
          <>
            <button type="button" className={soft} onClick={() => act(async () => { await rpc("rb_cancel_invites", { member_key: book.key }); setLink(""); })}>Cancel unused links</button>
            <button type="button" className={cn(soft, "hover:text-alert")} onClick={() => confirm(`Delete ${book.name} for everyone? Their copies stop syncing. Recipes in "My recipes" are not touched.`) && act(async () => { await rpc("rb_delete_book", { member_key: book.key }); onGone(); })}>
              <Trash2 className="size-4" /> Delete book
            </button>
          </>
        ) : (
          <button
            type="button"
            className={cn(soft, "hover:text-alert")}
            onClick={() => confirm(`Leave ${book.name}? It's removed from this device.`) && (sync.status === "removed" ? Promise.resolve(onGone()) : act(async () => { await rpc("rb_remove_member", { member_key: book.key, member_id: meId }); onGone(); }))}
          >
            <LogOut className="size-4" /> Leave book
          </button>
        )}
      </div>
    </section>
  );
}
