import { useState } from "react";
import { BookCopy, CalendarPlus, Check, ListChecks, Copy, Download, Heart, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import { PlanDialog } from "@/components/planner";
import { cleanName, type Meal, scaleIngredient } from "@/lib/plan";
import { ingredientLine, minutes, parseIngredient, type Recipe, toMarkdown } from "@/lib/recipe";
import { cn, useStored } from "@/lib/utils";

export function download(name: string, body: string, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "recipe";

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

/** Edit form. Lists are plain text, one item per line, so pasting into them just works. */
export function RecipeEditor({ recipe, onSave, onCancel, saveLabel = "Save" }: {
  recipe: Recipe;
  onSave: (r: Recipe) => void;
  onCancel: () => void;
  saveLabel?: string;
}) {
  const [r, setR] = useState(recipe);
  const [ingredients, setIngredients] = useState(recipe.ingredients.map(ingredientLine).join("\n"));
  const [steps, setSteps] = useState(recipe.instructions.join("\n"));
  const [tags, setTags] = useState(recipe.tags.join(", "));
  const set = (patch: Partial<Recipe>) => setR({ ...r, ...patch });
  const num = (v: string) => Math.max(0, Number(v) || 0);

  function save() {
    onSave({
      ...r,
      title: r.title.trim() || "Untitled recipe",
      ingredients: lines(ingredients).map(parseIngredient),
      instructions: lines(steps),
      tags: [...new Set(tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))],
      updatedAt: new Date().toISOString(),
    });
  }

  return (
    <form
      className="space-y-4 panel p-5"
      onSubmit={(e) => { e.preventDefault(); save(); }}
    >
      <div>
        <label className="label" htmlFor={`t-${r.id}`}>Title</label>
        <input id={`t-${r.id}`} className="field display text-lg" value={r.title} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr]">
        <div>
          <label className="label" htmlFor={`s-${r.id}`}>Source</label>
          <input id={`s-${r.id}`} className="field" value={r.source} placeholder="Link, cookbook, or person" onChange={(e) => set({ source: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor={`sv-${r.id}`}>Servings</label>
          <input id={`sv-${r.id}`} className="field" type="number" min={0} value={r.servings || ""} onChange={(e) => set({ servings: num(e.target.value) })} />
        </div>
        <div>
          <label className="label" htmlFor={`p-${r.id}`}>Prep (min)</label>
          <input id={`p-${r.id}`} className="field" type="number" min={0} value={r.prepTime || ""} onChange={(e) => set({ prepTime: num(e.target.value) })} />
        </div>
        <div>
          <label className="label" htmlFor={`c-${r.id}`}>Cook (min)</label>
          <input id={`c-${r.id}`} className="field" type="number" min={0} value={r.cookTime || ""} onChange={(e) => set({ cookTime: num(e.target.value) })} />
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label" htmlFor={`i-${r.id}`}>Ingredients, one per line</label>
          <textarea id={`i-${r.id}`} className="field min-h-56 font-mono text-sm" value={ingredients} onChange={(e) => setIngredients(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`st-${r.id}`}>Steps, one per line</label>
          <textarea id={`st-${r.id}`} className="field min-h-56 text-sm" value={steps} onChange={(e) => setSteps(e.target.value)} />
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label" htmlFor={`tg-${r.id}`}>Tags, separated by commas</label>
          <input id={`tg-${r.id}`} className="field" value={tags} placeholder="dinner, chicken, quick" onChange={(e) => setTags(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`n-${r.id}`}>Notes</label>
          <textarea id={`n-${r.id}`} className="field min-h-11 text-sm" rows={1} value={r.notes} onChange={(e) => set({ notes: e.target.value })} />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-soft inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold" onClick={onCancel}>
          <X className="size-4" /> Cancel
        </button>
        <button type="submit" className="btn inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold">
          <Check className="size-4" /> {saveLabel}
        </button>
      </div>
    </form>
  );
}

export { minutes };

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

export function RecipeView({ recipe: r, onEdit, onDelete, onFavorite, onPlan, readOnly = false, onCopyToMine }: {
  recipe: Recipe;
  onEdit: () => void;
  onDelete: () => void;
  onFavorite: () => void;
  onPlan: (date: string, meal: Meal, servings: number) => void;
  readOnly?: boolean;
  /** Shown in shared books: copies the recipe into "My recipes". */
  onCopyToMine?: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [serves, setServes] = useState(r.servings);
  const [planning, setPlanning] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const factor = r.servings && serves ? serves / r.servings : 1;
  const isLink = /^https?:\/\//.test(r.source);
  const iconBtn = "btn-soft inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold [&_svg]:size-4";

  const photo = /^https:\/\//.test(r.image) && !broken;

  return (
    <article className="rise-in">
      <header className={cn("grid items-center gap-6", photo && "md:grid-cols-[minmax(0,1fr)_22rem]")}>
        <div>
          {r.tags.length > 0 && <p className="mb-2 text-sm font-semibold tracking-wide text-accent uppercase">{r.tags.slice(0, 3).join(" · ")}</p>}
          <h2 className="display text-4xl leading-[1.1] sm:text-5xl">{r.title}</h2>
          {r.source && (
            <p className="mt-2 text-ink-soft">
              From {isLink ? <a className="underline hover:text-accent" href={r.source} target="_blank" rel="noreferrer">{host(r.source)}</a> : r.source}
            </p>
          )}
          <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
            {r.servings > 0 && (
              <div>
                <dt className="label">Serves</dt>
                <dd className="inline-flex items-center rounded-full border border-line bg-field">
                  <button type="button" className="grid size-8 place-items-center hover:text-accent" aria-label="Fewer servings" onClick={() => setServes(Math.max(1, serves - 1))}><Minus className="size-4" /></button>
                  <span className="tabular min-w-6 text-center text-lg font-semibold" aria-live="polite">{serves}</span>
                  <button type="button" className="grid size-8 place-items-center hover:text-accent" aria-label="More servings" onClick={() => setServes(serves + 1)}><Plus className="size-4" /></button>
                  {serves !== r.servings && <button type="button" className="pr-3 text-xs text-ink-soft underline" onClick={() => setServes(r.servings)}>reset</button>}
                </dd>
              </div>
            )}
            {r.prepTime > 0 && <div><dt className="label">Prep</dt><dd className="tabular text-lg font-semibold">{minutes(r.prepTime)}</dd></div>}
            {r.cookTime > 0 && <div><dt className="label">Cook</dt><dd className="tabular text-lg font-semibold">{minutes(r.cookTime)}</dd></div>}
          </dl>
        </div>
        {photo && <img src={r.image} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="aspect-[4/3] w-full rounded-[18px] object-cover shadow-lg" />}
      </header>

      <div className="mt-6 flex flex-wrap gap-2 border-y border-line py-3">
        {!readOnly && <button type="button" className="btn inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold [&_svg]:size-4" onClick={() => setPlanning(true)}><CalendarPlus /> Plan it</button>}
        <button type="button" className={cn(iconBtn, listOpen && "bg-accent-soft text-accent-strong")} aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}><ListChecks /> Grocery list</button>
        {!readOnly && (
          <>
            <button type="button" className={iconBtn} onClick={onFavorite} aria-pressed={r.favorite} aria-label="Favorite">
              <Heart className={cn(r.favorite && "fill-accent text-accent")} />
            </button>
            <button type="button" className={iconBtn} onClick={onEdit}><Pencil /> Edit</button>
          </>
        )}
        {onCopyToMine && (
          <button type="button" className={iconBtn} disabled={saved} onClick={() => { onCopyToMine(); setSaved(true); }}>
            {saved ? <Check /> : <BookCopy />} {saved ? "In my recipes" : "Copy to my recipes"}
          </button>
        )}
        <button
          type="button"
          className={iconBtn}
          onClick={async () => { await navigator.clipboard.writeText(toMarkdown(r)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className={iconBtn} onClick={() => download(`${slug(r.title)}.json`, JSON.stringify(r, null, 2))} aria-label="Download as JSON">
          <Download /> <span className="hidden sm:inline">JSON</span>
        </button>
        {!readOnly && (
          <button type="button" className={cn(iconBtn, "ml-auto hover:text-alert")} onClick={() => confirm(`Delete “${r.title}”?`) && onDelete()} aria-label="Delete">
            <Trash2 />
          </button>
        )}
      </div>

      {listOpen && <GroceryList recipe={r} factor={factor} />}

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className="self-start rounded-[18px] bg-raised p-5 lg:sticky lg:top-24">
          <h3 className="display text-2xl">Ingredients</h3>
          <ul className="mt-3">
            {r.ingredients.map((ing) => scaleIngredient(ing, factor)).map((i, n) => (
              <li key={n} className="flex gap-3 border-b border-line py-2 last:border-0">
                <span className="tabular min-w-16 shrink-0 font-semibold text-accent">{[i.amount, i.unit].filter(Boolean).join(" ")}</span>
                <span>{i.name}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="display text-2xl">Method</h3>
          <ol className="mt-4 space-y-6">
            {r.instructions.map((s, n) => (
              <li key={n} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3">
                <span className="display tabular text-3xl leading-none text-accent">{n + 1}</span>
                <p className="text-[1.05rem] leading-relaxed">{s}</p>
              </li>
            ))}
          </ol>
          {r.notes && (
            <section className="mt-8 border-l-4 border-accent pl-5">
              <h3 className="display text-xl">Notes</h3>
              <p className="mt-2 whitespace-pre-line leading-relaxed text-ink-soft">{r.notes}</p>
            </section>
          )}
        </section>
      </div>
      {planning && (
        <PlanDialog
          title={r.title}
          servings={serves || 2}
          onClose={() => setPlanning(false)}
          onPlan={(date, meal, servings) => { onPlan(date, meal, servings); setPlanning(false); }}
        />
      )}
    </article>
  );
}

/** The recipe's ingredients as a checklist: tick what you already have. Remembered per recipe on this device. */
function GroceryList({ recipe: r, factor }: { recipe: Recipe; factor: number }) {
  const [haveAll, setHaveAll] = useStored<Record<string, string[]>>("recipe-book-have", () => ({}));
  const have = new Set(haveAll[r.id] ?? []);
  const items = r.ingredients.map((ing) => scaleIngredient(ing, factor)).filter((i) => i.name.trim()).map((i) => ({ ...i, key: i.name.trim().toLowerCase() }));
  const got = items.filter((i) => have.has(i.key)).length;
  const save = (keys: string[]) => setHaveAll({ ...haveAll, [r.id]: keys });
  const toggle = (k: string) => save(have.has(k) ? [...have].filter((x) => x !== k) : [...have, k]);

  return (
    <section className="rise-in mt-5 rounded-[18px] border border-line bg-card p-5" aria-label="Grocery list">
      <div className="flex items-center justify-between gap-3">
        <h3 className="display text-base whitespace-nowrap">Grocery list</h3>
        <p className="tabular text-sm text-ink-soft" aria-live="polite">{got} of {items.length} in the kitchen</p>
      </div>
      <div className="grow-strip mt-2.5" style={{ "--p": items.length ? got / items.length : 0 } as React.CSSProperties} />
      <ul className="mt-3 grid gap-x-6 sm:grid-cols-2">
        {items.map((i, n) => {
          const done = have.has(i.key);
          const id = `have-${r.id}-${n}`;
          return (
            <li key={n} className="flex items-center gap-3 border-b border-line/70 py-2">
              <input id={id} type="checkbox" className="size-5 shrink-0 accent-leaf" checked={done} onChange={() => toggle(i.key)} />
              <label htmlFor={id} className={cn("min-w-0 flex-1 cursor-pointer", done && "text-ink-faint")}>
                <span className="strike" data-done={done}>
                  <span className={cn("tabular font-semibold", !done && "text-accent")}>{[i.amount, i.unit].filter(Boolean).join(" ")}</span> {cleanName(i.name) || i.name}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {got > 0 && (
        <button type="button" className="mt-3 text-sm text-ink-soft underline hover:text-accent" onClick={() => save([])}>Uncheck all</button>
      )}
    </section>
  );
}
