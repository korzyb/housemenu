// Dyktowanie (Web Speech API — w Chrome na Androidzie rozpoznawanie mowy Google, po polsku).
// startDictation({ onText, onEnd, onError }) → funkcja stop(). onText(tekst) — na bieżąco (z wynikami częściowymi).

const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null

export const speechSupported = () => !!Recognition

const ERRORS = {
  'not-allowed':         'Brak dostępu do mikrofonu — zezwól na mikrofon dla tej aplikacji w ustawieniach przeglądarki.',
  'service-not-allowed': 'Brak dostępu do mikrofonu — zezwól na mikrofon dla tej aplikacji w ustawieniach przeglądarki.',
  'audio-capture':       'Nie wykryto mikrofonu.',
  'network':             'Rozpoznawanie mowy wymaga internetu.',
}

export function startDictation({ onText, onEnd, onError }) {
  const rec = new Recognition()
  rec.lang = 'pl-PL'
  rec.continuous = true      // nie kończ po pierwszej pauzie (Android i tak potrafi skończyć sam — wtedy onEnd)
  rec.interimResults = true

  let finalText = ''
  let current = ''
  rec.onresult = e => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) finalText = `${finalText} ${r[0].transcript}`.trim()
      else interim += r[0].transcript
    }
    current = `${finalText} ${interim}`.trim()
    onText(current)
  }
  rec.onerror = e => {
    if (e.error === 'no-speech' || e.error === 'aborted') return
    onError(ERRORS[e.error] ?? 'Nie udało się rozpoznać mowy. Spróbuj ponownie.')
  }
  rec.onend = () => onEnd(current)
  rec.start()

  return () => rec.stop()
}
