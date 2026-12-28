// Przepis ze zdjęcia (doc/przepis-ze-zdjecia.md): zdjęcia → Edge Function recipe-from-photo (Gemini).
import { invokeAi } from './ai'
import { shrinkImage } from './photo'

export const MAX_PHOTOS = 4

// Odczyt 1–4 zdjęć (nadmiar pomijamy). Zwraca { data, error, previews, images }
// previews — podglądy zmniejszonych zdjęć (URL.revokeObjectURL po użyciu), images — [{ data, mimeType }] wysłane do AI
export async function readRecipePhotos(files) {
  const picked = [...(files ?? [])].slice(0, MAX_PHOTOS)
  if (!picked.length) return { data: null, error: 'Nie wybrano zdjęcia', previews: [], images: [] }
  let shrunk
  try {
    shrunk = await Promise.all(picked.map(shrinkImage))
  } catch {
    return { data: null, error: 'Nie udało się wczytać zdjęcia', previews: [], images: [] }
  }
  const previews = shrunk.map(s => s.preview)
  const images = shrunk.map(({ data, mimeType }) => ({ data, mimeType }))
  const { data, error } = await invokeAi('recipe-from-photo', { images })
  return { data, error, previews, images }
}

// Szukanie przepisów po (poprawionej) nazwie dania → WebRecipe[] { name, url, photo_url, source }
export async function searchDishRecipes(name) {
  const { data, error } = await invokeAi('recipe-from-photo', { query: name })
  if (error) throw new Error(error)
  return data?.recipeCandidates ?? []
}
