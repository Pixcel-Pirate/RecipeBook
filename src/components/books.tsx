import { useState } from "react";
import { BookOpen, Check, ChevronDown, CloudOff, FolderOpen, FolderPlus, LogOut, RefreshCw, Users } from "lucide-react";
import { Dialog } from "@/components/planner";
import { type Book, openFolder, type SyncState } from "@/lib/sync";
import { cn } from "@/lib/utils";

const ROLE: Record<Book["role"], string> = { editor: "Can edit", viewer: "View only" };
const primary = "btn inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60";
const soft = "btn-soft inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap disabled:opacity-60";

/** Header button: which book you're in, and how its sync is doing. */
export function BookButton({ book, sync, onClick }: { book: Book | null; sync: SyncState; onClick: () => void }) {
  const Icon = !book ? BookOpen : sync.status === "offline" ? CloudOff : sync.status === "synced" ? Users : RefreshCw;
  return (
    <button type="button" onClick={onClick} title={sync.error || undefined} className="btn-soft inline-flex h-9 max-w-52 items-center gap-2 rounded-full pr-2.5 pl-3 text-sm font-medium">
      <Icon className={cn("size-4 shrink-0", book && "text-accent", book && (sync.status === "saving" || sync.status === "loading") && "animate-spin")} />
      <span className="truncate">{book?.name ?? "My recipes"}</span>
      <ChevronDown className="size-4 shrink-0 text-ink-faint" />
    </button>
  );
}

/** Pick a book, start a shared one in a cloud-drive folder, or open one someone shared with you. */
export function BooksDialog({ books, setBooks, active, setActive, onClose, copyLocal }: {
  books: Book[];
  setBooks: (b: Book[]) => void;
  active: Book | null;
  setActive: (id: string) => void;
  onClose: () => void;
  /** Seeds a new shared book with this device's recipes and plan. */
  copyLocal: (b: Book) => void;
}) {
  const [mode, setMode] = useState<"list" | "new">("list");
  const [name, setName] = useState("");
  const [seed, setSeed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(newName?: string) {
    setBusy(true);
    setError("");
    try {
      const b = await openFolder(newName);
      if (!b) return;
      if (newName && seed) copyLocal(b);
      setBooks([...books.filter((x) => x.id !== b.id), b]);
      setActive(b.id);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={mode === "new" ? "New shared book" : "Your books"} onClose={onClose}>
      {mode === "list" ? (
        <div className="space-y-5">
          <ul className="space-y-1.5">
            {[null, ...books].map((b) => {
              const on = (b?.id ?? "") === (active?.id ?? "");
              return (
                <li key={b?.id ?? "local"}>
                  <button type="button" onClick={() => { setActive(b?.id ?? ""); onClose(); }} className={cn("flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left transition-colors hover:border-accent", on && "border-accent bg-accent-soft/50")}>
                    {b ? <Users className="size-5 shrink-0 text-accent" /> : <BookOpen className="size-5 shrink-0 text-ink-soft" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{b?.name ?? "My recipes"}</span>
                      <span className="block truncate text-xs text-ink-faint">{b ? `${ROLE[b.role]} · ${b.path}` : "Only on this computer"}</span>
                    </span>
                    {on && <Check className="size-4 shrink-0 text-accent" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className={soft} onClick={() => setMode("new")}><FolderPlus className="size-4" /> New shared book</button>
            <button type="button" className={soft} disabled={busy} onClick={() => pick()}><FolderOpen className="size-4" /> Open a shared folder</button>
          </div>
          {error && <p role="alert" className="text-sm font-semibold text-alert">{error}</p>}

          {active && (
            <section className="space-y-3 border-t border-line pt-5 text-sm">
              <h3 className="display text-lg">Sharing {active.name}</h3>
              <p className="text-ink-soft">This book lives in <span className="font-medium break-all text-ink">{active.path}</span>.</p>
              <ol className="list-decimal space-y-1 pl-5 text-ink-soft">
                <li>Share that folder from OneDrive, Dropbox or Google Drive, the same way you'd share any folder. Choose <b>Can edit</b> or <b>Can view</b> for each person.</li>
                <li>They add the folder to their own drive on their computer, so it syncs there.</li>
                <li>In Recipe Book they click <b>Open a shared folder</b> and pick it.</li>
              </ol>
              {active.role === "viewer" && <p className="rounded-xl bg-raised p-3">You can view this book but not change it, because this computer can't save in its folder.</p>}
              <button
                type="button"
                className={cn(soft, "hover:text-alert")}
                onClick={() => {
                  if (!confirm(`Remove ${active.name} from this computer? The folder and everyone else's copy stay as they are.`)) return;
                  setBooks(books.filter((b) => b.id !== active.id));
                  setActive("");
                  onClose();
                }}
              >
                <LogOut className="size-4" /> Remove from this computer
              </button>
            </section>
          )}
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); pick(name.trim() || "Our recipes"); }}>
          <p className="text-sm text-ink-soft">A shared book has its own recipes, plan and shopping list, saved as files in a folder. Put the folder in OneDrive, Dropbox or Google Drive and share it, and everyone who has it sees the same book.</p>
          <div>
            <label className="label" htmlFor="book-name">Book name</label>
            <input id="book-name" className="field" autoFocus maxLength={80} value={name} placeholder="Our recipes" onChange={(e) => setName(e.target.value)} />
          </div>
          <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" className="size-4 accent-accent" checked={seed} onChange={(e) => setSeed(e.target.checked)} /> Start with a copy of my recipes and plan</label>
          {error && <p role="alert" className="text-sm font-semibold text-alert">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={soft} onClick={() => { setMode("list"); setError(""); }}>Back</button>
            <button type="submit" disabled={busy} className={cn(primary, "flex-1")}><FolderPlus className="size-4" /> {busy ? "Waiting for a folder…" : "Pick a folder"}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
