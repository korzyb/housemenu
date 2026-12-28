import { useState, useEffect, useRef } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useRecipes, useRecipe } from '../../hooks/useRecipes'
import { invokeAi } from '../../lib/ai'
import { THERMOMIX_TAG, isStoredPhoto, storeRecipePhoto, storeRecipePhotoData } from '../../lib/recipes'
import { supabase } from '../../lib/supabase'
import { historyIndex, useGoBack } from '../../lib/nav'
import { TAG_GROUPS, ALL_TAGS, cleanTags } from '../../lib/tags'
import { MAX_PHOTOS, readRecipePhotos, searchDishRecipes } from '../../lib/recipeFromPhoto'
import { cropImage } from '../../lib/photoCrop'
import { MANUAL, buildPhotoOptions, choiceData, choicePreview, choiceUrl, defaultChoice, findDuplicate } from '../../lib/photoChoice'
import BottomSheet from '../../components/BottomSheet/BottomSheet'
import PhotoPickButtons from '../../components/RecipePhoto/PhotoPickButtons'
import PhotoChoiceCarousel from '../../components/RecipePhoto/PhotoChoiceCarousel'
import DishRecipesSheet from '../../components/RecipePhoto/DishRecipesSheet'
import styles from './AddRecipePage.module.css'

const EMPTY_INGREDIENT = { amount: '', unit: '', name: '' }
const EMPTY_STEP       = { text: '' }

const EMPTY_FORM = {
  name: '',
  description: '',
  photo_url: '',
  prep_time: '',
  servings: 4,
  difficulty: 'easy',
  temperature: 'hot',
  tags: [],
  notes: '',
  source_type: 'manual',
  source_url: null,
  ingredients: [{ ...EMPTY_INGREDIENT }],
  steps: [{ ...EMPTY_STEP }],
}

// Przepis z bazy → stan formularza
function recipeToForm(r) {
  return {
    ...EMPTY_FORM,
    name:        r.name ?? '',
    description: r.description ?? '',
    photo_url:   r.photo_url ?? '',
    prep_time:   r.prep_time ? String(r.prep_time) : '',
    servings:    r.servings ?? 4,
    difficulty:  r.difficulty ?? 'easy',
    temperature: r.temperature ?? 'hot',
    tags:        r.tags ?? [],
    notes:       r.notes ?? '',
    source_type: r.source_type ?? 'manual',
    source_url:  r.source_url ?? null,
    ingredients: r.ingredients?.length
      ? r.ingredients.map(i => ({ amount: i.amount ?? '', unit: i.unit ?? '', name: i.name ?? '' }))
      : [{ ...EMPTY_INGREDIENT }],
    steps: r.steps?.length ? r.steps.map(s => ({ text: s.text ?? '' })) : [{ ...EMPTY_STEP }],
  }
}

// Przepis od AI (import z linku / odczyt ze zdjęcia) → pola formularza; zdjęcie i źródło ustawia wywołujący
function mergeDraft(f, data) {
  return {
    ...f,
    name:        data.name        ?? f.name,
    description: data.description ?? f.description,
    prep_time:   data.prep_time   ? String(data.prep_time) : f.prep_time,
    servings:    data.servings    ?? f.servings,
    difficulty:  data.difficulty  ?? f.difficulty,
    temperature: data.temperature ?? f.temperature,
    tags:        data.tags?.length ? cleanTags(data.tags) : f.tags,
    notes:       data.notes ?? f.notes,
    ingredients: data.ingredients?.length
      ? data.ingredients.map(i => ({ amount: i.amount ?? '', unit: i.unit ?? '', name: i.name ?? '' }))
      : f.ingredients,
    steps: data.steps?.length
      ? data.steps.map(s => ({ text: s.text ?? '' }))
      : f.steps,
  }
}

// Zdjęcia → odczyt przez AI (+ wycięcie fotografii potrawy z ORYGINALNEGO pliku, gdy AI ją wskazało)
async function processPhotos(files) {
  const res = await readRecipePhotos(files)
  const box = res.data?.dishPhoto
  const crop = box ? await cropImage(files[box.image], box.box) : null
  return { ...res, crop }
}

const blobsOf = r => [...(r.previews ?? []), r.crop?.preview].filter(Boolean)

// /recipes/new — nowy przepis; /recipes/:id/edit — edycja istniejącego
export default function AddRecipePage() {
  const { id } = useParams()
  const { recipe, loading } = useRecipe(id)

  if (!id) return <RecipeForm />
  if (loading) return <p className={styles.loadingText}>Wczytywanie…</p>
  if (!recipe) return <p className={styles.loadingText}>Nie znaleziono przepisu</p>
  return <RecipeForm recipe={recipe} />
}

function RecipeForm({ recipe }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { recipes, addRecipe, updateRecipe } = useRecipes()
  const isEdit = !!recipe
  const goBack = useGoBack(isEdit ? `/recipes/${recipe.id}` : '/recipes')
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState(null)

  const [form, setForm] = useState(() => recipe ? recipeToForm(recipe) : EMPTY_FORM)
  const isTm = form.tags.some(t => t.toLowerCase() === THERMOMIX_TAG)
  const [params] = useSearchParams()
  const sharedUrl = isEdit ? null : params.get('url')
  const [importUrl,  setImportUrl]  = useState(sharedUrl ?? '')
  const [importing,  setImporting]  = useState(!!sharedUrl)
  const [importErr,  setImportErr]  = useState(null)
  const [importInfo, setImportInfo] = useState(null)

  // Przepis ze zdjęcia: pliki z listy przepisów (navigate state) albo z przycisków w formularzu
  const [photoFiles]  = useState(() => (isEdit ? null : location.state?.photoFiles?.length ? location.state.photoFiles : null))
  const [reading,     setReading]     = useState(() => Math.min(photoFiles?.length ?? 0, MAX_PHOTOS)) // ile zdjęć odczytuję (0 = nie)
  const [skipped,     setSkipped]     = useState(() => Math.max(0, (photoFiles?.length ?? 0) - MAX_PHOTOS))
  const [photoChoice, setPhotoChoice] = useState(null)  // { options, value } — karuzela zdjęcia przepisu
  const [dish,        setDish]        = useState(null)  // { name, candidates, own } — okno „Co to za danie?”
  const [dupOf,       setDupOf]       = useState(null)  // nazwa istniejącego przepisu — pytanie przed zapisem
  const blobs = useRef([])                              // podglądy blob: do zwolnienia
  const alive = useRef(true)
  const busy = importing || reading > 0

  // Podglądy zdjęć zwalniamy przy wyjściu z formularza (także te, które przyjdą po wyjściu)
  useEffect(() => {
    alive.current = true
    const list = blobs.current
    return () => {
      alive.current = false
      list.forEach(u => URL.revokeObjectURL(u))
      list.length = 0
    }
  }, [])

  function keepBlobs(r) {
    if (alive.current) blobs.current.push(...blobsOf(r))
    else blobsOf(r).forEach(u => URL.revokeObjectURL(u))
  }

  function set(field, value) {
    setForm(f => ({ ...f, [field]: value }))
  }

  // ─── Ingredients ───────────────────────────────────────
  function setIng(i, field, value) {
    const arr = [...form.ingredients]
    arr[i] = { ...arr[i], [field]: value }
    set('ingredients', arr)
  }
  const addIng    = () => set('ingredients', [...form.ingredients, { ...EMPTY_INGREDIENT }])
  const removeIng = i => set('ingredients', form.ingredients.filter((_, j) => j !== i))

  // ─── Steps ─────────────────────────────────────────────
  function setStep(i, value) {
    const arr = [...form.steps]
    arr[i] = { text: value }
    set('steps', arr)
  }
  const addStep    = () => set('steps', [...form.steps, { ...EMPTY_STEP }])
  const removeStep = i => set('steps', form.steps.filter((_, j) => j !== i))

  // ─── Import z URL ──────────────────────────────────────
  async function handleImport() {
    const url = importUrl.trim()
    if (!url || busy) return
    setImporting(true)
    setImportErr(null)
    setImportInfo(null)
    setPhotoChoice(null)
    applyImport(await invokeAi('import-recipe', { url }), url)
  }

  function applyImport({ data, error }, url) {
    setImporting(false)
    if (error) {
      setImportErr(error)
      return
    }
    if (data?.error) {
      setImportErr(data.error)
      return
    }
    setForm(f => ({
      ...mergeDraft(f, data),
      photo_url:   data.photo_url   ?? f.photo_url,
      source_type: 'url',
      source_url:  url,
    }))
    setImportUrl('')
    setImportInfo(
      data.import_source === 'thermomix'
        ? '✓ Przepis Thermomix z Cookidoo: nazwa, zdjęcie, składniki, czas, porcje i trudność. Kroki prowadzi urządzenie — w aplikacji ich nie potrzebujesz.'
        : data.import_source === 'schema' || data.import_source === 'microdata'
        ? (data.steps_mode === 'atomic'
            ? '✓ Pobrano z danych strukturalnych strony (schema.org), kroki rozbite przez AI na pojedyncze czynności.'
            : data.steps?.length
              ? '✓ Pobrano z danych strukturalnych strony (schema.org). AI chwilowo niedostępne — kroki jak na stronie, sprawdź je.'
              : '✓ Pobrano składniki z danych strukturalnych strony (schema.org). AI chwilowo niedostępne — kroki uzupełnij ręcznie.')
        : '✓ Przepis odczytany przez AI z treści strony (strona nie udostępnia danych schema.org). Sprawdź składniki.'
    )
  }

  // Link udostępniony z innej aplikacji (/recipes/new?url=…) — import rusza sam przy otwarciu
  useEffect(() => {
    if (!sharedUrl) return
    let stale = false
    invokeAi('import-recipe', { url: sharedUrl }).then(res => { if (!stale) applyImport(res, sharedUrl) })
    return () => { stale = true }
  }, [sharedUrl])

  // ─── Przepis ze zdjęcia ────────────────────────────────
  function startPhotos(files) {
    setReading(Math.min(files.length, MAX_PHOTOS))
    setSkipped(Math.max(0, files.length - MAX_PHOTOS))
    setImportErr(null)
    setImportInfo(null)
    setPhotoChoice(null)
    setDish(null)
  }

  async function handlePhotos(files) {
    if (busy) return
    startPhotos(files)
    const r = await processPhotos(files)
    keepBlobs(r)
    applyPhotoResult(r)
  }

  // Wynik recipe-from-photo → formularz (przepis) albo okno wyboru przepisu (danie). Nic nie zapisujemy w bazie.
  function applyPhotoResult({ data, error, previews, images, crop }) {
    setReading(0)
    if (error) {
      setImportErr(error)
      return
    }
    if (data?.kind === 'dish') {
      setDish({
        name: data.dishName ?? null,
        candidates: data.recipeCandidates ?? [],
        own: images[0] ? { data: images[0].data, preview: previews[0] } : null,
      })
      return
    }
    if (!data?.recipe || data.kind === 'none') {
      setImportErr('Nie znalazłem przepisu ani dania na zdjęciu.')
      return
    }
    const options = buildPhotoOptions({ crop, web: data.photoCandidates ?? [] })
    const choice = { options, value: defaultChoice(options, 'crop') }
    setPhotoChoice(choice)
    setForm(f => ({ ...mergeDraft(f, data.recipe), photo_url: choiceUrl(choice), source_type: 'photo', source_url: null }))
    setImportInfo(data.recipe.steps?.length
      ? '✓ Przepis odczytany ze zdjęcia przez AI — sprawdź składniki i kroki.'
      : '✓ Składniki odczytane ze zdjęcia przez AI — kroków nie udało się odczytać, uzupełnij je.')
  }

  // Zdjęcia wybrane na liście przepisów — odczyt rusza sam przy otwarciu formularza
  useEffect(() => {
    if (!photoFiles) return
    let stale = false
    processPhotos(photoFiles).then(r => {
      keepBlobs(r)
      if (!stale) applyPhotoResult(r)
    })
    // Pliki z historii już wzięte — powrót / odświeżenie strony nie odczyta ich drugi raz
    navigate(location.pathname, { replace: true, state: null })
    return () => { stale = true }
    // tylko przy otwarciu formularza (ponowne uruchomienie = drugie zapytanie do AI)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoFiles])

  // 2.3 — wybrany przepis z sieci: import z linku do formularza; zdjęcie z przepisu albo zdjęcie użytkownika
  async function pickDishRecipe(c, useOwn) {
    const res = await invokeAi('import-recipe', { url: c.url })
    const error = res.error || res.data?.error
    if (error) return { error }
    applyImport(res, c.url)
    const web = res.data.photo_url || c.photo_url
    const options = buildPhotoOptions({
      own: dish?.own,
      web: web ? [{ url: web, name: c.name, source: c.source, page_url: c.url }] : [],
    })
    const choice = { options, value: defaultChoice(options, useOwn ? 'own' : 'web0') }
    setPhotoChoice(choice)
    set('photo_url', choiceUrl(choice))
    setDish(null)
  }

  function choosePhoto(value) {
    const choice = { ...photoChoice, value }
    setPhotoChoice(choice)
    set('photo_url', choiceUrl(choice))
  }

  // Własny adres zdjęcia wpisany ręcznie → karuzela przestaje decydować (żadna karta nie jest wybrana)
  function typePhotoUrl(value) {
    set('photo_url', value)
    if (photoChoice && photoChoice.value !== MANUAL) setPhotoChoice(c => ({ ...c, value: MANUAL }))
  }
  const dataPreview = choicePreview(photoChoice)

  // ─── Tags (tylko ze wspólnej listy — lib/tags.js) ──────
  const hasTag = t => form.tags.some(x => x.toLowerCase() === t)
  const toggleTag = t => set('tags', hasTag(t) ? form.tags.filter(x => x.toLowerCase() !== t) : [...form.tags, t])
  // Tagi spoza listy (stare przepisy) — do usunięcia
  const otherTags = form.tags.filter(t => !ALL_TAGS.includes(t.toLowerCase()))

  // ─── Save ──────────────────────────────────────────────
  async function handleSave(force = false) {
    if (!form.name.trim() || saving) return
    // Nowy przepis o nazwie, która już jest w bazie — najpierw pytanie
    const dup = !isEdit && !force && findDuplicate(recipes, form.name)
    if (dup) { setDupOf(dup.name); return }
    setDupOf(null)
    setSaving(true)
    setSaveErr(null)
    // Zdjęcie wycięte / własne (base64) trafia do magazynu po zapisie; link z sieci — jak dotąd
    const photoData = choiceData(photoChoice)
    const payload = {
      name:        form.name.trim(),
      description: form.description.trim() || null,
      photo_url:   photoData ? null : form.photo_url.trim() || null,
      prep_time:   form.prep_time ? parseInt(form.prep_time) : null,
      servings:    form.servings || 4,
      difficulty:  form.difficulty,
      temperature: form.temperature,
      tags:        form.tags,
      notes:       form.notes.trim() || null,
      source_type: form.source_type,
      source_url:  form.source_url,
      ingredients: form.ingredients.filter(i => i.name.trim()).map(i => ({
        amount: i.amount, unit: i.unit, name: i.name.trim(),
      })),
      steps: form.steps.filter(s => s.text.trim()).map((s, i) => ({
        order: i + 1, text: s.text.trim(),
      })),
    }
    const { data, error } = isEdit ? await updateRecipe(recipe.id, payload) : await addRecipe(payload)
    if (error) { setSaving(false); setSaveErr('Nie udało się zapisać przepisu. Spróbuj ponownie.'); return }
    const id = data?.id ?? recipe?.id
    // Zdjęcie z cudzej strony → kopia we własnym magazynie (nieudana kopia nie blokuje zapisu)
    if (photoData) await storeRecipePhotoData(supabase, id, photoData)
    else if (payload.photo_url && !isStoredPhoto(payload.photo_url)) await storeRecipePhoto(supabase, id)
    setSaving(false)
    // Edycja: wróć do szczegółów, z których przyszliśmy; nowy przepis: formularz zastępuje szczegóły
    if (isEdit && historyIndex() > 0) navigate(-1)
    else navigate(`/recipes/${id}`, { replace: true })
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backBtn} onClick={goBack}>←</button>
        <h1 className={styles.title}>{isEdit ? 'Edytuj przepis' : 'Nowy przepis'}</h1>
        <button
          className={styles.saveBtn}
          onClick={() => handleSave()}
          disabled={!form.name.trim() || saving}
        >{saving ? '…' : 'Zapisz'}</button>
      </header>

      <div className={styles.form}>

        {saveErr && <p className={styles.importErr}>{saveErr}</p>}

        {/* Import z URL albo ze zdjęcia (tylko przy nowym przepisie) */}
        {!isEdit && <div className={styles.importSection}>
          <div className={styles.importRow}>
            <input
              className={styles.importInput}
              type="url"
              placeholder="Link do przepisu…"
              value={importUrl}
              onChange={e => { setImportUrl(e.target.value); setImportErr(null) }}
              onKeyDown={e => e.key === 'Enter' && handleImport()}
            />
            <button
              className={styles.importBtn}
              onClick={handleImport}
              disabled={!importUrl.trim() || busy}
              type="button"
            >{importing ? '…' : '✨ Importuj'}</button>
            <PhotoPickButtons onPick={handlePhotos} disabled={busy} />
          </div>
          {reading > 0 && (
            <p className={styles.readingInfo}>
              {reading > 1 ? `Odczytuję zdjęcia (${reading})…` : 'Odczytuję zdjęcie…'} To może potrwać do minuty.
            </p>
          )}
          {skipped > 0 && <p className={styles.importErr}>Można odczytać najwyżej {MAX_PHOTOS} zdjęcia naraz — pominięto {skipped}.</p>}
          {importErr && <p className={styles.importErr}>{importErr}</p>}
          {importInfo && <p className={styles.importInfo}>{importInfo}</p>}
        </div>}

        {/* Nazwa */}
        <input
          className={styles.nameInput}
          placeholder="Nazwa przepisu *"
          value={form.name}
          onChange={e => set('name', e.target.value)}
          autoFocus={!isEdit && !photoFiles}
        />

        {/* Zdjęcie przepisu z odczytu zdjęć / przepisu z sieci: wycięte, własne, z sieci albo bez zdjęcia */}
        {photoChoice?.options.length > 0 && (
          <div className={styles.photoChoice}>
            <span className={styles.chipLabel}>Zdjęcie przepisu</span>
            <PhotoChoiceCarousel key={photoChoice.options.map(o => o.src).join('|')} options={photoChoice.options} value={photoChoice.value} onChange={choosePhoto} />
          </div>
        )}

        {/* Zdjęcie (link) */}
        <div className={styles.photoRow}>
          <span className={styles.photoPreview}>
            {dataPreview || form.photo_url.trim()
              ? <img key={dataPreview || form.photo_url.trim()} src={dataPreview || form.photo_url.trim()} alt="" onError={e => { e.currentTarget.style.display = 'none' }} />
              : '📷'}
          </span>
          <input
            className={styles.photoInput}
            type="url"
            placeholder={dataPreview ? 'albo wklej własny link do zdjęcia' : 'Link do zdjęcia (opcjonalnie)'}
            value={form.photo_url}
            onChange={e => typePhotoUrl(e.target.value)}
          />
        </div>

        {/* Opis */}
        <textarea
          className={styles.textarea}
          placeholder="Krótki opis (opcjonalnie)"
          value={form.description}
          onChange={e => set('description', e.target.value)}
          rows={2}
        />

        {/* Czas + porcje */}
        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>⏱ Czas (min)</label>
            <input
              type="number" min="1" className={styles.numInput}
              placeholder="30"
              value={form.prep_time}
              onChange={e => set('prep_time', e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>👤 Porcje</label>
            <input
              type="number" min="1" className={styles.numInput}
              value={form.servings}
              onChange={e => set('servings', parseInt(e.target.value) || 1)}
            />
          </div>
        </div>

        {/* Trudność */}
        <div className={styles.chipGroup}>
          <span className={styles.chipLabel}>Trudność</span>
          <div className={styles.chips}>
            {[['easy','Łatwy'],['medium','Średni'],['hard','Trudny']].map(([v, l]) => (
              <button key={v} type="button"
                className={[styles.chip, form.difficulty === v ? styles.chipActive : ''].join(' ')}
                onClick={() => set('difficulty', v)}
              >{l}</button>
            ))}
          </div>
        </div>

        {/* Temperatura */}
        <div className={styles.chipGroup}>
          <span className={styles.chipLabel}>Podawać</span>
          <div className={styles.chips}>
            {[['hot','🌡 Na ciepło'],['cold','❄ Na zimno']].map(([v, l]) => (
              <button key={v} type="button"
                className={[styles.chip, form.temperature === v ? styles.chipActive : ''].join(' ')}
                onClick={() => set('temperature', v)}
              >{l}</button>
            ))}
          </div>
        </div>

        {/* Thermomix — przepis prowadzi urządzenie; kroki w aplikacji opcjonalne */}
        <div className={styles.chipGroup}>
          <span className={styles.chipLabel}>Gotowanie</span>
          <div className={styles.chips}>
            <button type="button"
              className={[styles.chip, isTm ? styles.chipActive : ''].join(' ')}
              onClick={() => set('tags', isTm
                ? form.tags.filter(t => t.toLowerCase() !== THERMOMIX_TAG)
                : [THERMOMIX_TAG, ...form.tags])}
            >🟢 Przepis Thermomix</button>
          </div>
        </div>

        {/* Tagi */}
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Tagi</h2>
          {TAG_GROUPS.map(g => (
            <div key={g.title} className={styles.chipGroup}>
              <span className={styles.chipLabel}>{g.title}</span>
              <div className={styles.chips}>
                {g.tags.filter(t => t !== THERMOMIX_TAG).map(t => (
                  <button key={t} type="button"
                    className={[styles.chip, hasTag(t) ? styles.chipActive : ''].join(' ')}
                    onClick={() => toggleTag(t)}
                  >{t}</button>
                ))}
              </div>
            </div>
          ))}
          {otherTags.length > 0 && (
            <div className={styles.tagList}>
              {otherTags.map(tag => (
                <span key={tag} className={styles.tagBadge}>
                  {tag}
                  <button onClick={() => set('tags', form.tags.filter(t => t !== tag))} type="button" aria-label={`Usuń tag ${tag}`}>×</button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Składniki */}
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Składniki</h2>
          {form.ingredients.map((ing, i) => (
            <div key={i} className={styles.ingRow}>
              <input className={styles.ingAmount} placeholder="Ile" value={ing.amount}
                onChange={e => setIng(i, 'amount', e.target.value)} />
              <input className={styles.ingUnit} placeholder="j.m." value={ing.unit}
                onChange={e => setIng(i, 'unit', e.target.value)} />
              <input className={styles.ingName} placeholder="Składnik *" value={ing.name}
                onChange={e => setIng(i, 'name', e.target.value)} />
              {form.ingredients.length > 1 && (
                <button className={styles.removeBtn} onClick={() => removeIng(i)} type="button">×</button>
              )}
            </div>
          ))}
          <button className={styles.addRowBtn} onClick={addIng} type="button">+ Dodaj składnik</button>
        </div>

        {/* Kroki */}
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Przygotowanie{isTm && <span className={styles.optionalNote}> — opcjonalne (prowadzi Thermomix)</span>}</h2>
          {form.steps.map((step, i) => (
            <div key={i} className={styles.stepRow}>
              <span className={styles.stepNum}>{i + 1}</span>
              <textarea
                className={styles.stepText}
                placeholder="Opis kroku…"
                value={step.text}
                onChange={e => setStep(i, e.target.value)}
                rows={2}
              />
              {form.steps.length > 1 && (
                <button className={styles.removeBtn} onClick={() => removeStep(i)} type="button">×</button>
              )}
            </div>
          ))}
          <button className={styles.addRowBtn} onClick={addStep} type="button">+ Dodaj krok</button>
        </div>

        {/* Notatki */}
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Notatki własne</h2>
          <textarea
            className={styles.textarea}
            placeholder="Twoje modyfikacje i wskazówki…"
            value={form.notes}
            onChange={e => set('notes', e.target.value)}
            rows={3}
          />
        </div>

        <div className={styles.spacer} />
      </div>

      {dish && (
        <DishRecipesSheet
          dishName={dish.name}
          candidates={dish.candidates}
          ownPhotoSrc={dish.own?.preview ?? null}
          onSearch={searchDishRecipes}
          onPick={pickDishRecipe}
          onClose={() => setDish(null)}
        />
      )}

      <BottomSheet isOpen={!!dupOf} onClose={() => setDupOf(null)} title="Taki przepis już jest">
        <div className={styles.dupBody}>
          <p className={styles.dupText}>Masz już przepis „{dupOf}”. Zapisać drugi?</p>
          <button className="btn-primary" onClick={() => handleSave(true)} disabled={saving} type="button">Zapisz mimo to</button>
          <button className={styles.dupCancel} onClick={() => setDupOf(null)} type="button">Anuluj</button>
        </div>
      </BottomSheet>
    </div>
  )
}
