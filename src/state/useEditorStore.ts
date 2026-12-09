import { create } from 'zustand';
import {
  createInitialFocusState,
  EDITORIAL_LOOK_IDS,
  type StudioFocusState,
} from '../config/controls';
import { buildAdaptiveLook, buildMatchReferenceState } from '../engine/adaptiveLooks';
import { FILM_STOCK_LIST, FILM_STOCKS, getFilmStockPhysicsDefaults } from '../engine/filmStocks';
import type { DimSolution } from '../engine/restoreDim';
import {
  cloneEditState,
  createDefaultEditState,
  type EditState,
  type FilmStockId,
  type ImageStats,
  type Lut3D,
  type SavedRecipe,
  type SmartLookId,
  sanitizeEditState,
} from '../types/editor';
import { generateId } from '../utils/imageLoader';
import { clamp } from '../utils/math';
import {
  commitHistory,
  commitHistoryUpdater,
  createInitialHistory,
  type HistoryState,
  redoHistory,
  resetHistoryState,
  snapshotHistory,
  undoHistory,
  updateHistoryPresent,
} from './history';
import { loadStoredRecipes, saveStoredRecipes } from './recipesStorage';

let toastTimer: ReturnType<typeof setTimeout> | null = null;

function revokeObjectUrlSafe(url: string | null): void {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export interface EditorStore {
  // Active document
  hasImage: boolean;
  imageName: string;
  imageStats: ImageStats | null;
  dimSolution: DimSolution | null;

  // Edit state + undo/redo stack
  history: HistoryState;

  // Studio UI & navigation focus
  focus: StudioFocusState;
  presetCursor: number;
  showOriginal: boolean;
  eyedropperActive: boolean;
  hintsHeld: boolean;
  hintsPinned: boolean;
  toast: string | null;
  exporting: boolean;
  webglError: string | null;
  contextLost: boolean;

  // Match Reference photo
  refThumbUrl: string | null;
  refName: string | null;
  refStats: ImageStats | null;

  // Custom imported LUTs (keyed by name) + active baked film LUT
  customLuts: Record<string, Lut3D>;
  activeFilmLut: { stockId: FilmStockId; lut: Lut3D } | null;
  lutError: string | null;

  // Saved user recipes
  recipes: SavedRecipe[];

  // Basic UI & history actions
  setFocus: (patch: Partial<StudioFocusState>) => void;
  setPresetCursor: (cursor: number) => void;
  setShowOriginal: (show: boolean) => void;
  setEyedropperActive: (active: boolean) => void;
  toggleEyedropper: () => void;
  setHintsHeld: (held: boolean) => void;
  setHintsPinned: (pinned: boolean) => void;
  toggleHintsPinned: () => void;
  flashToast: (msg: string) => void;
  setExporting: (exporting: boolean) => void;
  setWebglError: (error: string | null) => void;
  setContextLost: (lost: boolean) => void;
  setActiveFilmLut: (entry: { stockId: FilmStockId; lut: Lut3D } | null) => void;
  setLutError: (error: string | null) => void;

  // Edit history operations
  updateEditState: (updater: (prev: EditState) => EditState) => void;
  pushSnapshot: () => void;
  commitState: (next: EditState) => void;
  commitUpdater: (updater: (prev: EditState) => EditState) => void;
  undo: () => void;
  redo: () => void;
  resetEdits: () => void;

  // Domain operations
  mountAnalyzedImage: (name: string, stats: ImageStats, solvedDim: DimSolution) => void;
  applySampleLook: (stats: ImageStats, solvedDim: DimSolution) => void;
  selectSmartLook: (lookId: SmartLookId) => void;
  selectFilmStock: (stockId: FilmStockId) => void;
  applyAutoWb: () => void;
  applyEyedropperWb: (temperature: number, tint: number) => void;
  registerCustomLut: (lut: Lut3D) => void;
  clearCustomLut: () => void;
  focusActiveFilmControls: () => void;
  setReferencePhoto: (thumbUrl: string, name: string, stats: ImageStats) => void;
  reapplyReference: () => void;
  clearReference: () => void;
  saveRecipe: (name: string) => void;
  applyRecipe: (recipe: SavedRecipe) => void;
  deleteRecipe: (id: string) => void;
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  hasImage: false,
  imageName: '',
  imageStats: null,
  dimSolution: null,

  history: createInitialHistory(),

  focus: createInitialFocusState(),
  presetCursor: 0,
  showOriginal: false,
  eyedropperActive: false,
  hintsHeld: false,
  hintsPinned: false,
  toast: null,
  exporting: false,
  webglError: null,
  contextLost: false,

  refThumbUrl: null,
  refName: null,
  refStats: null,

  customLuts: {},
  activeFilmLut: null,
  lutError: null,

  recipes: loadStoredRecipes(),

  setFocus: (patch) => set((s) => ({ focus: { ...s.focus, ...patch } })),
  setPresetCursor: (presetCursor) => set({ presetCursor }),
  setShowOriginal: (showOriginal) => set({ showOriginal }),
  setEyedropperActive: (eyedropperActive) => set({ eyedropperActive }),
  toggleEyedropper: () => set((s) => ({ eyedropperActive: !s.eyedropperActive })),
  setHintsHeld: (hintsHeld) => set({ hintsHeld }),
  setHintsPinned: (hintsPinned) => set({ hintsPinned }),
  toggleHintsPinned: () => set((s) => ({ hintsPinned: !s.hintsPinned })),

  flashToast: (msg) => {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
    }
    set({ toast: msg });
    toastTimer = setTimeout(() => {
      set({ toast: null });
      toastTimer = null;
    }, 2000);
  },

  setExporting: (exporting) => set({ exporting }),
  setWebglError: (webglError) => set({ webglError }),
  setContextLost: (contextLost) => set({ contextLost }),
  setActiveFilmLut: (activeFilmLut) => set({ activeFilmLut }),
  setLutError: (lutError) => set({ lutError }),

  updateEditState: (updater) => set((s) => ({ history: updateHistoryPresent(s.history, updater) })),

  pushSnapshot: () => set((s) => ({ history: snapshotHistory(s.history) })),

  commitState: (next) => set((s) => ({ history: commitHistory(s.history, next) })),

  commitUpdater: (updater) => set((s) => ({ history: commitHistoryUpdater(s.history, updater) })),

  undo: () => set((s) => ({ history: undoHistory(s.history) })),

  redo: () => set((s) => ({ history: redoHistory(s.history) })),

  resetEdits: () => {
    const { dimSolution, flashToast } = get();
    const fresh = createDefaultEditState();
    if (dimSolution) {
      fresh.restoreDim.gains = [...dimSolution.gains] as [number, number, number];
      fresh.restoreDim.rawGains = [...dimSolution.rawGains] as [number, number, number];
    }
    set((s) => ({
      history: commitHistory(s.history, fresh),
      lutError: null,
      presetCursor: 0,
    }));
    flashToast('Reset to original');
  },

  mountAnalyzedImage: (name, stats, solvedDim) => {
    set((s) => ({
      imageStats: stats,
      dimSolution: solvedDim,
      imageName: name,
      hasImage: true,
      eyedropperActive: false,
      history: resetHistoryState(s.history, (prev) => {
        if (
          prev.activeLook !== 'original' &&
          prev.activeLook !== 'custom' &&
          prev.activeLook !== 'reference'
        ) {
          return buildAdaptiveLook(prev.activeLook, stats, solvedDim);
        }
        const fresh = createDefaultEditState();
        fresh.restoreDim.gains = [...solvedDim.gains] as [number, number, number];
        fresh.restoreDim.rawGains = [...solvedDim.rawGains] as [number, number, number];
        return fresh;
      }),
    }));
  },

  applySampleLook: (stats, solvedDim) => {
    const edIdx = EDITORIAL_LOOK_IDS.indexOf('dense_natural');
    set((s) => ({
      history: resetHistoryState(s.history, buildAdaptiveLook('dense_natural', stats, solvedDim)),
      presetCursor: edIdx >= 0 ? FILM_STOCK_LIST.length + edIdx : s.presetCursor,
      focus: edIdx >= 0 ? { ...s.focus, presetControl: 'look' } : s.focus,
    }));
    get().flashToast('Sample loaded · Hold Space to compare');
  },

  selectSmartLook: (lookId) => {
    const { imageStats, dimSolution, customLuts, history, flashToast } = get();
    const next = buildAdaptiveLook(lookId, imageStats, dimSolution);
    const activeCustomLut = history.present.lutName
      ? (customLuts[history.present.lutName] ?? null)
      : null;

    // Keep 'original' and 'restore_dim' pure; preserve custom LUT only on creative editorial looks
    if (lookId !== 'original' && lookId !== 'restore_dim' && activeCustomLut) {
      next.lutName = activeCustomLut.name;
      next.lutStrength = history.present.lutStrength;
    }

    set((s) => ({ history: commitHistory(s.history, next) }));

    if (lookId === 'restore_dim' && dimSolution) {
      flashToast(`Restore Dim · k=${dimSolution.k.toFixed(2)} · ×${dimSolution.b.toFixed(2)}`);
    }
  },

  selectFilmStock: (stockId) => {
    const stock = FILM_STOCKS[stockId];
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => {
        const next = cloneEditState(prev);
        next.activeLook =
          prev.activeLook === 'original' || prev.activeLook === 'restore_dim'
            ? 'custom'
            : prev.activeLook;
        next.filmStock = stockId;
        const prevStock = FILM_STOCKS[prev.filmStock];
        const nextStrength =
          stockId === 'none'
            ? 0
            : stock.isBW
              ? 1.0
              : prev.filmStock === 'none' || prevStock.isBW || prev.filmStrength <= 0.05
                ? 0.85
                : prev.filmStrength;
        next.filmStrength = nextStrength;

        // Populate the stock's calibrated physical optics directly into Adjust sliders
        const phys = getFilmStockPhysicsDefaults(stockId, stockId === 'none' ? 0 : nextStrength);
        next.grain = phys.grain;
        next.grainSize = phys.grainSize;
        next.grainClump = phys.grainClump;
        next.halation = phys.halation;
        next.emulsionSoftness = phys.emulsionSoftness;
        next.colorPurity = phys.colorPurity;
        return next;
      }),
    }));
  },

  applyAutoWb: () => {
    const { imageStats, flashToast } = get();
    if (!imageStats) return;
    const nextTemp = clamp(-imageStats.neutralCastTemp * 0.72, -0.5, 0.5);
    const nextTint = clamp(-imageStats.neutralCastTint * 0.72, -0.35, 0.35);
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => ({
        ...cloneEditState(prev),
        activeLook: prev.activeLook === 'original' ? 'custom' : prev.activeLook,
        temperature: nextTemp,
        tint: nextTint,
      })),
    }));
    flashToast('Auto white balance applied');
  },

  applyEyedropperWb: (temperature, tint) => {
    set((s) => ({
      eyedropperActive: false,
      history: commitHistoryUpdater(s.history, (prev) => ({
        ...cloneEditState(prev),
        activeLook: prev.activeLook === 'original' ? 'custom' : prev.activeLook,
        temperature,
        tint,
      })),
    }));
    get().flashToast(
      `White balance set (${Math.round(temperature * 100)}, ${Math.round(tint * 100)})`
    );
  },

  registerCustomLut: (lut) => {
    set((s) => {
      const activeStockIdx = Math.max(
        0,
        FILM_STOCK_LIST.findIndex((stock) => stock.id === s.history.present.filmStock)
      );
      return {
        customLuts: { ...s.customLuts, [lut.name]: lut },
        lutError: null,
        presetCursor: s.presetCursor < FILM_STOCK_LIST.length ? s.presetCursor : activeStockIdx,
        history: commitHistoryUpdater(s.history, (prev) => ({
          ...cloneEditState(prev),
          activeLook: prev.activeLook === 'original' ? 'custom' : prev.activeLook,
          lutName: lut.name,
          lutStrength: 0.85,
        })),
        focus: {
          ...s.focus,
          mode: 'presets',
          presetControl: 'film',
          filmParam: 'lutStrength',
        },
      };
    });
    get().flashToast(`Loaded ${lut.size}³ LUT · ${lut.name}`);
  },

  clearCustomLut: () => {
    set((s) => ({
      lutError: null,
      history: commitHistoryUpdater(s.history, (prev) => ({
        ...cloneEditState(prev),
        lutName: null,
      })),
    }));
  },

  focusActiveFilmControls: () => {
    set((s) => {
      const present = s.history.present;
      const activeStockIdx = Math.max(
        0,
        FILM_STOCK_LIST.findIndex((stock) => stock.id === present.filmStock)
      );
      return {
        presetCursor: activeStockIdx,
        focus: {
          ...s.focus,
          mode: 'presets',
          presetControl: 'film',
          ...(present.filmStock === 'none' && present.lutName ? { filmParam: 'lutStrength' } : {}),
        },
      };
    });
  },

  setReferencePhoto: (thumbUrl, name, stats) => {
    const { refThumbUrl, imageStats, dimSolution, flashToast } = get();
    revokeObjectUrlSafe(refThumbUrl);

    if (imageStats) {
      const matched = buildMatchReferenceState(imageStats, stats);
      if (dimSolution) {
        matched.restoreDim.gains = [...dimSolution.gains] as [number, number, number];
        matched.restoreDim.rawGains = [...dimSolution.rawGains] as [number, number, number];
      }
      set((s) => ({
        refThumbUrl: thumbUrl,
        refName: name,
        refStats: stats,
        history: commitHistory(s.history, matched),
      }));
      flashToast(`Matched ${name}`);
    } else {
      set({ refThumbUrl: thumbUrl, refName: name, refStats: stats });
      flashToast('Reference loaded · Open a photo to apply');
    }
  },

  reapplyReference: () => {
    const { imageStats, refStats, dimSolution, flashToast } = get();
    if (!imageStats || !refStats) return;
    const matched = buildMatchReferenceState(imageStats, refStats);
    if (dimSolution) {
      matched.restoreDim.gains = [...dimSolution.gains] as [number, number, number];
      matched.restoreDim.rawGains = [...dimSolution.rawGains] as [number, number, number];
    }
    set((s) => ({ history: commitHistory(s.history, matched) }));
    flashToast('Reference look applied');
  },

  clearReference: () => {
    revokeObjectUrlSafe(get().refThumbUrl);
    set({ refThumbUrl: null, refName: null, refStats: null });
  },

  saveRecipe: (name) => {
    const { history, recipes, flashToast } = get();
    const recipe: SavedRecipe = {
      id: generateId(),
      name,
      createdAt: Date.now(),
      state: cloneEditState(history.present),
    };
    const nextRecipes = [recipe, ...recipes];
    saveStoredRecipes(nextRecipes);
    set({ recipes: nextRecipes });
    flashToast(`Saved "${name}"`);
  },

  applyRecipe: (recipe) => {
    const { dimSolution, customLuts, flashToast } = get();
    const sanitized = sanitizeEditState(recipe.state);
    sanitized.activeLook = 'custom';
    // Re-bind photo-specific grey-cast gains while preserving saved Dim/Chroma/Balance sliders
    if (dimSolution) {
      sanitized.restoreDim = {
        ...sanitized.restoreDim,
        gains: [...dimSolution.gains] as [number, number, number],
        rawGains: [...dimSolution.rawGains] as [number, number, number],
      };
    }
    // If recipe references a custom LUT not in this session's registry, clear lutName cleanly
    if (sanitized.lutName && !customLuts[sanitized.lutName]) {
      sanitized.lutName = null;
    }
    set((s) => ({ history: commitHistory(s.history, sanitized) }));
    flashToast(`Applied "${recipe.name}"`);
  },

  deleteRecipe: (id) => {
    const matchIdx = FILM_STOCK_LIST.length + EDITORIAL_LOOK_IDS.length;
    set((s) => {
      const nextRecipes = s.recipes.filter((r) => r.id !== id);
      saveStoredRecipes(nextRecipes);
      return {
        recipes: nextRecipes,
        presetCursor: Math.min(s.presetCursor, matchIdx),
      };
    });
  },
}));
