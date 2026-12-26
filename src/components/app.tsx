import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, BookOpen, CalendarDays, ChefHat, Clock, ShoppingBasket, Download, FileUp, Heart, Link2, Monitor, Moon, Plus, Search, Sparkles, Sun, Trash2 } from "lucide-react";
import { RecipeEditor, RecipeView, download, minutes } from "@/components/recipe";
import { addToPlan, PlannerView, ShoppingView, today } from "@/components/planner";
import { UpdatePrompt } from "@/components/update";
import { BookButton, BooksDialog } from "@/components/books";
import { type Book, SYNC, useBookSync } from "@/lib/sync";
import { type ThemeChoice, useTheme } from "@/lib/theme";
import { emptyKitchen, type Kitchen, type Meal, weekStart, addDays } from "@/lib/plan";
import { parseAny, type Recipe, toMarkdown } from "@/lib/recipe";
import { cn, useStored } from "@/lib/utils";

const SAMPLE = `Garlic Butter Pasta
Serves: 2
Prep: 5 min
Cook: 12 min

Ingredients
- 200 g spaghetti
- 3 tbsp butter
- 4 cloves garlic, minced
- ½ cup parmesan

Instructions
1. Boil the pasta in salted water.
2. Melt butter and cook the garlic for 1 minute.
3. Toss with the pasta and parmesan.`;

type Tab = "import" | "library" | "planner" | "shopping";

const LOCAL = { recipes: "recipe-importer-library", kitchen: "recipe-book-kitchen" };
const keysOf = (id: string) => (id ? { recipes: `rb-${id}-recipes`, kitchen: `rb-${id}-kitchen` } : LOCAL);

export function App() {
  const [books, setBooksNow] = useStored<Book[]>("recipe-book-shared", () => []);
  const [activeId, setActiveId] = useStored("recipe-book-active", () => "");
  const book = (SYNC && books.find((b) => b.id === activeId)) || null;
  const keys = keysOf(book?.id ?? "");
  const [library, setLibrary] = useStored<Recipe[]>(keys.recipes, () => []);
  const [kitchen, setKitchen] = useStored<Kitchen>(keys.kitchen, emptyKitchen);
  const sync = useBookSync(book, library, setLibrary, kitchen, setKitchen);
  const readOnly = book?.role === "viewer";
  // An invite link opens the app with #join=<code>; the code leaves the address bar right away.
  const [joinCode] = useState(() => location.hash.match(/^#join=([0-9a-f]+)$/)?.[1] ?? "");
  const [booksOpen, setBooksOpen] = useState(SYNC && Boolean(joinCode));
  if (joinCode && location.hash) history.replaceState(null, "", location.pathname + location.search);
  /** Forgetting a book also drops this device's copy of it. */
  const setBooks = (next: Book[]) => {
    for (const b of books) if (!next.some((n) => n.id === b.id)) Object.values(keysOf(b.id)).forEach((k) => localStorage.removeItem(k));
    setBooksNow(next);
  };
  const switchBook = (id: string) => go(() => { setActiveId(id); setOpenIdNow(""); setTabNow("library"); scrollTo(0, 0); });
  const copyToMine = (r: Recipe) => {
    const mine: Recipe[] = JSON.parse(localStorage.getItem(LOCAL.recipes) ?? "[]");
    localStorage.setItem(LOCAL.recipes, JSON.stringify([r, ...mine.filter((m) => m.id !== r.id)]));
  };
  const [tab, setTabNow] = useState<Tab>(library.length ? "library" : "import");
  const [openId, setOpenIdNow] = useState("");
  /** Section and page changes animate through a view transition where the browser has one. */
  const go = (fn: () => void) => {
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return fn();
    document.startViewTransition(() => flushSync(fn));
  };
  const setTab = (t: Tab) => { if (t !== tab) go(() => { setTabNow(t); scrollTo(0, 0); }); };
  const setOpenId = (id: string) => go(() => { setOpenIdNow(id); scrollTo(0, 0); });
  const [range, setRange] = useState<[string, string]>(() => { const s = weekStart(today()); return [s, addDays(s, 6)]; });

  function save(rs: Recipe[]) {
    const ids = new Set(rs.map((r) => r.id));
    setLibrary([...rs, ...library.filter((r) => !ids.has(r.id))]);
  }
  /** Replaces the library; meals planned from a deleted recipe go with it. */
  function replaceLibrary(rs: Recipe[]) {
    setLibrary(rs);
    const ids = new Set(rs.map((r) => r.id));
    if (kitchen.plan.some((p) => p.recipeId && !ids.has(p.recipeId))) setKitchen({ ...kitchen, plan: kitchen.plan.filter((p) => !p.recipeId || ids.has(p.recipeId)) });
  }
  const tabs = [
    ["library", "Recipes", BookOpen],
    ["planner", "Planner", CalendarDays],
    ["shopping", "Shopping", ShoppingBasket],
    ["import", "Add", Plus],
  ] as const;
  const phoneTabs = readOnly ? tabs.slice(0, 3) : tabs;

  return (
    <div className="min-h-screen pb-28 md:pb-16">
      <header className="sticky top-0 z-20 border-b border-line bg-bar backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <button type="button" className="flex items-center gap-2.5" onClick={() => { setTab("library"); setOpenId(""); }}>
            <img src="./favicon.svg" alt="" className="size-8" />
            <span className={cn("display text-xl", SYNC && "hidden sm:inline")}>Recipe Book</span>
          </button>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Sections">
            {tabs.slice(0, 3).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? "page" : undefined}
                onClick={() => (tab === id && id === "library" ? setOpenId("") : setTab(id))}
                className="relative inline-flex h-16 items-center gap-2 px-3 text-sm font-medium text-ink-soft transition-colors hover:text-ink aria-[current=page]:text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:scale-x-0 after:rounded-full after:bg-accent after:transition-transform after:duration-300 aria-[current=page]:after:scale-x-100"
              >
                <Icon className="size-4" /> {label}
                {id === "library" && <span className="tabular text-xs text-ink-faint">{library.length}</span>}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {SYNC && <BookButton book={book} sync={sync} onClick={() => setBooksOpen(true)} />}
            <UpdatePrompt />
            <ThemeButton />
            <button type="button" className={cn("btn hidden h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold md:inline-flex", readOnly && "md:hidden")} onClick={() => setTab("import")}>
              <Plus className="size-4" /> Add recipe
            </button>
          </div>
        </div>
      </header>

      {/* Phones: thumb-reach tab bar. */}
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bar pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label="Sections">
        <div className={cn("grid", readOnly ? "grid-cols-3" : "grid-cols-4")}>
          {phoneTabs.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => (tab === id && id === "library" ? setOpenId("") : setTab(id))}
              className="group flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-ink-faint aria-[current=page]:text-accent"
            >
              <span className="grid h-7 w-12 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-accent-soft"><Icon className="size-5" /></span>
              {label}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8" style={{ viewTransitionName: "work" }}>
        {book && (sync.status === "removed" || sync.status === "offline") && (
          <p role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent-strong">
            {sync.status === "removed" ? "You're no longer in this shared book. Its recipes stay on this device until you leave it." : `${sync.error} Changes are kept here and sent when you're back online.`}
            {sync.status === "removed" && <button type="button" className="font-semibold underline" onClick={() => setBooksOpen(true)}>Manage books</button>}
          </p>
        )}
        {readOnly && tab === "library" && !openId && <p className="mb-5 text-sm text-ink-soft">You can view <b>{book!.name}</b>. Copy any recipe into your own book to change it.</p>}
        {tab === "import" && !readOnly && <ImportView onSave={(rs) => { save(rs); setTabNow("library"); setOpenIdNow(rs.length === 1 ? rs[0].id : ""); }} />}
        {tab === "library" && (
          <LibraryView
            library={library}
            setLibrary={replaceLibrary}
            save={save}
            onImport={() => setTab("import")}
            openId={openId}
            setOpenId={setOpenId}
            onPlan={(id, date, meal, servings) => setKitchen(addToPlan(kitchen, id, date, meal, servings))}
            readOnly={readOnly}
            onCopyToMine={book ? copyToMine : undefined}
          />
        )}
        {tab === "planner" && (
          <PlannerView
            recipes={library}
            kitchen={kitchen}
            setKitchen={setKitchen}
            onOpenRecipe={(id) => go(() => { setOpenIdNow(id); setTabNow("library"); scrollTo(0, 0); })}
            onShop={(from, to) => { setRange([from, to]); setTab("shopping"); }}
            readOnly={readOnly}
          />
        )}
        {tab === "shopping" && <ShoppingView key={range.join()} recipes={library} kitchen={kitchen} setKitchen={setKitchen} range={range} readOnly={readOnly} />}
      </main>
      {booksOpen && (
        <BooksDialog
          books={books}
          setBooks={setBooks}
          active={book}
          setActive={switchBook}
          sync={sync}
          joinCode={joinCode}
          onClose={() => setBooksOpen(false)}
          copyLocal={(b) => { const k = keysOf(b.id); localStorage.setItem(k.recipes, localStorage.getItem(LOCAL.recipes) ?? "[]"); localStorage.setItem(k.kitchen, localStorage.getItem(LOCAL.kitchen) ?? JSON.stringify(emptyKitchen())); }}
        />
      )}
    </div>
  );
}

const THEMES: [ThemeChoice, string, typeof Sun][] = [["system", "Match my device", Monitor], ["light", "Light", Sun], ["dark", "Dark", Moon]];

/** Cycles System, Light, Dark. */
function ThemeButton() {
  const [choice, setChoice] = useTheme();
  const i = THEMES.findIndex(([c]) => c === choice);
  const [, label, Icon] = THEMES[i];
  const next = THEMES[(i + 1) % THEMES.length];
  return (
    <button
      type="button"
      onClick={() => setChoice(next[0])}
      title={`Theme: ${label}. Click for ${next[1].toLowerCase()}.`}
      aria-label={`Theme: ${label}. Switch to ${next[1].toLowerCase()}.`}
      className="btn-soft inline-flex h-9 items-center gap-2 rounded-full px-3 text-sm font-medium"
    >
      <Icon key={choice} className="rise-in size-4" /> <span className="hidden md:inline">{choice === "system" ? "Auto" : label}</span>
    </button>
  );
}

const FILE_TYPES = /\.(json|txt|md|html?)$/i, MAX_FILE_BYTES = 5 * 1024 * 1024; // `accept` is only a hint to the picker

async function readFiles(files: FileList) {
  const out: Recipe[] = [];
  for (const f of Array.from(files)) if (FILE_TYPES.test(f.name) && f.size <= MAX_FILE_BYTES) out.push(...parseAny(await f.text()));
  return out;
}

function ImportView({ onSave }: { onSave: (rs: Recipe[]) => void }) {
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [drafts, setDrafts] = useState<Recipe[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    setError("");
    if (text.trim()) {
      setDrafts(parseAny(text, url.trim()));
      return;
    }
    if (!url.trim()) return setError("Paste a recipe or a link first.");
    setBusy(true);
    try {
      const page = await (await fetch(url.trim())).text();
      const [r] = parseAny(page, url.trim());
      if (!r.ingredients.length) throw new Error("no recipe");
      setDrafts([r]);
    } catch {
      setError("That site won't let the app read it directly. Open the recipe page, select all (Ctrl+A), copy, and paste it into the box above. Keep the link in the link box so it's saved as the source.");
    } finally {
      setBusy(false);
    }
  }

  const done = (id: string) => setDrafts((d) => d.filter((x) => x.id !== id));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="display text-4xl">Add a recipe</h2>
        <p className="mt-1 text-ink-soft">Paste it from a website, a message or your notes. Messy is fine, the app tidies it up.</p>
      </div>
      <section className="panel p-5">
        <label className="label" htmlFor="paste">Recipe text</label>
        <textarea
          id="paste"
          className="field min-h-64 text-sm"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Paste a recipe here: from a website, a message, or your notes. Messy is fine.\n\nA title line, then Ingredients and Instructions headings work best."}
        />
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
            <input className="field pl-9" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Recipe link (optional, saved as the source)" aria-label="Recipe link" />
          </div>
          <div className="flex gap-2">
            <label className="btn-soft inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-semibold">
              <FileUp className="size-4" /> Open files
              <input
                type="file"
                multiple
                accept=".json,.txt,.md,.html,.htm"
                className="sr-only"
                onChange={async (e) => { if (e.target.files) setDrafts(await readFiles(e.target.files)); e.target.value = ""; }}
              />
            </label>
            <button type="button" disabled={busy} className="btn inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50" onClick={run}>
              <Sparkles className="size-4" /> {busy ? "Reading…" : "Clean it up"}
            </button>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 rounded-lg bg-alert/10 p-3 text-sm font-semibold text-alert">{error}</p>}
        {!text && !drafts.length && (
          <button type="button" className="mt-3 text-sm text-ink-soft underline hover:text-accent" onClick={() => setText(SAMPLE)}>
            Try a sample recipe
          </button>
        )}
      </section>

      {drafts.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="display text-xl">Check it over ({drafts.length})</h2>
            {drafts.length > 1 && (
              <button type="button" className="btn inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold" onClick={() => { onSave(drafts); setDrafts([]); setText(""); setUrl(""); }}>
                Save all {drafts.length}
              </button>
            )}
          </div>
          {drafts.map((d) => (
            <RecipeEditor
              key={d.id}
              recipe={d}
              saveLabel="Save to library"
              onCancel={() => done(d.id)}
              onSave={(r) => { done(d.id); if (drafts.length === 1) { setText(""); setUrl(""); } onSave([r]); }}
            />
          ))}
        </section>
      )}
    </div>
  );
}

function LibraryView({ library, setLibrary, save, onImport, openId, setOpenId, onPlan, readOnly, onCopyToMine }: {
  library: Recipe[];
  setLibrary: (rs: Recipe[]) => void;
  save: (rs: Recipe[]) => void;
  onImport: () => void;
  openId: string;
  setOpenId: (id: string) => void;
  onPlan: (recipeId: string, date: string, meal: Meal, servings: number) => void;
  readOnly: boolean;
  onCopyToMine?: (r: Recipe) => void;
}) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [editing, setEditing] = useState(false);

  const tags = useMemo(() => [...new Set(library.flatMap((r) => r.tags))].sort(), [library]);
  const shown = library.filter((r) => {
    if (favOnly && !r.favorite) return false;
    if (tag && !r.tags.includes(tag)) return false;
    const hay = [r.title, ...r.tags, ...r.ingredients.map((i) => i.name)].join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
  });
  const open = library.find((r) => r.id === openId);

  if (!library.length)
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-accent-soft"><ChefHat className="size-9 text-accent" /></div>
        <h2 className="display mt-5 text-3xl">{readOnly ? "Nothing here yet" : "Your book is empty"}</h2>
        <p className="mt-2 text-ink-soft">{readOnly ? "Recipes show up here as soon as someone adds them." : "Paste a recipe from anywhere and it becomes a clean card."}</p>
        {!readOnly && <button type="button" className="btn mt-6 inline-flex h-11 items-center gap-2 rounded-full px-5 font-semibold" onClick={onImport}><Plus className="size-4" /> Add your first recipe</button>}
      </div>
    );

  if (open)
    return (
      <div>
        <button type="button" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-accent" onClick={() => { setEditing(false); setOpenId(""); }}>
          <ArrowLeft className="size-4" /> All recipes
        </button>
        {editing ? (
          <RecipeEditor key={open.id} recipe={open} onCancel={() => setEditing(false)} onSave={(r) => { save([r]); setEditing(false); }} />
        ) : (
          <RecipeView
            key={open.id}
            recipe={open}
            onPlan={(date, meal, servings) => onPlan(open.id, date, meal, servings)}
            onEdit={() => setEditing(true)}
            onFavorite={() => save([{ ...open, favorite: !open.favorite }])}
            onDelete={() => { setLibrary(library.filter((r) => r.id !== open.id)); setOpenId(""); }}
            readOnly={readOnly}
            onCopyToMine={onCopyToMine && (() => onCopyToMine(open))}
          />
        )}
      </div>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="display text-4xl">Recipes <span className="tabular text-2xl text-ink-faint">{library.length}</span></h2>
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-faint" />
          <input className="field rounded-full pl-10" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, tag, ingredient" aria-label="Search recipes" />
        </div>
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <Chip on={favOnly} onClick={() => setFavOnly(!favOnly)}><Heart className="size-3.5" /> Favorites</Chip>
        {tags.map((t) => <Chip key={t} on={tag === t} onClick={() => setTag(tag === t ? "" : t)}>{t}</Chip>)}
      </div>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((r, i) => (
          <li key={r.id} className="rise-in" style={{ "--i": i } as React.CSSProperties}>
            <RecipeCard recipe={r} onOpen={() => setOpenId(r.id)} />
          </li>
        ))}
      </ul>
      {!shown.length && <p className="py-10 text-center text-ink-faint">Nothing matches.</p>}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <span className="mr-1 text-sm text-ink-faint">Back up your book</span>
        <SmallBtn onClick={() => download("recipes.json", JSON.stringify(library, null, 2))}><Download className="size-4" /> JSON</SmallBtn>
        <SmallBtn onClick={() => download("recipes.md", `# Recipes\n\n${library.map(toMarkdown).join("\n\n---\n\n")}\n`, "text/markdown")}><Download className="size-4" /> Markdown</SmallBtn>
        {!readOnly && <SmallBtn onClick={() => confirm(`Delete all ${library.length} recipes? Export them first if you want a copy.`) && setLibrary([])}><Trash2 className="size-4" /> Clear</SmallBtn>}
      </div>
    </div>
  );
}

// Recipes without a photo get a tinted tile with their initial, so the grid never shows broken boxes.
const TINTS = ["bg-accent-soft text-accent-strong", "bg-leaf-soft text-leaf", "bg-raised text-ink-soft"];
const tint = (s: string) => TINTS[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];

function RecipeCard({ recipe: r, onOpen }: { recipe: Recipe; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  const time = minutes(r.prepTime + r.cookTime);
  return (
    <button type="button" onClick={onOpen} className="group panel flex h-full w-full flex-col overflow-hidden text-left transition-[translate,box-shadow] duration-300 ease-(--ease-out) hover:-translate-y-0.5 hover:shadow-lg">
      <div className="relative aspect-[16/10] overflow-hidden">
        {/^https:\/\//.test(r.image) && !broken ? (
          <img src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover transition-transform duration-500 ease-(--ease-out) group-hover:scale-[1.03]" />
        ) : (
          <div className={cn("display grid size-full place-items-center text-6xl", tint(r.title))}>{r.title.trim()[0]?.toUpperCase()}</div>
        )}
        {r.favorite && <Heart className="absolute top-3 right-3 size-5 fill-accent text-accent drop-shadow" aria-label="Favorite" />}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <h3 className="display line-clamp-2 text-xl leading-snug">{r.title}</h3>
        <p className="mt-auto flex flex-wrap items-center gap-x-3 text-sm text-ink-faint">
          {time && <span className="inline-flex items-center gap-1"><Clock className="size-3.5" /> {time}</span>}
          {r.ingredients.length > 0 && <span>{r.ingredients.length} ingredients</span>}
        </p>
      </div>
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-sm font-medium text-ink-soft capitalize transition-colors hover:border-accent", on && "border-accent bg-accent text-accent-ink hover:border-accent")}>
      {children}
    </button>
  );
}

function SmallBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="btn-soft inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold">{children}</button>;
}
