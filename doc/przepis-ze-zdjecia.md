# Przepis ze zdjęcia — kontrakt implementacji

Funkcja: na liście przepisów (obok „+”) i w formularzu „Dodaj przepis” (obok pola z linkiem) są przyciski
🖼 galeria (można wybrać **kilka zdjęć**, max 4 — np. przepis na dwóch stronach) i 📷 aparat (jedno zdjęcie).
Wynik ZAWSZE trafia do **wypełnionego formularza przed zapisem** (AddRecipePage) — użytkownik sprawdza, poprawia, klika „Zapisz”.

## Trzy ścieżki (rozpoznaje je jedno zapytanie do Gemini)

| kind | Co jest na zdjęciu | Co robimy |
|---|---|---|
| `recipe_with_photo` | przepis (tekst) + zdjęcie potrawy, np. strona z książki | **2.1** — składniki i kroki do formularza; AI wskazuje prostokąt ze zdjęciem potrawy → aplikacja go wycina → zdjęcie przepisu (do wyboru: wycięte / inne) |
| `recipe_text` | sam przepis bez zdjęcia potrawy (np. odręczny) | **2.2** — formularz + karuzela 3 zdjęć potrawy z sieci (+ „Bez zdjęcia”) |
| `dish` | samo danie (talerz, garnek) | **2.3** — rozpoznana nazwa (do poprawienia) → karuzela 3 przepisów z sieci (zdjęcie, „Otwórz stronę ↗”, „Dodaj przepis”) → import z linku → formularz; zdjęcie: z sieci albo zdjęcie użytkownika |
| `none` | nic z powyższych | komunikat „Nie znalazłem przepisu ani dania na zdjęciu” |

## Edge Function `recipe-from-photo`

Wejście (jedno z dwóch):
- `{ images: [{ data: base64 (bez "data:"), mimeType: "image/jpeg" }] }` — 1–4 zdjęć (aplikacja zmniejsza je przed wysłaniem: `src/lib/photo.js → shrinkImage`)
- `{ query: "placki ziemniaczane" }` — ponowne szukanie przepisów po poprawionej nazwie dania (2.3)

Wyjście:
```js
{
  kind: 'recipe_with_photo' | 'recipe_text' | 'dish' | 'none',
  recipe: RecipeDraft | null,          // 2.1 i 2.2
  dishPhoto: { image: 0, box: [ymin, xmin, ymax, xmax] } | null,  // 2.1 — box w skali 0–1000 (jak Gemini), image = indeks zdjęcia
  photoCandidates: PhotoCandidate[],   // 2.2 — do 3
  dishName: string | null,             // 2.3
  recipeCandidates: WebRecipe[],       // 2.3 — do 3
}
// RecipeDraft = { name, description, prep_time, servings, difficulty: 'easy'|'medium'|'hard'|null,
//                 temperature: 'hot'|'cold'|null, tags: string[], notes, ingredients: [{amount, unit, name}], steps: [{order, text}] }
//   — te same pola co odpowiedź import-recipe (formularz już je umie przyjąć)
// PhotoCandidate = { url (zdjęcie), name (tytuł przepisu, z którego jest zdjęcie), source, page_url }
// WebRecipe = { name, url (strona przepisu), photo_url, source }   — z _shared/webrecipe.ts
```

Jedno wywołanie Gemini (zdjęcia + prompt) zwraca JSON:
`{ kind, recipe, dish_photo: {image, box}, dish_name, search_query }` — `search_query`: nazwa typu dania do szukania zdjęć (2.2),
np. dla „ciasto babci Zosi” → „ciasto drożdżowe ze śliwkami”.

## Podział plików (każdy właściciel zmienia TYLKO swoje pliki)

| Właściciel | Serwer | Aplikacja |
|---|---|---|
| **A — 2.1** | `supabase/functions/_shared/photoRecipe/recipe.ts`: `RECIPE_PROMPT`, `normalizeRecipe(raw)`, `normalizeDishPhoto(raw, imageCount)` | `src/lib/photoCrop.js`: `cropImage(file, box)` |
| **B — 2.2** | `supabase/functions/_shared/photoRecipe/photos.ts`: `findDishPhotos(query, n = 3)` | `src/components/RecipePhoto/PhotoChoiceCarousel.jsx` (+ `.module.css`) |
| **C — 2.3** | `supabase/functions/_shared/photoRecipe/dish.ts`: `DISH_PROMPT`, `findDishRecipes(name, n = 3)` | `src/components/RecipePhoto/DishRecipesSheet.jsx` (+ `.module.css`) |
| **D — scalenie** | `supabase/functions/recipe-from-photo/index.ts` | `src/lib/recipeFromPhoto.js`, przyciski w `RecipesPage`, obsługa w `AddRecipePage` (zapis zdjęcia, sprawdzenie duplikatu nazwy) |

Wspólne (gotowe, nie zmieniać bez potrzeby): `_shared/recipeRules.ts` (INGREDIENT_RULES, STEP_RULES, TAGS_LINE, finalTags,
normalizeIngredients, normalizeSteps), `_shared/webrecipe.ts` (`findWebCandidates(query, n, minScore)`), `_shared/gemini.ts`
(`callGemini({ images, prompt, json })`), `src/lib/photo.js` (`shrinkImage`), `BottomSheet`, `AiCarousel` (wzór karuzeli).

## Interfejsy komponentów

**PhotoChoiceCarousel** (B) — wybór zdjęcia przepisu w formularzu; używany w 2.1 (wycięte vs inne), 2.2 (z sieci), 2.3 (z sieci vs własne):
```jsx
<PhotoChoiceCarousel options={[{ id, src, label, sub?, link? }]} value={id | null} onChange={id => …} />
// src: adres do wyświetlenia (http… albo blob:/data:); label: np. „Wycięte ze zdjęcia”, „kwestiasmaku.pl”, „Twoje zdjęcie”
// link: opcjonalny adres strony źródłowej („Otwórz stronę ↗”). Zawsze na końcu karta „Bez zdjęcia” (value = null).
```

**DishRecipesSheet** (C) — okno 2.3:
```jsx
<DishRecipesSheet dishName candidates ownPhotoSrc onSearch={async name => candidates} onPick={(candidate, useOwnPhoto) => …} onClose />
```

**cropImage** (A): `cropImage(file, [ymin, xmin, ymax, xmax]) → Promise<{ data, mimeType, preview } | null>` — jak `shrinkImage`;
null, gdy prostokąt za mały / niepoprawny.

## Zapis zdjęcia (D)

Opcja zdjęcia w formularzu: adres z sieci → `photo_url` jak przy imporcie z linku (kopię robi store-photo po zapisie);
zdjęcie z danych (wycięte / własne) → po zapisie przepisu `store-photo` z `{ recipeId, data, contentType }`.
