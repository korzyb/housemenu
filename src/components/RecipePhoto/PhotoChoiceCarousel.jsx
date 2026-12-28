import { useState, useRef, useEffect } from 'react'
import styles from './PhotoChoiceCarousel.module.css'

// Wybór zdjęcia przepisu w formularzu: przewijany poziomo rząd kart (scroll-snap, kolejna karta wystaje z boku)
// + kropki ‹ • • › pod spodem. Na końcu zawsze karta „Bez zdjęcia” (value null).
// options: [{ id, src, label, sub?, link? }] — src: http…/blob:/data:; link: strona źródłowa („Otwórz stronę ↗”)
// value: id wybranej opcji albo null; onChange(id | null) — kliknięcie karty.
// Karta, której zdjęcie się nie wczyta, znika (gdy była wybrana — wybór przechodzi na następną albo „Bez zdjęcia”).
export default function PhotoChoiceCarousel({ options = [], value = null, onChange }) {
  const [failed, setFailed] = useState(() => new Set())   // src zdjęć, które się nie wczytały
  const [active, setActive] = useState(0)                 // karta widoczna w rzędzie (do kropek)
  const rowRef = useRef(null)

  const shown = options.filter(o => o.src && !failed.has(o.src))
  const cards = [...shown, { id: null, none: true, label: 'Bez zdjęcia' }]

  // Na start przewiń do wybranej karty (bez ruszania strony w pionie)
  useEffect(() => {
    const row = rowRef.current
    const i = cards.findIndex(c => c.id === value)
    const el = row?.children[i]
    if (row && el && i > 0) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.clientWidth) / 2
    // tylko przy pojawieniu się
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function onScroll() {
    const row = rowRef.current
    const first = row?.children[0]
    if (!first) return
    const step = first.clientWidth + 12   // szerokość karty + odstęp (gap w CSS)
    setActive(Math.min(cards.length - 1, Math.round(row.scrollLeft / step)))
  }

  function scrollTo(i) {
    const row = rowRef.current
    const el = row?.children[Math.max(0, Math.min(cards.length - 1, i))]
    if (el) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.clientWidth) / 2, behavior: 'smooth' })
  }

  function onImgError(opt) {
    setFailed(prev => new Set(prev).add(opt.src))
    if (opt.id === value) {
      const next = shown.find(o => o.id !== opt.id)
      onChange?.(next ? next.id : null)
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.row} ref={rowRef} onScroll={onScroll}>
        {cards.map(c => {
          const on = c.id === value
          return (
            <div key={c.none ? '__none' : c.id} className={`glass ${on ? 'glow' : ''} ${styles.card} ${on ? styles.cardOn : ''}`}>
              <button type="button" className={styles.pick} onClick={() => onChange?.(c.id)} aria-pressed={on}>
                <span className={styles.photo}>
                  {c.none
                    ? <span className={styles.nonePhoto} aria-hidden="true">🍽️</span>
                    : <img src={c.src} alt="" loading="lazy" draggable="false" onError={() => onImgError(c)} />}
                  {on && <span className={styles.check}>✓ Wybrane</span>}
                </span>
                <span className={styles.text}>
                  <span className={styles.label}>{c.label}</span>
                  {c.sub && <span className={styles.sub}>{c.sub}</span>}
                </span>
              </button>
              {c.link && (
                <a className={styles.link} href={c.link} target="_blank" rel="noreferrer">Otwórz stronę ↗</a>
              )}
            </div>
          )
        })}
      </div>

      {cards.length > 1 && (
        <div className={styles.switcher}>
          <button type="button" onClick={() => scrollTo(active - 1)} disabled={active === 0} aria-label="Poprzednie zdjęcie">‹</button>
          {cards.map((c, k) => (
            <span key={k} className={`${styles.dot} ${k === active ? styles.dotOn : ''} ${c.id === value ? styles.dotPicked : ''}`} />
          ))}
          <button type="button" onClick={() => scrollTo(active + 1)} disabled={active === cards.length - 1} aria-label="Następne zdjęcie">›</button>
        </div>
      )}
    </div>
  )
}
