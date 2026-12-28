import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useShoppingList } from '../../hooks/useShoppingList'
import { addResultText } from '../../lib/shoppingActions'
import Toast from '../../components/Toast/Toast'
import BottomSheet from '../../components/BottomSheet/BottomSheet'
import ProductsSheet from './ProductsSheet'
import DictationSheet from './DictationSheet'
import { speechSupported } from '../../lib/speech'
import { getWeekStart, toDateString, getWeekRange } from '../../lib/dates'
import { categoryEmoji, categoryOrder } from '../../lib/shopping'
import { getShopListSize } from '../../lib/preferences'
import styles from './ShoppingPage.module.css'

// Zakres generowania: bieżący tydzień od dziś (nie kupujemy na miniony dzień) albo cały następny
function weekRanges() {
  const today = new Date()
  const thisStart = getWeekStart(today)
  const thisEnd = new Date(thisStart); thisEnd.setDate(thisEnd.getDate() + 6)
  const nextStart = new Date(thisStart); nextStart.setDate(nextStart.getDate() + 7)
  const nextEnd = new Date(nextStart); nextEnd.setDate(nextEnd.getDate() + 6)
  return {
    current: { from: toDateString(today), to: toDateString(thisEnd), label: 'Ten tydzień', sub: `od dziś do ${thisEnd.getDate()}.${String(thisEnd.getMonth() + 1).padStart(2, '0')}` },
    next:    { from: toDateString(nextStart), to: toDateString(nextEnd), label: 'Następny tydzień', sub: getWeekRange(nextStart) },
  }
}

// Grupy w kolejności sklepowej (src/lib/shopping.js → CATEGORIES)
function groupByCategory(items) {
  const groups = new Map()
  for (const item of items) {
    const cat = item.category || 'Inne'
    if (!groups.has(cat)) groups.set(cat, [])
    groups.get(cat).push(item)
  }
  return [...groups.entries()].sort(([a], [b]) => categoryOrder(a) - categoryOrder(b))
}

function plural(n, one, few, many) {
  if (n === 1) return one
  const d = n % 10, dd = n % 100
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many
}

export default function ShoppingPage() {
  const { items, loading, addItem, addFromPhoto, toggleItem, removeItem, clearChecked, clearAll, generateFromMealPlan, hasOpenAutoItems } =
    useShoppingList()
  // Produkty ze zdjęcia / z dyktowania → okno odczytu i podglądu (ProductsSheet)
  const cameraInput = useRef(null)
  const galleryInput = useRef(null)
  const [photoMenu, setPhotoMenu] = useState(false) // wybór: aparat / galeria
  const [dictating, setDictating] = useState(false)
  const [source, setSource] = useState(null)         // { type: 'photo', file } | { type: 'voice', text }

  function pickPhoto(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (f) setSource({ type: 'photo', file: f })
  }

  // Okno wyboru zamykamy przed otwarciem aparatu / galerii (click() musi być w obsłudze kliknięcia)
  function openPicker(input) {
    setPhotoMenu(false)
    input.current?.click()
  }
  const [toast, setToast] = useState(null) // { message, warn }
  const clearToast = useCallback(() => setToast(null), [])

  async function handleProductsAdd(raw) {
    const res = await addFromPhoto(raw)
    setSource(null)
    setToast(res.error
      ? { message: 'Nie udało się dodać produktów. Spróbuj ponownie.', warn: true }
      : { message: addResultText(res), warn: false })
  }
  const [confirmClear, setConfirmClear] = useState(false)
  const clearBoxRef = useRef(null)
  // Potwierdzenie „Usuń całą listę” rozwija się w dół — przewiń, żeby przyciski były nad paskiem „Dodaj produkt”
  useEffect(() => {
    if (confirmClear) clearBoxRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [confirmClear])
  const [askMode,    setAskMode]    = useState(false) // pytanie: zastąpić czy dopisać
  const [shopMode,   setShopMode]   = useState(false)
  const [inputVal,   setInputVal]   = useState('')
  const [generating, setGenerating] = useState(false)
  const [collapsed,  setCollapsed]  = useState(() => new Set())
  const [range,      setRange]      = useState('current')
  const [genResult,  setGenResult]  = useState(null) // { text, warn? }
  const ranges = weekRanges()

  const unchecked = items.filter(i => !i.is_checked)
  const checked   = items.filter(i =>  i.is_checked)

  function toggleCategory(cat) {
    setCollapsed(prev => {
      const next = new Set(prev)
      next.has(cat) ? next.delete(cat) : next.add(cat)
      return next
    })
  }

  async function handleAdd() {
    const name = inputVal.trim()
    if (!name) return
    setInputVal('')
    await addItem({ name })
  }

  function handleGenerateClick() {
    setGenResult(null)
    // Na liście są niekupione produkty z planu → zapytaj, czy zastąpić czy dopisać
    if (hasOpenAutoItems) setAskMode(true)
    else handleGenerate('replace')
  }

  async function handleGenerate(mode) {
    setAskMode(false)
    setGenerating(true)
    setGenResult(null)
    const { from, to } = ranges[range]
    const { error, stats } = await generateFromMealPlan({ from, to, mode })
    setGenerating(false)

    if (error) { setGenResult({ text: 'Nie udało się wygenerować listy. Spróbuj ponownie.', warn: true }); return }
    if (!stats.meals) { setGenResult({ text: 'W tym okresie nic nie jest zaplanowane.', warn: true }); return }

    const parts = []
    if (stats.items) {
      parts.push(`Dodano ${stats.items} ${plural(stats.items, 'produkt', 'produkty', 'produktów')} z ${stats.recipes} ${plural(stats.recipes, 'przepisu', 'przepisów', 'przepisów')}${stats.updated ? ` (${stats.updated} zsumowano z listą)` : ''}.`)
    } else {
      parts.push('Zaplanowane posiłki nie mają przepisów ze składnikami.')
    }
    if (stats.withoutRecipe.length) {
      const names = [...new Set(stats.withoutRecipe)]
      parts.push(`Bez przepisu (dodaj ręcznie, co trzeba): ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}.`)
    }
    if (stats.items && !stats.aiUsed) parts.push('AI chwilowo niedostępne — kategorie dobrane automatycznie, nazwy bez ujednolicenia.')
    setGenResult({ text: parts.join(' '), warn: !stats.items })
  }

  // ─── Tryb sklepowy ─────────────────────────────────────
  if (shopMode) {
    const allDone = items.length > 0 && unchecked.length === 0
    // Portal do <body>: pełny ekran ponad dolną nawigacją; wielkość listy z Ustawień
    const sizeClass = { xs: styles.sizeXs, s: styles.sizeS }[getShopListSize()] ?? ''
    return createPortal(
      <div className={`${styles.shopOverlay} ${sizeClass}`}>
        <div className={styles.shopTop}>
          <button className={`glass ${styles.shopExitBtn}`} onClick={() => setShopMode(false)} type="button">
            ‹ Lista
          </button>
          <span className={styles.shopTitle}>W sklepie</span>
          <span className={styles.shopCounter}>{checked.length}/{items.length}</span>
        </div>

        <div className={styles.shopList}>
          {/* Kolejność alejek: kategorie jak w sklepie, z małymi nagłówkami */}
          {groupByCategory(unchecked).map(([cat, catItems]) => {
            const isCollapsed = collapsed.has(cat)
            return (
              <div key={cat}>
                <button
                  className={styles.shopCategory}
                  onClick={() => toggleCategory(cat)}
                  type="button"
                  aria-expanded={!isCollapsed}
                >
                  <span className={styles.shopCategoryName}>{categoryEmoji(cat)} {cat}</span>
                  <span className={styles.shopCategoryCount}>{catItems.length}</span>
                  <span className={[styles.chevron, isCollapsed ? styles.chevronCollapsed : ''].join(' ')}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
                  </span>
                </button>
                {!isCollapsed && catItems.map(item => (
                  <div key={item.id} className={styles.shopItem} onClick={() => toggleItem(item.id)}>
                    <span className={styles.shopItemName}>{item.name}</span>
                    {item.amount && <span className={styles.shopItemAmount}>{item.amount}</span>}
                  </div>
                ))}
              </div>
            )
          })}

          {checked.length > 0 && (
            <div className={styles.shopDoneGroup}>
              {checked.map(item => (
                <div
                  key={item.id}
                  className={[styles.shopItem, styles.shopItemDone].join(' ')}
                  onClick={() => toggleItem(item.id)}
                >
                  <span className={styles.shopItemName}>{item.name}</span>
                  {item.amount && <span className={styles.shopItemAmount}>{item.amount}</span>}
                </div>
              ))}
            </div>
          )}

          {allDone && (
            <div className={styles.shopComplete}>
              <p className={styles.shopCompleteText}>✅ Wszystko kupione!</p>
              <button className="btn-primary" onClick={() => setShopMode(false)} type="button">
                Wróć do listy
              </button>
            </div>
          )}
        </div>
      </div>,
      document.body
    )
  }

  // ─── Tryb edycji ───────────────────────────────────────
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className="page-title">Zakupy</h1>
        {items.length > 0 && (
          <button className={`btn-glow ${styles.shopModeBtn}`} onClick={() => setShopMode(true)} type="button">
            Tryb sklepowy
          </button>
        )}
      </header>

      <div className={styles.generateBox}>
        <div className={styles.rangeRow} role="radiogroup" aria-label="Zakres planu">
          {Object.entries(ranges).map(([key, r]) => (
            <button
              key={key}
              className={`${styles.rangeChip} ${range === key ? styles.rangeOn : ''}`}
              onClick={() => setRange(key)}
              type="button"
              role="radio"
              aria-checked={range === key}
            >
              <span>{r.label}</span>
              <span className={styles.rangeSub}>{r.sub}</span>
            </button>
          ))}
        </div>
        {askMode ? (
          <div className={`glass ${styles.askBox}`}>
            <p>Na liście są już niekupione produkty z planu. Co zrobić?</p>
            <div className={styles.askActions}>
              <button className={`btn-glow ${styles.askBtn}`} onClick={() => handleGenerate('replace')} type="button">
                Zastąp listę
              </button>
              <button className={`btn-primary ${styles.askBtn}`} onClick={() => handleGenerate('append')} type="button">
                Dopisz i zsumuj
              </button>
            </div>
            <button className={styles.askCancel} onClick={() => setAskMode(false)} type="button">Anuluj</button>
          </div>
        ) : (
          <button
            className={`glass ${styles.generateBtn}`}
            onClick={handleGenerateClick}
            disabled={generating}
            type="button"
          >
            {generating ? 'Zbieram składniki…' : '✨ Generuj z planu'}
          </button>
        )}
        {genResult && (
          <p className={`${styles.genResult} ${genResult.warn ? styles.genWarn : ''}`}>{genResult.text}</p>
        )}
      </div>

      <div className={styles.list}>
        {loading && [0, 1, 2, 3].map(i => <div key={i} className={`glass ${styles.skeleton}`} />)}

        {!loading && items.length === 0 && (
          <p className={styles.empty}>
            Lista jest pusta. Dodaj produkt ręcznie lub wygeneruj z planu tygodnia.
          </p>
        )}

        {!loading && groupByCategory(unchecked).map(([cat, catItems]) => {
          const isCollapsed = collapsed.has(cat)
          return (
            <section key={cat} className={styles.group}>
              <button
                className={`glass glow ${styles.categoryHeader}`}
                onClick={() => toggleCategory(cat)}
                type="button"
                aria-expanded={!isCollapsed}
              >
                <span className={styles.categoryEmoji}>{categoryEmoji(cat)}</span>
                <span className={styles.categoryName}>{cat}</span>
                <span className={styles.categoryCount}>{catItems.length}</span>
                <span className={[styles.chevron, isCollapsed ? styles.chevronCollapsed : ''].join(' ')}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
                </span>
              </button>

              {!isCollapsed && catItems.map(item => (
                <div key={item.id} className={`glass glow ${styles.item}`} onClick={() => toggleItem(item.id)}>
                  <span className={styles.checkbox} />
                  <span className={styles.itemText}>
                    <span className={styles.itemName}>{item.name}</span>
                    {item.amount && <span className={styles.itemAmount}>{item.amount}</span>}
                  </span>
                  <button
                    className={styles.removeBtn}
                    onClick={e => { e.stopPropagation(); removeItem(item.id) }}
                    type="button"
                    aria-label={`Usuń ${item.name}`}
                  >×</button>
                </div>
              ))}
            </section>
          )
        })}

        {!loading && checked.length > 0 && (
          <section className={styles.group}>
            <div className={styles.separator}>
              <span>Kupione ({checked.length})</span>
              <button className={styles.clearBtn} onClick={clearChecked} type="button">
                Wyczyść
              </button>
            </div>
            {checked.map(item => (
              <div
                key={item.id}
                className={`glass ${styles.item} ${styles.itemChecked}`}
                onClick={() => toggleItem(item.id)}
              >
                <span className={`${styles.checkbox} ${styles.checkboxChecked}`}>✓</span>
                <span className={styles.itemText}>
                  <span className={styles.itemName}>{item.name}</span>
                  {item.amount && <span className={styles.itemAmount}>{item.amount}</span>}
                </span>
                <button
                  className={styles.removeBtn}
                  onClick={e => { e.stopPropagation(); removeItem(item.id) }}
                  type="button"
                  aria-label={`Usuń ${item.name}`}
                >×</button>
              </div>
            ))}
          </section>
        )}

        {/* Usunięcie całej listy — na dnie, z potwierdzeniem w miejscu */}
        {!loading && items.length > 0 && (
          confirmClear ? (
            <div className={`glass ${styles.clearAllBox}`} ref={clearBoxRef}>
              <p>Usunąć całą listę ({items.length} {plural(items.length, 'produkt', 'produkty', 'produktów')})? Tego nie da się cofnąć.</p>
              <div className={styles.askActions}>
                <button className={`btn-glow ${styles.askBtn}`} onClick={() => setConfirmClear(false)} type="button">
                  Anuluj
                </button>
                <button
                  className={`${styles.askBtn} ${styles.dangerBtn}`}
                  onClick={async () => { setConfirmClear(false); setGenResult(null); await clearAll() }}
                  type="button"
                >
                  Usuń wszystko
                </button>
              </div>
            </div>
          ) : (
            <button className={styles.clearAllBtn} onClick={() => setConfirmClear(true)} type="button">
              🗑 Usuń całą listę
            </button>
          )
        )}
      </div>

      {/* Pasek dodawania — szklana pigułka nad nawigacją */}
      <div className={styles.addBar}>
        <div className={`glass glow ${styles.addPill}`}>
          <input
            type="text"
            placeholder="Dodaj produkt…"
            className={styles.addInput}
            value={inputVal}
            onChange={e => setInputVal(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleAdd()}
          />
          {/* Nowy selektor zdjęć Androida nie pokazuje aparatu — dlatego dwa pola: z capture (aparat) i bez (galeria) */}
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={pickPhoto} />
          <input ref={galleryInput} type="file" accept="image/*" hidden onChange={pickPhoto} />
          {speechSupported() && (
            <button className={styles.cameraBtn} onClick={() => setDictating(true)} type="button" aria-label="Podyktuj produkty">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0" /><line x1="12" y1="17.5" x2="12" y2="21" /></svg>
            </button>
          )}
          <button className={styles.cameraBtn} onClick={() => setPhotoMenu(true)} type="button" aria-label="Dodaj produkty ze zdjęcia">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.4A1.5 1.5 0 0 1 9.9 5h4.2a1.5 1.5 0 0 1 1.3.6L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></svg>
          </button>
          <button className={styles.addBtn} onClick={handleAdd} type="button" aria-label="Dodaj produkt">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>
        </div>
      </div>

      <BottomSheet isOpen={photoMenu} onClose={() => setPhotoMenu(false)} title="📷 Produkty ze zdjęcia">
        <div className={styles.photoMenu}>
          <p className={styles.photoMenuHint}>Kartka z listą, zrzut ekranu wiadomości albo składniki z przepisu.</p>
          <button className="btn-primary" onClick={() => openPicker(cameraInput)} type="button">📸 Zrób zdjęcie</button>
          <button className={`btn-glow ${styles.photoMenuSecondary}`} onClick={() => openPicker(galleryInput)} type="button">🖼 Wybierz z galerii</button>
        </div>
      </BottomSheet>
      {dictating && (
        <DictationSheet
          onClose={() => setDictating(false)}
          onDone={text => { setDictating(false); setSource({ type: 'voice', text }) }}
        />
      )}
      {source && <ProductsSheet source={source} onClose={() => setSource(null)} onAdd={handleProductsAdd} />}
      <Toast message={toast?.message} warn={toast?.warn} onClose={clearToast} />
    </div>
  )
}
