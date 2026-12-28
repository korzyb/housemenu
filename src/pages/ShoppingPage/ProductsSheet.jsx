import { useState, useEffect } from 'react'
import BottomSheet from '../../components/BottomSheet/BottomSheet'
import { invokeAi } from '../../lib/ai'
import { shrinkImage } from '../../lib/photo'
import styles from './ProductsSheet.module.css'

// Produkty ze zdjęcia albo z dyktowania → podgląd: rozpoznane pozycje do odznaczenia / poprawienia.
// Odczyt robi Edge Function shopping-from-photo (zdjęcie albo tekst). Dopisanie do listy robi strona Zakupów.
// source: { type: 'photo', file } | { type: 'voice', text }
// Renderuj warunkowo ({source && <ProductsSheet source={source} …/>}) — odczyt rusza przy pojawieniu się okna.
async function readProducts(source) {
  if (source.type === 'voice') {
    const { data, error } = await invokeAi('shopping-from-photo', { text: source.text })
    return { preview: null, error, items: data?.items ?? [] }
  }
  const img = await shrinkImage(source.file)
  const { data, error } = await invokeAi('shopping-from-photo', { image: img.data, mimeType: img.mimeType })
  return { preview: img.preview, error, items: data?.items ?? [] }
}

const TEXTS = {
  photo: { title: '📷 Produkty ze zdjęcia', reading: 'Odczytuję zdjęcie…', empty: 'Nie znalazłem produktów na zdjęciu. Spróbuj z bliższego kadru albo przy lepszym świetle.' },
  voice: { title: '🎤 Produkty z dyktowania', reading: 'Rozpoznaję produkty…', empty: 'Nie rozpoznałem produktów. Spróbuj jeszcze raz, np. „dwa litry mleka, chleb i trzy cebule”.' },
}

const amountText = i => [i.amount, i.unit].filter(Boolean).join(' ')
const productsLabel = n => `${n} ${n === 1 ? 'produkt' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'produkty' : 'produktów'}`

export default function ProductsSheet({ source, onClose, onAdd }) {
  const [state, setState] = useState({ loading: true, preview: null, error: null, items: [] })
  const [busy, setBusy] = useState(false)
  const t = TEXTS[source.type]

  useEffect(() => {
    let stale = false
    let preview = null
    readProducts(source)
      .then(r => {
        preview = r.preview
        if (!stale) setState({ loading: false, ...r, items: r.items.map((i, k) => ({ ...i, key: k, on: true })) })
      })
      .catch(() => { if (!stale) setState({ loading: false, preview: null, error: 'Nie udało się odczytać.', items: [] }) })
    return () => { stale = true; if (preview) URL.revokeObjectURL(preview) }
  }, [source])

  const { loading, preview, error, items } = state
  const chosen = items.filter(i => i.on && i.name.trim())
  const update = (key, patch) => setState(s => ({ ...s, items: s.items.map(i => (i.key === key ? { ...i, ...patch } : i)) }))

  async function add() {
    setBusy(true)
    await onAdd(chosen.map(({ name, amount, unit }) => ({ name: name.trim(), amount, unit })))
    setBusy(false)
  }

  return (
    <BottomSheet isOpen onClose={() => !busy && onClose()} title={t.title}>
      <div className={styles.content}>
        {loading && (
          <div className={styles.reading}>
            <span className={styles.spinner} />
            <p>{t.reading}</p>
          </div>
        )}

        {!loading && (error || !items.length) && (
          <div className={styles.empty}>
            <p>{error || t.empty}</p>
            <button className={`btn-glow ${styles.secondary}`} onClick={onClose} type="button">Zamknij</button>
          </div>
        )}

        {!loading && !error && items.length > 0 && (
          <>
            <div className={styles.head}>
              {preview && <img src={preview} alt="" className={styles.thumb} />}
              {source.type === 'voice' && <p className={styles.said}>„{source.text}”</p>}
            </div>
            <p className={styles.hint}>Odznacz albo popraw, co się nie zgadza. Produkty dopiszą się do listy i zsumują z tym, co już na niej jest.</p>

            <div className={styles.list}>
              {items.map(i => (
                <div key={i.key} className={`${styles.row} ${i.on ? '' : styles.off}`}>
                  <button
                    className={`${styles.check} ${i.on ? styles.checkOn : ''}`}
                    onClick={() => update(i.key, { on: !i.on })}
                    role="checkbox"
                    aria-checked={i.on}
                    aria-label={i.name}
                    type="button"
                  >{i.on ? '✓' : ''}</button>
                  <input
                    className={styles.name}
                    value={i.name}
                    onChange={e => update(i.key, { name: e.target.value })}
                    aria-label="Nazwa produktu"
                  />
                  {amountText(i) && <span className={styles.amount}>{amountText(i)}</span>}
                </div>
              ))}
            </div>

            <button className="btn-primary" onClick={add} disabled={busy || !chosen.length} type="button">
              {busy ? 'Dodaję…' : `Dodaj ${productsLabel(chosen.length)}`}
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
