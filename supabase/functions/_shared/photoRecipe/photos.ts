// 2.2 — propozycje zdjęcia potrawy z sieci dla przepisu bez zdjęcia (np. odręczna kartka).
// Zdjęcia bierzemy z prawdziwych przepisów w polskich serwisach (findWebCandidates z webrecipe.ts).

import { findWebCandidates, type WebRecipe } from '../webrecipe.ts'

export type PhotoCandidate = { url: string; name: string; source: string; page_url: string }

// Słowa pomijane przy skracaniu nazwy („kotlet schabowy z ziemniakami” → „kotlet schabowy”)
const STOP = new Set(['z', 'ze', 'i', 'w', 'we', 'na', 'do', 'po', 'od', 'oraz', 'bez', 'dla', 'lub', 'a', 'babci', 'mamy', 'domowy', 'domowa', 'domowe'])

// Warianty zapytania od najdokładniejszego: pełna nazwa → 2 pierwsze słowa → pierwsze słowo (≥ 4 litery); max 3
export function queryVariants(query: string): string[] {
  const full = query.trim().replace(/\s+/g, ' ')
  if (!full) return []
  const ws = full.split(' ').filter(w => !STOP.has(w.toLowerCase()))
  const out = [full]
  if (ws.length >= 2) out.push(ws.slice(0, 2).join(' '))
  if (ws[0] && ws[0].length >= 4) out.push(ws[0])
  return [...new Set(out.map(v => v.toLowerCase()))].slice(0, 3)
}

// Do n zdjęć potraw; kolejne warianty pytamy po kolei, tylko gdy wciąż brakuje zdjęć
// (każde findWebCandidates odpytuje 4 serwisy). Bez duplikatów — po adresie zdjęcia i po stronie przepisu.
export async function findDishPhotos(query: string, n = 3): Promise<PhotoCandidate[]> {
  const out: PhotoCandidate[] = []
  const seen = new Set<string>()
  for (const q of queryVariants(query)) {
    if (out.length >= n) break
    let found: WebRecipe[]
    try {
      found = await findWebCandidates(q, n)
    } catch {
      continue
    }
    for (const r of found) {
      if (out.length >= n) break
      if (!r.photo_url || seen.has(r.photo_url) || seen.has(r.url)) continue
      seen.add(r.photo_url)
      seen.add(r.url)
      out.push({ url: r.photo_url, name: r.name, source: r.source, page_url: r.url })
    }
  }
  return out
}
