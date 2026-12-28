// Zdjęcie z aparatu / galerii → mniejszy JPEG w base64 (do odczytu przez AI).
// Zdjęcia z telefonu mają po kilka MB — 1600 px na dłuższym boku w zupełności wystarcza do odczytania tekstu.

const MAX_SIDE = 1600

const toBase64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

// Zwraca { data, mimeType, preview } — preview: adres do podglądu miniatury (URL.revokeObjectURL po użyciu)
export async function shrinkImage(file) {
  const preview = URL.createObjectURL(file)
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close?.()
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85))
    if (blob) return { data: await toBase64(blob), mimeType: 'image/jpeg', preview }
  } catch {
    // przeglądarka nie umie zdekodować (np. HEIC) — wysyłamy oryginał
  }
  return { data: await toBase64(file), mimeType: file.type || 'image/jpeg', preview }
}
