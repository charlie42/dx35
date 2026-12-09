import { type SavedRecipe, sanitizeEditState } from '../types/editor';
import { generateId } from '../utils/imageLoader';

export const RECIPES_STORAGE_KEY = 'dx35_saved_recipes_v1';
const LEGACY_RECIPES_STORAGE_KEY = 'emulsion_saved_recipes_v1';

export function loadStoredRecipes(): SavedRecipe[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw =
      localStorage.getItem(RECIPES_STORAGE_KEY) ?? localStorage.getItem(LEGACY_RECIPES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedRecipe[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : null;
      if (!name) continue;
      out.push({
        id: typeof rec.id === 'string' && rec.id ? rec.id : generateId(),
        name,
        createdAt:
          typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
            ? rec.createdAt
            : Date.now(),
        state: sanitizeEditState(rec.state),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveStoredRecipes(recipes: SavedRecipe[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(recipes));
  } catch {
    // Ignore storage quota errors
  }
}
