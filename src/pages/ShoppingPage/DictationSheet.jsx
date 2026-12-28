import { useState, useEffect, useRef } from 'react'
import BottomSheet from '../../components/BottomSheet/BottomSheet'
import { startDictation } from '../../lib/speech'
import styles from './DictationSheet.module.css'

// Dyktowanie listy zakupów: mikrofon słucha od razu po otwarciu, tekst widać na bieżąco.
// „Gotowe” (albo koniec mowy) → onDone(tekst) — produkty rozpoznaje AI w ProductsSheet.
export default function DictationSheet({ onClose, onDone }) {
  const [text, setText] = useState('')
  const [error, setError] = useState(null)
  const [listening, setListening] = useState(true)
  const stopRef = useRef(null)
  const doneRef = useRef(false) // „Gotowe” kliknięte — po zatrzymaniu przekaż tekst dalej

  const listen = () => startDictation({
    onText: setText,
    onError: setError,
    onEnd: finalText => {
      setListening(false)
      if (doneRef.current && finalText.trim()) onDone(finalText.trim())
    },
  })

  useEffect(() => {
    stopRef.current = listen()
    return () => stopRef.current?.()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function finish() {
    if (!listening) {
      if (text.trim()) onDone(text.trim())
      return
    }
    doneRef.current = true
    stopRef.current?.()
  }

  function restart() {
    setError(null)
    setText('')
    setListening(true)
    doneRef.current = false
    stopRef.current = listen()
  }

  return (
    <BottomSheet isOpen onClose={onClose} title="🎤 Podyktuj zakupy">
      <div className={styles.content}>
        <div className={`${styles.mic} ${listening ? styles.micOn : ''}`} aria-hidden="true">🎤</div>
        <p className={styles.status}>
          {error ?? (listening ? 'Słucham… powiedz, co kupić, np. „dwa litry mleka, chleb i trzy cebule”.' : 'Koniec nagrania.')}
        </p>
        {text && <p className={styles.text}>„{text}”</p>}

        {(listening || text) && !error && (
          <button className="btn-primary" onClick={finish} disabled={!text.trim()} type="button">
            {listening ? 'Gotowe' : 'Rozpoznaj produkty'}
          </button>
        )}
        {!listening && (
          <button className={`btn-glow ${styles.secondary}`} onClick={restart} type="button">🎤 Nagraj jeszcze raz</button>
        )}
      </div>
    </BottomSheet>
  )
}
