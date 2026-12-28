// Przepis ze zdjęcia (2.1 / 2.2): fragment promptu dla pól "recipe" i "dish_photo" + porządkowanie odpowiedzi AI.
// Pełny prompt składa recipe-from-photo (klasyfikacja kind + RECIPE_PROMPT + DISH_PROMPT); zdjęcia są dołączone do zapytania.

import { INGREDIENT_RULES, STEP_RULES, TAGS_LINE, finalTags, normalizeIngredients, normalizeSteps, type Ingredient, type Step, type Json } from '../recipeRules.ts'

export type RecipeDraft = {
  name: string
  description: string | null
  prep_time: number | null
  servings: number | null
  difficulty: 'easy' | 'medium' | 'hard' | null
  temperature: 'hot' | 'cold' | null
  tags: string[]
  notes: string | null
  ingredients: Ingredient[]
  steps: Step[]
}

export type DishPhoto = { image: number; box: [number, number, number, number] }

// ─── Prompt ───────────────────────────────────────────────────────────

export const RECIPE_PROMPT = `POLE "recipe" — wypełnij TYLKO dla kind "recipe_with_photo" i "recipe_text"; dla pozostałych: null.
Przepisz przepis widoczny na zdjęciach:
{
  "name": "nazwa dania (tytuł przepisu)",
  "description": "1–2 zdania o daniu lub null",
  "prep_time": łączny_czas_w_minutach_lub_null,
  "servings": liczba_porcji_lub_null,
  "difficulty": "easy" | "medium" | "hard" | null,
  "temperature": "hot" | "cold" | null,
  "tags": ["tagi TYLKO z listy TAGI niżej, 2–5 pasujących"],
  "notes": "uwagi, porady, warianty, propozycje podania — string lub null",
  "ingredients": [{"amount": "string|null", "unit": "string|null", "name": "string"}],
  "steps": ["krok 1", "krok 2"]
}

ODCZYT ZDJĘĆ:
- Zdjęcia mogą być stroną książki, wydrukiem, ekranem albo kartką z pismem odręcznym — czytaj uważnie, także krzywe, wygięte, odbite lub częściowo zacienione strony.
- Kilka zdjęć to zwykle kolejne strony JEDNEGO przepisu — połącz je w jeden przepis (składniki i kroki w kolejności stron, bez powtórzeń).
- Pomiń numery stron, nagłówki rozdziałów, stopki, reklamy, podpisy pod zdjęciami i INNE przepisy z tej samej strony — bierz tylko przepis, którego dotyczy zdjęcie (zwykle największy / środkowy).
- Gdy przepis ma części (np. ciasto, krem, polewa), zachowaj je w krokach w kolejności z oryginału.
- NIE zmyślaj: ilości, czasy, temperatury i kroki tylko takie, jakie są na zdjęciu. Nieczytelna ilość → null. Brak kroków na zdjęciu → "steps": [].
- prep_time i servings tylko, gdy przepis je podaje (lub wynikają jednoznacznie z podanych czasów); inaczej null. difficulty i temperature możesz ocenić sam.
- Wszystko po polsku (przetłumacz, jeśli przepis jest w innym języku; jednostki imperialne zamień na metryczne).

${INGREDIENT_RULES}

${STEP_RULES}

${TAGS_LINE}

POLE "dish_photo" — tylko gdy na którymś zdjęciu jest FOTOGRAFIA GOTOWEJ POTRAWY z tego przepisu (np. zdjęcie dania w książce obok tekstu):
{"image": indeks_zdjęcia_od_0, "box": [ymin, xmin, ymax, xmax]}
- "box": prostokąt w skali 0–1000 względem tego zdjęcia, obejmujący SAMĄ fotografię potrawy — bez tekstu przepisu, tytułu, podpisu i marginesów strony.
- Nie wskazuj ilustracji pojedynczych składników, rysunków, zdjęć autora, zdjęć etapów przygotowania ani zdjęć innych dań.
- Gdy takiej fotografii nie ma (albo kind to nie "recipe_with_photo"): "dish_photo": null.`

// ─── Porządkowanie odpowiedzi AI ──────────────────────────────────────

function text(v: unknown): string | null {
  if (Array.isArray(v)) v = v.map(x => text(x)).filter(Boolean).join('\n')
  if (v == null || typeof v === 'object') return null
  const s = String(v).trim()
  return s && !/^(null|brak|none|n\/a)$/i.test(s) ? s : null
}

// 45 | "45" | "45 min" | "4 porcje" → liczba całkowita > 0 (do max) albo null
function positiveInt(v: unknown, max: number): number | null {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0] ?? '')
  if (!Number.isFinite(n)) return null
  const r = Math.round(n)
  return r > 0 && r < max ? r : null
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  const s = String(v ?? '').trim().toLowerCase()
  return (allowed as readonly string[]).includes(s) ? s as T : null
}

export function normalizeRecipe(raw: Json): RecipeDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const name = text(raw.name)
  if (!name) return null
  const prep_time = positiveInt(raw.prep_time, 60 * 24 * 3)
  const tags = Array.isArray(raw.tags) ? raw.tags : typeof raw.tags === 'string' ? raw.tags.split(',') : []
  return {
    name,
    description: text(raw.description),
    prep_time,
    servings: positiveInt(raw.servings, 50),
    difficulty: oneOf(raw.difficulty, ['easy', 'medium', 'hard'] as const),
    temperature: oneOf(raw.temperature, ['hot', 'cold'] as const),
    tags: finalTags(tags.map((t: unknown) => String(t).trim()), prep_time),
    notes: text(raw.notes),
    ingredients: normalizeIngredients(raw.ingredients),
    steps: normalizeSteps(raw.steps),
  }
}

// Prostokąt zdjęcia potrawy: indeks w [0, imageCount), [ymin, xmin, ymax, xmax] w 0–1000, min. ~8% każdego boku
const MIN_SIDE = 80

export function normalizeDishPhoto(raw: Json, imageCount: number): DishPhoto | null {
  if (!raw || typeof raw !== 'object') return null
  const image = Number(raw.image ?? 0)
  if (!Number.isInteger(image) || image < 0 || image >= imageCount) return null
  const box = Array.isArray(raw.box) ? raw.box.map(Number) : []
  if (box.length !== 4 || box.some((n: number) => !Number.isFinite(n) || n < 0 || n > 1000)) return null
  const [ymin, xmin, ymax, xmax] = box.map((n: number) => Math.round(n))
  if (ymax - ymin < MIN_SIDE || xmax - xmin < MIN_SIDE) return null
  return { image, box: [ymin, xmin, ymax, xmax] }
}
