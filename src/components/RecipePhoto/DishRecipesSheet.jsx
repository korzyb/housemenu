import { useRef, useState } from 'react'
import BottomSheet from '../BottomSheet/BottomSheet'
import styles from './DishRecipesSheet.module.css'

// 2.3 — zdjęcie samego dania: rozpoznana nazwa (do poprawienia) → karuzela przepisów z sieci → „Dodaj przepis”.
// Okno jest otwarte, dopóki komponent jest wyrenderowany.
// dishName    — nazwa rozpoznana przez AI (może być null)
// candidates  — WebRecipe[] { name, url, photo_url, source }, do 3
// ownPhotoSrc — podgląd zdjęcia użytkownika (blob:/data:) albo null → bez wyboru zdjęcia
// onSearch    — async name => WebRecipe[] (albo { error }) — szukanie po poprawionej nazwie
// onPick      — (candidate, useOwnPhoto) => może być async; odrzucenie albo { error } → komunikat i odblokowanie
// onClose     — zamknięcie okna
export default function DishRecipesSheet({ dishName, candidates, ownPhotoSrc, onSearch, onPick, onClose }) {
  const [list,      setList]      = useState(() => (candidates ?? []).slice(0, 3))
  const [prevProp,  setPrevProp]  = useState(candidates)
  const [idx,       setIdx]       = useState(0)
  const [name,      setName]      = useState(dishName ?? '')
  const [searched,  setSearched]  = useState(dishName ?? '')   // nazwa, dla której pokazujemy wyniki
  const [searching, setSearching] = useState(false)
  const [busy,      setBusy]      = useState(false)            // trwa pobieranie wybranego przepisu
  const [useOwn,    setUseOwn]    = useState(false)
  const [error,     setError]     = useState(null)
  const touchX = useRef(null)

  // Nowe candidates z zewnątrz → pokaż je od początku
  if (candidates !== prevProp) {
    setPrevProp(candidates)
    setList((candidates ?? []).slice(0, 3))
    setIdx(0)
  }

  const n = list.length
  const c = list[Math.min(idx, n - 1)]
  const locked = busy || searching
  const cycle = dir => n > 1 && !locked && setIdx(i => (i + dir + n) % n)

  async function search(e) {
    e.preventDefault()
    const q = name.trim()
    if (!q || locked) return
    setSearching(true)
    setError(null)
    try {
      const res = await onSearch(q)
      if (res && !Array.isArray(res) && res.error) throw new Error(res.error)
      setList((Array.isArray(res) ? res : []).slice(0, 3))
      setIdx(0)
      setSearched(q)
    } catch (err) {
      setError(err?.message || 'Nie udało się wyszukać — spróbuj ponownie')
    } finally {
      setSearching(false)
    }
  }

  async function pick() {
    if (!c || locked) return
    setBusy(true)
    setError(null)
    try {
      const res = await onPick(c, !!ownPhotoSrc && useOwn)
      if (res?.error) setError(res.error)
    } catch (err) {
      setError(err?.message || 'Nie udało się pobrać przepisu')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet isOpen onClose={() => !busy && onClose()} title="🍽 Co to za danie?">
      <div className={styles.body}>
        {searched && <p className={styles.guess}>To chyba: <strong>{searched}</strong></p>}

        <form className={styles.searchRow} onSubmit={search}>
          <input
            className={`glass-input ${styles.input}`}
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Nazwa dania, np. placki ziemniaczane"
            enterKeyHint="search"
            disabled={busy}
          />
          <button className={`btn-glow ${styles.searchBtn}`} type="submit" disabled={locked || !name.trim()}>
            {searching ? '…' : 'Szukaj'}
          </button>
        </form>

        {searching ? (
          <div className={`glass ${styles.card} ${styles.skeleton}`}>
            <span className={styles.muted}>Szukam przepisów…</span>
          </div>
        ) : !c ? (
          <p className={styles.empty}>
            {searched
              ? <>Nie znalazłem przepisów na „{searched}” — spróbuj innej nazwy</>
              : 'Nie rozpoznałem dania — wpisz jego nazwę'}
          </p>
        ) : (
          <>
            <div
              className={`glass glow ${styles.card}`}
              onTouchStart={e => { touchX.current = e.touches[0].clientX }}
              onTouchEnd={e => {
                if (touchX.current === null) return
                const dx = touchX.current - e.changedTouches[0].clientX
                if (Math.abs(dx) > 40) cycle(dx > 0 ? 1 : -1)
                touchX.current = null
              }}
            >
              {/* Zdjęcie celowo nie jest linkiem — przesunięcie palcem nie wyprowadza z aplikacji */}
              <img key={c.url} src={c.photo_url} alt="" className={styles.photo} draggable={false} />
              <div className={styles.info}>
                <span className={styles.name}>{c.name}</span>
                <span className={styles.meta}>
                  <span className={styles.badge}>{c.source}</span>
                  <a href={c.url} target="_blank" rel="noreferrer" className={styles.link}>Otwórz stronę ↗</a>
                </span>
                {n > 1 && (
                  <span className={styles.switcher}>
                    <button onClick={() => cycle(-1)} disabled={locked} type="button" aria-label="Poprzedni przepis">‹</button>
                    {list.map((_, k) => (
                      <span key={k} className={`${styles.dot} ${k === idx ? styles.dotOn : ''}`} />
                    ))}
                    <button onClick={() => cycle(1)} disabled={locked} type="button" aria-label="Następny przepis">›</button>
                  </span>
                )}
              </div>
            </div>

            {ownPhotoSrc && (
              <div className={styles.photoChoice} role="radiogroup" aria-label="Zdjęcie przepisu">
                {[
                  { own: false, src: c.photo_url, label: 'Zdjęcie z przepisu' },
                  { own: true,  src: ownPhotoSrc, label: 'Twoje zdjęcie' },
                ].map(o => (
                  <button
                    key={o.label}
                    className={`${styles.choice} ${useOwn === o.own ? styles.choiceOn : ''}`}
                    onClick={() => setUseOwn(o.own)}
                    disabled={busy}
                    role="radio"
                    aria-checked={useOwn === o.own}
                    type="button"
                  >
                    <img src={o.src} alt="" className={styles.thumb} />
                    <span>{o.label}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {error && <p className={styles.error}>{error}</p>}

        {c && !searching && (
          <button className="btn-primary" onClick={pick} disabled={locked} type="button">
            {busy ? 'Pobieram przepis…' : 'Dodaj przepis'}
          </button>
        )}
      </div>
    </BottomSheet>
  )
}
