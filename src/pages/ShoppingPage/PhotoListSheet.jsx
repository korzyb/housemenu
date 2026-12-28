import { useState, useEffect } from 'react'
import BottomSheet from '../../components/BottomSheet/BottomSheet'
import { invokeAi } from '../../lib/ai'
import { shrinkImage } from '../../lib/photo'
import styles from './PhotoListSheet.module.css'

// Odczyt zdjęcia (Edge Function shopping-from-photo) + podgląd: rozpoznane produkty do odznaczenia / poprawienia.
// Renderuj warunkowo ({file && <PhotoListSheet file={file} …/>}) — odczyt rusza przy pojawieniu się okna.
// onAdd(items) — zaznaczone pozycje [{ name, amount, unit }]; dopisanie do listy robi strona Zakupów.
async function readPhoto(file) {
  const img = await shrinkImage(file)
  const { data, error } = await invokeAi('shopping-from-photo', { image: img.data, mimeType: img.mimeType })
  return { preview: img.preview, error, items: (data?.items ?? []).map((i, k) => ({ ...i, key: k, on: true })) }
}

const amountText = i => [i.amount, i.unit].filter(Boolean).join(' ')

export default function PhotoListSheet({ file, onClose, onAdd }) {
  const [state, setState] = useState({ loading: true, preview: null, error: null, items: [] })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stale = false
    let preview = null
    readPhoto(file)
      .then(r => { preview = r.preview; if (!stale) setState({ loading: false, ...r }) })
      .catch(() => { if (!stale) setState({ loading: false, preview: null, error: 'Nie udało się wczytać zdjęcia.', items: [] }) })
    return () => { stale = true; if (preview) URL.revokeObjectURL(preview) }
  }, [file])

  const { loading, preview, error, items } = state
  const chosen = items.filter(i => i.on && i.name.trim())
  const update = (key, patch) => setState(s => ({ ...s, items: s.items.map(i => (i.key === key ? { ...i, ...patch } : i)) }))

  async function add() {
    setBusy(true)
    await onAdd(chosen.map(({ name, amount, unit }) => ({ name: name.trim(), amount, unit })))
    setBusy(false)
  }

  return (
    <BottomSheet isOpen onClose={() => !busy && onClose()} title="📷 Produkty ze zdjęcia">
      <div className={styles.content}>
        {loading && (
          <div className={styles.reading}>
            <span className={styles.spinner} />
            <p>Odczytuję zdjęcie…</p>
          </div>
        )}

        {!loading && (error || !items.length) && (
          <div className={styles.empty}>
            <p>{error || 'Nie znalazłem produktów na zdjęciu. Spróbuj z bliższego kadru albo przy lepszym świetle.'}</p>
            <button className={`btn-glow ${styles.secondary}`} onClick={onClose} type="button">Zamknij</button>
          </div>
        )}

        {!loading && !error && items.length > 0 && (
          <>
            <div className={styles.head}>
              {preview && <img src={preview} alt="" className={styles.thumb} />}
              <p className={styles.hint}>Odznacz albo popraw, co się nie zgadza. Produkty dopiszą się do listy i zsumują z tym, co już na niej jest.</p>
            </div>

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
              {busy ? 'Dodaję…' : `Dodaj ${chosen.length} ${chosen.length === 1 ? 'produkt' : chosen.length % 10 >= 2 && chosen.length % 10 <= 4 && (chosen.length % 100 < 12 || chosen.length % 100 > 14) ? 'produkty' : 'produktów'}`}
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
