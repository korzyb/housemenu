// 2.3 — zdjęcie samego dania (talerz, garnek): nazwa dania od Gemini → kilka przepisów z polskich serwisów.

import { findWebCandidates, type WebRecipe } from '../webrecipe.ts'

// Fragment promptu (pole "dish_name"); pełny prompt składa recipe-from-photo/index.ts
export const DISH_PROMPT = `Pole "dish_name":
- Dla kind "dish": polska, typowa nazwa dania widocznego na zdjęciu — taka, jaka bywa w tytułach przepisów w polskich serwisach kulinarnych (np. "placki ziemniaczane", "spaghetti bolognese", "sernik", "pierogi ruskie").
- Małymi literami, w mianowniku, 1–4 słowa. Bez przymiotników ocennych ("pyszne", "domowe", "najlepszy"), bez opisu podania czy dodatków na talerzu ("z surówką", "na białym talerzu").
- Gdy nie masz pewności — podaj najbardziej prawdopodobną, ogólną nazwę (np. "gulasz wołowy" zamiast zgadywania regionalnej odmiany, "zupa krem" gdy nie widać z czego).
- Dla każdego innego kind: null.`

// Słowa, po których zwykle zaczyna się dopełnienie nazwy („pierogi z mięsem” → „pierogi”)
const TAIL = /\s+(?:z|ze|w|we|na|po|od|do|bez|oraz|i)\s+.*$/i

// Kolejne zapytania (bez powtórzeń, max 3): pełna nazwa → bez ostatniego dodatku „i …”
// („tarta z porami i boczkiem” → „tarta z porami”) → bez dopełnienia „z …” → pierwsze 2 słowa
function queries(name: string): string[] {
  const full = name.trim().replace(/\s+/g, ' ')
  const noLastAnd = full.replace(/\s+(?:i|oraz)\s+[^ ]+(?:\s+[^ ]+)?$/i, '').trim()
  const noTail = full.replace(TAIL, '').trim()
  const two = full.split(' ').slice(0, 2).join(' ').replace(/\s+(?:z|ze|w|we|na|po|od|do|bez|oraz|i)$/i, '')
  return [...new Set([full, noLastAnd, noTail, two].filter(q => q.length > 1))].slice(0, 3)
}

// Do n przepisów (ze zdjęciem) na danie o tej nazwie; najpierw z pełnej nazwy, potem krótsze warianty
export async function findDishRecipes(name: string, n = 3): Promise<WebRecipe[]> {
  const out: WebRecipe[] = []
  const seen = new Set<string>()
  for (const q of queries(name ?? '')) {
    if (out.length >= n) break
    const found = await findWebCandidates(q, n, 0.5).catch(() => [] as WebRecipe[])
    for (const r of found) {
      if (out.length < n && !seen.has(r.url)) {
        seen.add(r.url)
        out.push(r)
      }
    }
  }
  return out
}
