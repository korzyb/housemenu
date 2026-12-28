// Lista zakupów ze zdjęcia: kartka z listą (także odręczna), zrzut ekranu wiadomości, lista składników z przepisu,
// opakowanie produktu. Gemini odczytuje produkty z ilościami; łączenie z listą i sumowanie robi aplikacja
// (src/lib/shoppingActions.js → shopping-normalize), tak jak dla listy z planu.
// Wejście: { image: base64 (bez prefiksu data:), mimeType: "image/jpeg" } — zdjęcie
//          { text: "dwa litry mleka chleb i trzy cebule" }                — lista podyktowana głosem
// Wyjście: { items: [{ name, amount, unit }] } — pusta lista, gdy na zdjęciu nie ma produktów.
// Zdjęcie nie jest nigdzie zapisywane.

import { AiError, callGemini, corsHeaders, errorResponse, jsonResponse } from '../_shared/gemini.ts'

const MAX_BASE64 = 6 * 1024 * 1024 // ~4,5 MB zdjęcia (aplikacja i tak zmniejsza je przed wysłaniem)
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { image, mimeType = 'image/jpeg', text } = await req.json()
    const spoken = String(text ?? '').trim().slice(0, 3000)
    const data = String(image ?? '').replace(/^data:[^,]*,/, '')
    if (!spoken) {
      if (!data) return jsonResponse({ error: 'Brak zdjęcia' }, 400)
      if (data.length > MAX_BASE64) return jsonResponse({ error: 'Zdjęcie jest za duże' }, 413)
      if (!TYPES.includes(mimeType)) return jsonResponse({ error: 'Nieobsługiwany format zdjęcia' }, 415)
    }

    const FIELDS = `- "name": produkt w mianowniku, małą literą (popraw oczywiste literówki i skróty: "pomid." → "pomidory").
- "amount": liczba jako tekst ("2", "0.5", "1-2") albo null, gdy ilości nie podano.
- "unit": jednostka ("g", "kg", "ml", "l", "szt.", "opak.", "łyżka"…) albo null.

Zwróć WYŁĄCZNIE JSON: {"items": [{"name": "string", "amount": "string|null", "unit": "string|null"}]}
Jeśli nie ma żadnych produktów: {"items": []}`

    const raw = await callGemini({
      ...(spoken ? {} : { images: [{ mimeType, data }] }),
      prompt: spoken
        ? `To lista zakupów podyktowana głosem (tekst z rozpoznawania mowy — bywają błędy, brak przecinków i liczby słowami).
Wypisz WSZYSTKIE produkty do kupienia, po polsku. Liczby słowami zamień na cyfry ("dwa litry mleka" → amount "2", unit "l").
Pomiń słowa, które nie są produktami ("kup", "dodaj", "jeszcze", "i", "a także"). Rozdziel produkty, gdy brak przecinków
("mleko chleb masło" → trzy produkty). Błędy rozpoznawania popraw w kontekście zakupów spożywczych.

${FIELDS}

PODYKTOWANE: "${spoken.replace(/"/g, "'")}"`
        : `Na zdjęciu jest lista zakupów albo coś, z czego da się ją zrobić: kartka (często pisana odręcznie),
zrzut ekranu wiadomości, lista składników z przepisu, opakowanie produktu.
Wypisz WSZYSTKIE produkty do kupienia, które widać, po polsku.
Pismo odręczne odczytuj w kontekście zakupów spożywczych (np. "mleko", nie "mieko").
Pomiń skreślone i odhaczone pozycje, nagłówki, ceny, daty, podpisy.
Przy liście składników przepisu weź tylko składniki (bez kroków). Przy zdjęciu opakowania: jeden produkt (np. "jogurt grecki").

${FIELDS}`,
      temperature: 0.1,
      maxOutputTokens: 4096,
      json: true,
      timeoutMs: 60000,
    })

    let parsed: { items?: { name?: unknown; amount?: unknown; unit?: unknown }[] }
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new AiError('AI zwróciło niepełną odpowiedź — spróbuj ponownie', 502)
    }
    const items = (parsed.items ?? [])
      .filter(i => i?.name && String(i.name).trim())
      .slice(0, 100)
      .map(i => ({
        name: String(i.name).trim(),
        amount: i.amount != null && String(i.amount).trim() ? String(i.amount).trim() : null,
        unit: i.unit != null && String(i.unit).trim() ? String(i.unit).trim() : null,
      }))
    return jsonResponse({ items })
  } catch (err) {
    return errorResponse(err, 'shopping-from-photo')
  }
})
