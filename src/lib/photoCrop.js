// Wycięcie fragmentu zdjęcia (np. fotografii potrawy ze strony książki) → JPEG w base64.
// box = [ymin, xmin, ymax, xmax] w skali 0–1000 względem zdjęcia po obróceniu wg EXIF (tak jak widzi je AI).

const MAX_SIDE = 1600
const MARGIN = 20 // ~2% zapasu z każdej strony (w skali 0–1000)
const MIN_SIDE = 80 // poniżej ~8% boku to nie jest zdjęcie potrawy (jak normalizeDishPhoto na serwerze)

const toBase64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

const clamp = n => Math.min(1000, Math.max(0, n))

// Zwraca { data, mimeType, preview } albo null — preview: adres do podglądu (URL.revokeObjectURL po użyciu)
export async function cropImage(file, box) {
  if (!file || !Array.isArray(box) || box.length !== 4) return null
  const nums = box.map(Number)
  if (nums.some(n => !Number.isFinite(n))) return null
  const [ymin, xmin, ymax, xmax] = nums.map(clamp)
  if (ymax - ymin < MIN_SIDE || xmax - xmin < MIN_SIDE) return null

  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return null // przeglądarka nie umie zdekodować (np. HEIC)
  }
  try {
    const { width: w, height: h } = bitmap
    const sx = Math.round(clamp(xmin - MARGIN) / 1000 * w)
    const sy = Math.round(clamp(ymin - MARGIN) / 1000 * h)
    const sw = Math.round(clamp(xmax + MARGIN) / 1000 * w) - sx
    const sh = Math.round(clamp(ymax + MARGIN) / 1000 * h) - sy
    if (sw < 1 || sh < 1) return null

    const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(sw * scale))
    canvas.height = Math.max(1, Math.round(sh * scale))
    canvas.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.88))
    if (!blob) return null
    return { data: await toBase64(blob), mimeType: 'image/jpeg', preview: URL.createObjectURL(blob) }
  } catch {
    return null
  } finally {
    bitmap.close?.()
  }
}
