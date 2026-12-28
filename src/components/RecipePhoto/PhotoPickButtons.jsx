import { useRef } from 'react'
import styles from './PhotoPickButtons.module.css'

// Przepis ze zdjęcia: 🖼 galeria (kilka zdjęć — np. przepis na dwóch stronach) i 📷 aparat.
// Nowy selektor zdjęć Androida nie pokazuje aparatu — dlatego dwa pola: z capture (aparat) i bez (galeria).
// onPick(files: File[]) — wybrane pliki (limit liczby sprawdza odbiorca)
export default function PhotoPickButtons({ onPick, disabled = false, className = '' }) {
  const cameraInput = useRef(null)
  const galleryInput = useRef(null)

  function pick(e) {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (files.length) onPick(files)
  }

  return (
    <>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      <input ref={galleryInput} type="file" accept="image/*" multiple hidden onChange={pick} />
      <button className={`glass ${styles.btn} ${className}`} onClick={() => galleryInput.current?.click()} disabled={disabled} type="button" aria-label="Przepis ze zdjęć z galerii">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="M20.5 16l-5-5-8.5 8.5" /></svg>
      </button>
      <button className={`glass ${styles.btn} ${className}`} onClick={() => cameraInput.current?.click()} disabled={disabled} type="button" aria-label="Zrób zdjęcie przepisu lub dania">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.4A1.5 1.5 0 0 1 9.9 5h4.2a1.5 1.5 0 0 1 1.3.6L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></svg>
      </button>
    </>
  )
}
