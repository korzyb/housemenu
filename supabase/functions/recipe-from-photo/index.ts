// Przepis ze zdjęcia (kontrakt: doc/przepis-ze-zdjecia.md). Jedno zapytanie do Gemini rozpoznaje, co jest na zdjęciach:
// - recipe_with_photo — tekst przepisu + fotografia potrawy (np. strona książki) → przepis + prostokąt zdjęcia potrawy (2.1)
// - recipe_text       — sam tekst przepisu (np. odręczna kartka) → przepis + zdjęcia potrawy z sieci (2.2)
// - dish              — samo danie → nazwa dania + przepisy z polskich serwisów (2.3)
// - none              — nic z tego
// Wejście: { images: [{ data: base64 (bez prefiksu data:), mimeType: "image/jpeg" }] } — 1–4 zdjęć (kolejne strony przepisu)
//          { query: "placki ziemniaczane" }                                        — ponowne szukanie przepisów (2.3)
// Wyjście: { kind, recipe, dishPhoto, photoCandidates, dishName, recipeCandidates } — zawsze komplet pól.
// Części: _shared/photoRecipe/recipe.ts (2.1), photos.ts (2.2), dish.ts (2.3). Zdjęcia nie są nigdzie zapisywane.

import { AiError, callGemini, corsHeaders, errorResponse, jsonResponse } from '../_shared/gemini.ts'
import { RECIPE_PROMPT, normalizeDishPhoto, normalizeRecipe } from '../_shared/photoRecipe/recipe.ts'
import { findDishPhotos } from '../_shared/photoRecipe/photos.ts'
import { DISH_PROMPT, findDishRecipes } from '../_shared/photoRecipe/dish.ts'

const MAX_IMAGES = 4
const MAX_BASE64 = 6 * 1024 * 1024    // jedno zdjęcie (~4,5 MB; aplikacja i tak zmniejsza je przed wysłaniem)
const MAX_TOTAL = 12 * 1024 * 1024    // wszystkie razem
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
const KINDS = ['recipe_with_photo', 'recipe_text', 'dish', 'none']
const NO_STEPS = 'Kroków nie udało się odczytać — uzupełnij je w edycji przepisu.'

const PROMPT = `Na zdjęciach jest przepis kulinarny, gotowe danie albo coś innego. Kilka zdjęć to kolejne strony JEDNEGO przepisu.

POLE "kind" — co jest na zdjęciach:
- "recipe_with_photo" — tekst przepisu (składniki i/lub kroki) ORAZ fotografia gotowej potrawy (np. strona książki kucharskiej, wydruk ze zdjęciem).
- "recipe_text" — tekst przepisu bez fotografii gotowej potrawy (np. odręczna kartka, strona bez zdjęcia, zrzut ekranu z samym tekstem).
- "dish" — gotowe danie / potrawa (talerz, garnek, blacha) bez tekstu przepisu.
- "none" — nic z powyższych.

Zwróć WYŁĄCZNIE JSON:
{"kind": "recipe_with_photo" | "recipe_text" | "dish" | "none", "recipe": {…} | null, "dish_photo": {"image": 0, "box": [ymin, xmin, ymax, xmax]} | null, "dish_name": "string" | null, "search_query": "string" | null}

${RECIPE_PROMPT}

${DISH_PROMPT}

Pole "search_query":
- Dla kind "recipe_text": krótka nazwa TYPU dania (1–4 słowa, małymi literami, w mianowniku) do szukania zdjęcia potrawy w polskich serwisach kulinarnych. Dla nazw własnych zamień ją na typ dania (np. "ciasto babci Zosi" ze śliwkami na drożdżowym cieście → "ciasto drożdżowe ze śliwkami").
- Dla każdego innego kind: null.`

type Img = { data: string; mimeType: string }

const EMPTY = { recipe: null, dishPhoto: null, photoCandidates: [], dishName: null, recipeCandidates: [] }

function str(v: unknown): string | null {
  const s = v == null || typeof v === 'object' ? '' : String(v).trim()
  return s && !/^(null|brak|none)$/i.test(s) ? s : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json()

    // 2.3 — szukanie przepisów po poprawionej nazwie dania
    const query = str(body?.query)?.slice(0, 120)
    if (query && !body?.images) {
      return jsonResponse({ ...EMPTY, kind: 'dish', dishName: query, recipeCandidates: await findDishRecipes(query) })
    }

    const list = Array.isArray(body?.images) ? body.images : []
    if (!list.length) return jsonResponse({ error: 'Brak zdjęcia' }, 400)
    if (list.length > MAX_IMAGES) return jsonResponse({ error: `Maksymalnie ${MAX_IMAGES} zdjęcia naraz` }, 400)
    const images: Img[] = list.map((i: { data?: unknown; mimeType?: unknown }) => ({
      data: String(i?.data ?? '').replace(/^data:[^,]*,/, ''),
      mimeType: String(i?.mimeType ?? 'image/jpeg'),
    }))
    if (images.some(i => !i.data)) return jsonResponse({ error: 'Brak zdjęcia' }, 400)
    if (images.some(i => i.data.length > MAX_BASE64)) return jsonResponse({ error: 'Zdjęcie jest za duże' }, 413)
    if (images.reduce((s, i) => s + i.data.length, 0) > MAX_TOTAL) return jsonResponse({ error: 'Zdjęcia są za duże — wybierz mniej' }, 413)
    if (images.some(i => !TYPES.includes(i.mimeType))) return jsonResponse({ error: 'Nieobsługiwany format zdjęcia' }, 415)

    const raw = await callGemini({
      images,
      prompt: PROMPT,
      temperature: 0.2,
      maxOutputTokens: 8192,
      json: true,
      timeoutMs: 60000,
    })

    // deno-lint-ignore no-explicit-any
    let parsed: any
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new AiError('AI zwróciło niepełną odpowiedź — spróbuj ponownie', 502)
    }
    const kind: string =KINDS.includes(parsed?.kind) ? parsed.kind : 'none'

    if (kind === 'dish') {
      const dishName = str(parsed.dish_name)?.slice(0, 120) ?? null
      return jsonResponse({ ...EMPTY, kind, dishName, recipeCandidates: dishName ? await findDishRecipes(dishName) : [] })
    }
    if (kind === 'none') return jsonResponse({ ...EMPTY, kind })

    const draft = normalizeRecipe(parsed.recipe)
    if (!draft) return jsonResponse({ ...EMPTY, kind: 'none' })
    const recipe = {
      ...draft,
      notes: draft.steps.length ? draft.notes : [draft.notes, NO_STEPS].filter(Boolean).join('\n\n'),
      steps_mode: 'atomic',
      import_source: 'photo',
    }

    const dishPhoto = kind === 'recipe_with_photo' ? normalizeDishPhoto(parsed.dish_photo, images.length) : null
    // Zdjęcia z sieci: dla przepisu bez zdjęcia potrawy, a także gdy AI nie wskazało poprawnego prostokąta
    // (kind zostaje recipe_with_photo — aplikacja po prostu nie zaproponuje wycinka)
    const photoCandidates = dishPhoto
      ? []
      : await findDishPhotos(str(parsed.search_query) || recipe.name).catch(() => [])

    return jsonResponse({ ...EMPTY, kind, recipe, dishPhoto, photoCandidates })
  } catch (err) {
    return errorResponse(err, 'recipe-from-photo')
  }
})
