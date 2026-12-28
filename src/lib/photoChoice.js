// Wybór zdjęcia przepisu w formularzu (karuzela PhotoChoiceCarousel) — czyste funkcje, bez Reacta.
// Opcja: { id, src, label, sub?, link?, url? | data? } — url: zdjęcie z sieci (trafia do photo_url),
// data: base64 zdjęcia z aplikacji (wycięte / własne — po zapisie do store-photo).
// Stan wyboru: { options, value } — value: id opcji, null („Bez zdjęcia”) albo MANUAL (adres wpisany ręcznie).

export const MANUAL = 'manual'

// crop / own: { data, preview } | null; web: [{ url, name, source, page_url }]
export function buildPhotoOptions({ crop = null, own = null, web = [] } = {}) {
  const out = []
  if (crop?.data) out.push({ id: 'crop', src: crop.preview, label: 'Wycięte ze zdjęcia', data: crop.data })
  if (own?.data) out.push({ id: 'own', src: own.preview, label: 'Twoje zdjęcie', data: own.data })
  web.forEach((p, i) => {
    if (p?.url) out.push({ id: `web${i}`, src: p.url, label: p.source || 'Z sieci', sub: p.name || undefined, link: p.page_url || undefined, url: p.url })
  })
  return out
}

// Domyślny wybór: preferowana opcja (jeśli jest), inaczej pierwsza, inaczej „Bez zdjęcia”
export function defaultChoice(options, prefer = null) {
  if (prefer && options.some(o => o.id === prefer)) return prefer
  return options[0]?.id ?? null
}

const optionOf = (choice) => choice?.options.find(o => o.id === choice.value) ?? null

// Wartość pola „Link do zdjęcia” po wyborze w karuzeli (wycięte / własne / bez zdjęcia → puste)
export const choiceUrl = choice => optionOf(choice)?.url ?? ''

// Zdjęcie do wysłania do store-photo po zapisie (tylko gdy wybrano wycięte / własne)
export const choiceData = choice => optionOf(choice)?.data ?? null

// Podgląd wybranego zdjęcia z danych (blob:) — pole z linkiem jest wtedy puste
export const choicePreview = choice => (optionOf(choice)?.data ? optionOf(choice).src : null)

// Przepis o tej samej nazwie (bez wielkości liter i spacji na brzegach) albo null
export function findDuplicate(recipes, name) {
  const n = String(name ?? '').trim().toLowerCase()
  if (!n) return null
  return (recipes ?? []).find(r => String(r?.name ?? '').trim().toLowerCase() === n) ?? null
}
