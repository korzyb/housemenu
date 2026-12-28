// Wspólne reguły i porządkowanie przepisu dla AI — import z linku (import-recipe) i ze zdjęcia (recipe-from-photo).
import { ALL_TAGS, cleanTags } from './tags.ts'

export type Ingredient = { amount: string | null; unit: string | null; name: string }
export type Step = { order: number; text: string }
// deno-lint-ignore no-explicit-any
export type Json = any

// Tagi wybierane przez AI — tylko z naszej listy (patrz _shared/tags.ts)
export const TAGS_LINE = `TAGI — wybierz 2–5, które NAPRAWDĘ opisują danie, wyłącznie z tej listy: ${ALL_TAGS.join(', ')}.
Pora: na które posiłki danie pasuje (zwykle 1–2). Rodzaj dania i główny składnik — jeśli jest na liście.
"słodkie" tylko dla słodkich dań; "dla dzieci" tylko gdy przepis jest wyraźnie dla dzieci; "szybkie" gdy do ok. 30 min;
"piekarnik" gdy danie głównie się piecze; "grill" tylko dla dań z grilla. Lepiej mniej tagów niż nietrafione.`

// ─── Reguły dla AI (wspólne dla obu trybów) ─────────────────────────────

export const INGREDIENT_RULES = `ZASADY SKŁADNIKÓW:
- Jedna pozycja na składnik, w kolejności z przepisu.
- "amount": liczba jako tekst z kropką dziesiętną ("225", "1.5", "0.5"); ułamki zamieniaj na dziesiętne; brak ilości → null.
- Gdy podano kilka miar (np. "225 g mąki 1½ szklanki o poj. 250 ml"), wybierz miarę wagową/metryczną (g, ml), pozostałe pomiń.
- "unit" krótko: g, kg, ml, l, łyżka, łyżeczka, szklanka, szt., szczypta, opak., ząbek, plaster — albo null.
- "name" w mianowniku, z ważnym doprecyzowaniem: "mąka pszenna", "jogurt grecki", "skórka z cytryny (świeżo otarta)".
- Uwagi o składnikach (np. "w temperaturze pokojowej") przenieś do "notes".`

export const STEP_RULES = `ZASADY KROKÓW (styl Thermomix — kroki ATOMOWE):
- Każdy krok = JEDNA czynność. Nie łącz czynności spójnikami "i", "z", "a następnie", "po czym".
- Dodanie KAŻDEGO składnika to OSOBNY krok i ZAWSZE z ilością z listy składników: "Dodaj 180 g jogurtu greckiego." (nie: "Dodaj jogurt").
  Jeśli zdanie łączy składniki z czynnością ("ubij jajka z cukrem", "wymieszaj mąkę z solą"), najpierw osobne kroki dodawania każdego składnika, potem osobny krok czynności.
- Jeśli danie się piecze, PIERWSZY krok to rozgrzanie piekarnika z temperaturą i trybem z przepisu. Przygotowanie formy (wyłożenie papierem, natłuszczenie) też osobno, przed ciastem.
- Podawaj parametry z oryginału: czas, temperaturę, tryb (termoobieg), obroty, ogień: "Miksuj 2 min na wysokich obrotach.", "Piecz 50 min w 170°C bez termoobiegu."
- Oczekiwanie i studzenie też są krokami: "Odstaw na 15 min.", "Ostudź na kratce."
- Czasownik w trybie rozkazującym na początku kroku ("Piecz", nie "Piec"; "Dodaj", nie "Dodać").
- Krótko: 1 zdanie, wyjątkowo 2. Wskazówki dot. jednej czynności (np. "użyj pół chochli ciasta") wstaw PRZED krokiem, którego dotyczą.
- Porady warunkowe ("jeśli lukier jest za gęsty…") i propozycje podania NIE są krokami — przenieś je do "notes".
- Zachowaj kolejność; nie pomijaj niczego i nie dodawaj od siebie (nie wymyślaj czasów ani temperatur, których nie ma).

PRZYKŁAD ROZBICIA:
Oryginał: "Piekarnik nagrzać do 180°C. Jajka ubić z cukrem, dodać jogurt i olej, krótko zmiksować. Mąkę wymieszać z proszkiem do pieczenia, przesiać do masy i wymieszać. Piec 45 minut."
Atomowo:
1. Rozgrzej piekarnik do 180°C.
2. Wbij 2 jajka do miski.
3. Dodaj 200 g cukru.
4. Ubij jajka z cukrem na kremową masę.
5. Dodaj 180 g jogurtu greckiego.
6. Dodaj 125 ml oleju.
7. Krótko zmiksuj do połączenia.
8. Do osobnej miski wsyp 225 g mąki.
9. Dodaj 2 łyżeczki proszku do pieczenia.
10. Wymieszaj suche składniki.
11. Przesiej suche składniki do masy.
12. Wymieszaj do połączenia.
13. Piecz 45 min w 180°C.`

// Tagi przepisu: z naszej listy; „szybkie” wynika z czasu (do 30 min), nie z oceny AI
export function finalTags(tags: unknown[], prepTime: unknown): string[] {
  const minutes = Number(prepTime)
  const quick = Number.isFinite(minutes) && minutes > 0 && minutes <= 30
  return cleanTags([...tags.filter(t => String(t).toLowerCase() !== 'szybkie'), ...(quick ? ['szybkie'] : [])])
}

export function normalizeIngredients(list: Json): Ingredient[] {
  return (Array.isArray(list) ? list : [])
    .filter((i: Json) => i?.name)
    .map((i: Json) => ({
      amount: i.amount != null && String(i.amount).trim() ? String(i.amount).trim() : null,
      unit: i.unit ? String(i.unit).trim() : null,
      name: String(i.name).trim(),
    }))
}

// AI czasem zwraca kroki jako obiekty z innym polem („step”, „instruction”…) — bierzemy pierwszy tekst
export function stepText(s: Json): string | null {
  if (typeof s === 'string') return s
  if (!s || typeof s !== 'object') return null
  const v = s.text ?? s.step ?? s.instruction ?? s.description ?? s.content ??
    Object.values(s).find((x: unknown) => typeof x === 'string' && x.trim().length > 3)
  return typeof v === 'string' ? v : null
}

export function normalizeSteps(list: Json): Step[] {
  return (Array.isArray(list) ? list : [])
    .map(stepText)
    .filter((t: unknown) => t && String(t).trim())
    .map((t: string, i: number) => ({ order: i + 1, text: String(t).trim() }))
}
