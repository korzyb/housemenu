// Szukanie prawdziwego przepisu w sieci dla nazwy dania zaproponowanej przez AI.
// Źródła: kilka polskich serwisów (niżej). Zwraca nazwę ze strony, link i zdjęcie.
// AI samo nie przegląda sieci — linki podane z pamięci bywają zmyślone, dlatego szukamy po nazwie.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const KS = 'https://www.kwestiasmaku.com'

export type WebRecipe = { name: string; url: string; photo_url: string | null; source: string }

const decode = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))

async function getText(url: string, timeoutMs = 8000): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pl' }, signal: AbortSignal.timeout(timeoutMs) })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

function meta(html: string, prop: string): string | null {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i')) ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i'))
  return m ? decode(m[1]) : null
}

async function isImage(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(5000) })
    return res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')
  } catch {
    return false
  }
}

// Kwestia Smaku: og:image to miniatura 250×250 („…_00.jpg”, „…-00_2.jpg”), pełne zdjęcie ma w nazwie 01
// („…-01.jpg”, „…-01_0.jpg”). html — strona przepisu: najpewniej wziąć pełne zdjęcie, które na niej jest.
export async function fullKwestiaPhoto(photo: string | null, html?: string): Promise<string | null> {
  if (!photo || !/kwestiasmaku\.com/.test(photo)) return photo
  const m = photo.match(/^(.*\/)([^/]+?)([_-])00(_\d+)?\.jpg$/i)
  if (!m) return photo
  const [, dir, stem, sep, suffix = ''] = m
  // Na stronie: nowsze przepisy „…-01.jpg” / „…-01_0.jpg”, starsze „…_przepis.jpg” / „…_.jpg”
  const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const onPage = ['[_-]01(?:_\\d+)?', '_przepis', '_']
    .map(end => html?.match(new RegExp(`files/(${esc}${end}\\.jpg)`, 'i'))?.[1])
    .filter((f): f is string => !!f)
  const candidates = [
    ...onPage.map(f => dir + f),
    `${dir}${stem}${sep}01${suffix}.jpg`,
    `${dir}${stem}${sep}01.jpg`,
    `${dir}${stem}-01.jpg`,
  ].filter((c, i, all) => c !== photo && all.indexOf(c) === i)
  for (const c of candidates) {
    if (await isImage(c)) return c
  }
  return photo
}

// WordPress: og:image bywa przyciętą wersją („…-1444x443.jpg”) — spróbuj oryginału
async function fullWpPhoto(photo: string | null): Promise<string | null> {
  const original = photo?.replace(/-\d+x\d+(\.(?:jpe?g|png|webp))$/i, '$1')
  if (!photo || !original || original === photo) return photo
  return await isImage(original) ? original : photo
}

// ── Źródła: sprawdzone polskie serwisy, przeszukiwane bez klucza API ──
type Candidate = { title: string; url: string; source: string }

// Kwestia Smaku — wyniki wyszukiwarki w HTML
async function searchKwestia(query: string): Promise<Candidate[]> {
  const html = await getText(`${KS}/szukaj?search_api_views_fulltext=${encodeURIComponent(query)}`)
  if (!html) return []
  const re = /<a href="((?:\/[a-z0-9_-]+)+\/przepis\.html|\/przepis\/[a-z0-9_-]+)"[^>]*>([^<]+)<\/a>/g
  return [...html.matchAll(re)].slice(0, 10)
    .map(m => ({ title: decode(m[2]).trim(), url: KS + m[1], source: 'kwestiasmaku.pl' }))
}

// Blogi na WordPressie — publiczne REST API z wyszukiwaniem
const WP_SOURCES = [
  { base: 'https://kuchniaagaty.pl', source: 'kuchniaagaty.pl' },
  { base: 'https://jadlonomia.com',  source: 'jadlonomia.com' },
  { base: 'https://mojewypieki.com', source: 'mojewypieki.com' },
]

async function searchWordPress(base: string, source: string, query: string): Promise<Candidate[]> {
  const json = await getText(`${base}/wp-json/wp/v2/posts?search=${encodeURIComponent(query)}&per_page=8&_fields=link,title`)
  if (!json) return []
  try {
    const posts = JSON.parse(json) as { link?: string; title?: { rendered?: string } }[]
    return posts
      .filter(p => p.link && p.title?.rendered)
      .map(p => ({ title: decode(p.title!.rendered!).replace(/<[^>]+>/g, '').trim(), url: p.link!, source }))
  } catch {
    return []
  }
}

// Dopasowanie tytułu do nazwy dania: jaka część słów z nazwy jest w tytule (z odmianą: „wołowy” ≈ „wołowa”),
// z lekką karą za dodatki w tytule („Gulasz wołowy z whisky” < „Gulasz wołowy”); próg 0.6 dopuszcza 1–3 dodatkowe słowa
const STOP = new Set(['z', 'ze', 'i', 'w', 'we', 'na', 'do', 'po', 'od', 'oraz', 'bez', 'dla', 'la', 'lub', 'przepis'])
const words = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter(w => w.length > 1 && !STOP.has(w))
const stem = (w: string) => w.slice(0, Math.max(3, Math.min(5, w.length - 1)))

export function matchScore(query: string, title: string): number {
  const q = words(query)
  const t = words(title)
  if (!q.length || !t.length) return 0
  const hit = q.filter(w => t.some(x => x.startsWith(stem(w)) || w.startsWith(stem(x)))).length
  return hit / q.length - 0.12 * Math.max(0, t.length - hit)
}

// Tytuł strony → nazwa dania: bez nazwy serwisu i końcowego „przepis” („Placki - przepis | Moje Wypieki” → „Placki”)
const cleanTitle = (t: string) => t
  .replace(/\s*[|–-]\s*(Kwestia Smaku|Kuchnia Agaty|Jadłonomia|Moje Wypieki).*$/i, '')
  .replace(/\s*[-–]?\s*przepis\s*$/i, '')
  .trim()

// Kandydaci ze wszystkich serwisów, od najlepiej pasującego (przy remisie losowo — żeby źródła się przeplatały)
async function rankedCandidates(query: string, minScore: number) {
  const lists = await Promise.all([
    searchKwestia(query),
    ...WP_SOURCES.map(s => searchWordPress(s.base, s.source, query)),
  ])
  const ranked = lists.flat()
    .map(c => ({ ...c, score: matchScore(query, c.title) }))
    .filter(c => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
  // Prawie równie dobre trafienia (różnica ≤ 0.05) — kolejność losowa, żeby nie zawsze wygrywał ten sam serwis
  const best = ranked[0]?.score ?? 0
  const top = ranked.filter(c => c.score >= best - 0.05).sort(() => Math.random() - 0.5)
  return [...top, ...ranked.filter(c => !top.includes(c))]
}

// Strona przepisu → nazwa ze strony, link, pełne zdjęcie (null — strona nie odpowiada)
async function pageRecipe(c: Candidate): Promise<WebRecipe | null> {
  const page = await getText(c.url)
  if (!page) return null
  const title = cleanTitle(meta(page, 'og:title') ?? c.title)
  const og = meta(page, 'og:image')
  const photo = c.source === 'kwestiasmaku.pl' ? await fullKwestiaPhoto(og, page) : await fullWpPhoto(og)
  return { name: title || c.title, url: c.url, photo_url: photo, source: c.source }
}

// Najlepiej pasujący przepis ze wszystkich serwisów
export async function findWebRecipe(query: string): Promise<WebRecipe | null> {
  for (const c of (await rankedCandidates(query, 0.6)).slice(0, 3)) {
    const r = await pageRecipe(c)
    if (r) return r
  }
  return null
}

// Kilka różnych przepisów na to danie (do wyboru w karuzeli), ze zdjęciem; najpierw z różnych serwisów.
// minScore niższy niż w findWebRecipe — przy nazwach rozpoznanych ze zdjęcia lepiej pokazać coś bliskiego niż nic.
export async function findWebCandidates(query: string, n = 3, minScore = 0.5): Promise<WebRecipe[]> {
  const ranked = await rankedCandidates(query, minScore)
  const seen = new Set<string>()
  const firstPerSource = ranked.filter(c => !seen.has(c.source) && !!seen.add(c.source))
  const order = [...firstPerSource, ...ranked.filter(c => !firstPerSource.includes(c))]
  const pages = await Promise.all(order.slice(0, n + 2).map(pageRecipe))
  return pages.filter((r): r is WebRecipe => !!r && !!r.photo_url).slice(0, n)
}

// Układ 3 propozycji: dwie pierwsze z bazy użytkownika, trzecia z sieci.
// Gdy AI dało mniej z bazy (albo nic nowego) — luki uzupełnia reszta; propozycja z sieci zostaje ostatnia.
export function orderOptions<T extends { name: string; from_db: boolean }>(all: T[]): T[] {
  const seen = new Set<string>()
  const unique = all.filter(o => {
    const k = o.name.trim().toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const db = unique.filter(o => o.from_db)
  const web = unique.filter(o => !o.from_db)
  const firstTwo = [...db, ...web.slice(1)].slice(0, 2)
  const last = web[0] ?? db[2]
  return last ? [...firstTwo, last] : firstTwo
}

// Wiele wyszukiwań naraz, z limitem równoległych zapytań (każde wyszukiwanie pyta 4 serwisy)
export async function findWebRecipes(queries: string[], concurrency = 4): Promise<Map<string, WebRecipe | null>> {
  const unique = [...new Set(queries.map(q => q.trim()).filter(Boolean))]
  const out = new Map<string, WebRecipe | null>()
  let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, async () => {
    while (next < unique.length) {
      const q = unique[next++]
      out.set(q, await findWebRecipe(q))
    }
  }))
  return out
}
