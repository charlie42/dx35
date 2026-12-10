import { create } from 'zustand';
import {
  ADJUST_TOOL_GROUPS,
  ADJUST_TOOLS,
  type AdjustToolGroup,
  type AdjustToolId,
  createInitialFocusState,
  EDITORIAL_LOOK_IDS,
  isAdjustGroupModified,
  resetAdjustGroupState,
  resetAdjustToolState,
  type StudioFocusState,
} from '../config/controls';
import { buildAdaptiveLook, buildMatchReferenceState } from '../engine/adaptiveLooks';
import { FILM_STOCK_LIST, FILM_STOCKS, getFilmStockPhysicsDefaults } from '../engine/filmStocks';
import type { AiModelStatus } from '../engine/geometry/geocalibRuntime';
import { solveGuidedUpright } from '../engine/geometry/guidedSolver';
import { refitCropForGeometry } from '../engine/geometry/transform';
import type { DimSolution } from '../engine/restoreDim';
import {
  type AutoPerspectiveMode,
  type CropAspectId,
  cloneEditState,
  cloneGeometryState,
  createDefaultCropRect,
  createDefaultEditState,
  createDefaultGeometryState,
  type EditState,
  type FilmStockId,
  type GeometryState,
  type GuidedLine,
  type ImageStats,
  type Lut3D,
  type PerspectiveEngineId,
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
let scrubHudTimer: ReturnType<typeof setTimeout> | null = null;

function wrapAnglePi(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

function rotateLightShapeQuarterTurn(
  ls: EditState['lightShape'],
  delta: -1 | 1
): EditState['lightShape'] {
  if (!ls.enabled) return ls;
  return {
    ...ls,
    x: delta > 0 ? 1 - ls.y : ls.y,
    y: delta > 0 ? ls.x : 1 - ls.x,
    angle: wrapAnglePi(ls.angle + (delta > 0 ? Math.PI / 2 : -Math.PI / 2)),
  };
}

function flipLightShape(ls: EditState['lightShape'], axis: 'h' | 'v'): EditState['lightShape'] {
  if (!ls.enabled) return ls;
  if (axis === 'h') {
    return {
      ...ls,
      x: 1 - ls.x,
      angle: wrapAnglePi(Math.atan2(Math.sin(ls.angle), -Math.cos(ls.angle))),
    };
  }
  return {
    ...ls,
    y: 1 - ls.y,
    angle: wrapAnglePi(-ls.angle),
  };
}

function revokeObjectUrlSafe(url: string | null): void {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export interface ScrubHudData {
  label: string;
  value: string;
  pct?: number;
  defaultPct?: number;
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
  splitCompare: boolean;
  splitPosition: number;
  eyedropperActive: boolean;
  guidedMode: boolean;
  perspectiveEngine: PerspectiveEngineId;
  aiModelStatus: AiModelStatus;
  autoPerspectiveMode: AutoPerspectiveMode | null;
  hintsHeld: boolean;
  hintsPinned: boolean;
  toast: string | null;
  scrubHud: ScrubHudData | null;
  exporting: boolean;
  webglError: string | null;
  contextLost: boolean;

  // Live preset thumbnails generated from the current photo
  presetThumbnails: Record<string, string>;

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
  stepPresetCursor: (dir: -1 | 1) => void;
  setShowOriginal: (show: boolean) => void;
  setSplitCompare: (active: boolean) => void;
  toggleSplitCompare: () => void;
  setSplitPosition: (pos: number) => void;
  setEyedropperActive: (active: boolean) => void;
  toggleEyedropper: () => void;
  setGuidedMode: (active: boolean) => void;
  toggleGuidedMode: () => void;
  setPerspectiveEngine: (engine: PerspectiveEngineId) => void;
  setAiModelStatus: (status: AiModelStatus) => void;
  setAutoPerspectiveMode: (mode: AutoPerspectiveMode | null) => void;
  setHintsHeld: (held: boolean) => void;
  setHintsPinned: (pinned: boolean) => void;
  toggleHintsPinned: () => void;
  flashToast: (msg: string) => void;
  flashScrubHud: (label: string, value: string, pct?: number, defaultPct?: number) => void;
  setPresetThumbnails: (patch: Record<string, string>) => void;
  clearPresetThumbnails: () => void;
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
  resetAdjustTool: (toolId: AdjustToolId) => void;
  resetAdjustGroup: (groupId: AdjustToolGroup['id']) => void;

  // Geometry & Crop operations
  updateGeometry: (
    updater: (prev: GeometryState) => GeometryState,
    opts?: { isManualCrop?: boolean; commit?: boolean }
  ) => void;
  applyCropAspect: (aspectId: CropAspectId, inverted?: boolean) => void;
  rotateQuarterTurn: (delta: -1 | 1) => void;
  toggleFlip: (axis: 'h' | 'v') => void;
  toggleConstrainCrop: () => void;
  setGuidedLines: (lines: GuidedLine[], commit?: boolean) => void;
  clearGuidedLines: () => void;
  resetCrop: () => void;
  resetPerspective: () => void;
  resetGeometry: () => void;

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
  splitCompare: false,
  splitPosition: 0.5,
  eyedropperActive: false,
  guidedMode: false,
  perspectiveEngine: 'hybrid',
  aiModelStatus: { state: 'idle', cached: false },
  autoPerspectiveMode: null,
  hintsHeld: false,
  hintsPinned: false,
  toast: null,
  scrubHud: null,
  exporting: false,
  webglError: null,
  contextLost: false,
  presetThumbnails: {},

  refThumbUrl: null,
  refName: null,
  refStats: null,

  customLuts: {},
  activeFilmLut: null,
  lutError: null,

  recipes: loadStoredRecipes(),

  setFocus: (patch) =>
    set((s) => ({
      focus: { ...s.focus, ...patch },
      guidedMode: patch.mode && patch.mode !== 'crop' ? false : s.guidedMode,
      eyedropperActive: patch.mode === 'crop' ? false : s.eyedropperActive,
    })),
  setPresetCursor: (presetCursor) => set({ presetCursor }),
  stepPresetCursor: (dir) => {
    const { presetCursor, recipes, refStats } = get();
    const filmCount = FILM_STOCK_LIST.length;
    const matchIdx = filmCount + EDITORIAL_LOOK_IDS.length;
    const total = matchIdx + 1 + recipes.length;
    const nextIdx = Math.max(0, Math.min(total - 1, presetCursor + dir));
    if (nextIdx === presetCursor) return;

    set({ presetCursor: nextIdx });

    if (nextIdx < filmCount) {
      get().setFocus({ presetControl: 'film' });
      get().selectFilmStock(FILM_STOCK_LIST[nextIdx].id);
    } else if (nextIdx < matchIdx) {
      get().setFocus({ presetControl: 'look' });
      const lookId = EDITORIAL_LOOK_IDS[nextIdx - filmCount];
      if (lookId) get().selectSmartLook(lookId);
    } else if (nextIdx === matchIdx) {
      get().setFocus({ presetControl: 'look' });
      if (refStats) get().reapplyReference();
    } else {
      get().setFocus({ presetControl: 'look' });
      const recipe = recipes[nextIdx - matchIdx - 1];
      if (recipe) get().applyRecipe(recipe);
    }
  },
  setShowOriginal: (showOriginal) => set({ showOriginal }),
  setSplitCompare: (splitCompare) => set({ splitCompare }),
  toggleSplitCompare: () => set((s) => ({ splitCompare: !s.splitCompare })),
  setSplitPosition: (pos) => set({ splitPosition: clamp(pos, 0.02, 0.98) }),
  setEyedropperActive: (eyedropperActive) => set({ eyedropperActive }),
  toggleEyedropper: () => set((s) => ({ eyedropperActive: !s.eyedropperActive })),
  setGuidedMode: (guidedMode) => set({ guidedMode }),
  toggleGuidedMode: () => set((s) => ({ guidedMode: !s.guidedMode })),
  setPerspectiveEngine: (perspectiveEngine) => set({ perspectiveEngine }),
  setAiModelStatus: (aiModelStatus) => set({ aiModelStatus }),
  setAutoPerspectiveMode: (autoPerspectiveMode) => set({ autoPerspectiveMode }),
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

  flashScrubHud: (label, value, pct, defaultPct) => {
    if (scrubHudTimer !== null) {
      clearTimeout(scrubHudTimer);
    }
    set({ scrubHud: { label, value, pct, defaultPct } });
    scrubHudTimer = setTimeout(() => {
      set({ scrubHud: null });
      scrubHudTimer = null;
    }, 680);
  },

  setPresetThumbnails: (patch) =>
    set((s) => ({ presetThumbnails: { ...s.presetThumbnails, ...patch } })),

  clearPresetThumbnails: () => set({ presetThumbnails: {} }),

  setExporting: (exporting) => set({ exporting }),
  setWebglError: (webglError) => set({ webglError }),
  setContextLost: (contextLost) => set({ contextLost }),
  setActiveFilmLut: (activeFilmLut) => set({ activeFilmLut }),
  setLutError: (lutError) => set({ lutError }),

  updateEditState: (updater) =>
    set((s) => {
      const stats = s.imageStats;
      return {
        history: updateHistoryPresent(s.history, (prev) => {
          const next = updater(prev);
          // When perspective angles change via scrubber/keys with Constrain Crop ON, keep crop valid smoothly
          if (stats && next.geometry !== prev.geometry && next.geometry.constrainCrop) {
            const pGeo = prev.geometry;
            const nGeo = next.geometry;
            const perspChanged =
              pGeo.rotate !== nGeo.rotate ||
              pGeo.vertical !== nGeo.vertical ||
              pGeo.horizontal !== nGeo.horizontal ||
              pGeo.lensDistortion !== nGeo.lensDistortion ||
              pGeo.aspect !== nGeo.aspect ||
              pGeo.focalNorm !== nGeo.focalNorm;
            if (perspChanged) {
              return {
                ...next,
                geometry: {
                  ...nGeo,
                  crop: refitCropForGeometry(nGeo, stats.width, stats.height),
                },
              };
            }
          }
          return next;
        }),
      };
    }),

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
      guidedMode: false,
    }));
    flashToast('Reset to original · ⌘Z to undo');
  },

  updateGeometry: (updater, opts) => {
    const isManualCrop = opts?.isManualCrop ?? false;
    const commit = opts?.commit ?? false;
    set((s) => {
      const stats = s.imageStats;
      const applyGeo = (prev: EditState): EditState => {
        let nextGeo = updater(cloneGeometryState(prev.geometry));
        if (isManualCrop) {
          nextGeo.hasCustomCrop = true;
        }
        if (stats && nextGeo.constrainCrop) {
          nextGeo = {
            ...nextGeo,
            crop: refitCropForGeometry(nextGeo, stats.width, stats.height),
          };
        }
        return { ...prev, geometry: nextGeo };
      };
      return {
        history: commit
          ? commitHistoryUpdater(s.history, applyGeo)
          : updateHistoryPresent(s.history, applyGeo),
      };
    });
  },

  applyCropAspect: (aspectId, inverted) => {
    const { imageStats } = get();
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => {
        const g = cloneGeometryState(prev.geometry);
        const nextInv =
          inverted !== undefined
            ? inverted
            : aspectId === g.cropAspect
              ? g.cropAspectInverted
              : false;
        g.cropAspect = aspectId;
        g.cropAspectInverted = nextInv;
        if (aspectId !== 'free') {
          g.hasCustomCrop = false;
        }

        if (imageStats) {
          g.crop =
            aspectId === 'free'
              ? refitCropForGeometry(g, imageStats.width, imageStats.height, false)
              : refitCropForGeometry(g, imageStats.width, imageStats.height, true);
        }
        return { ...prev, geometry: g };
      }),
    }));
  },

  rotateQuarterTurn: (delta) => {
    const { imageStats } = get();
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => {
        const g = cloneGeometryState(prev.geometry);
        // Since flips apply after rotate90 (F * R), a screen-space rotation reverses under an odd flip
        const effectiveDelta = g.flipH !== g.flipV ? -delta : delta;
        g.rotate90 = ((((g.rotate90 + effectiveDelta) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
        // Map axis-coupled perspective parameters onto the rotated frame axes
        const prevV = g.vertical;
        const prevH = g.horizontal;
        g.vertical = delta > 0 ? -prevH : prevH;
        g.horizontal = delta > 0 ? prevV : -prevV;
        g.aspect = -g.aspect;
        g.guidedLines = [];
        g.hasCustomCrop = false;
        g.crop =
          imageStats && g.constrainCrop
            ? refitCropForGeometry(g, imageStats.width, imageStats.height, true)
            : createDefaultCropRect();
        return {
          ...prev,
          geometry: g,
          lightShape: rotateLightShapeQuarterTurn(prev.lightShape, delta),
        };
      }),
    }));
  },

  toggleFlip: (axis) => {
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => {
        const g = cloneGeometryState(prev.geometry);
        if (axis === 'h') {
          g.flipH = !g.flipH;
          g.horizontal = -g.horizontal;
          g.rotate = -g.rotate;
          g.crop.x = 1 - g.crop.x - g.crop.w;
          g.guidedLines = g.guidedLines.map((l) => ({
            ...l,
            x1: 1 - l.x1,
            x2: 1 - l.x2,
          }));
        } else {
          g.flipV = !g.flipV;
          g.vertical = -g.vertical;
          g.rotate = -g.rotate;
          g.crop.y = 1 - g.crop.y - g.crop.h;
          g.guidedLines = g.guidedLines.map((l) => ({
            ...l,
            y1: 1 - l.y1,
            y2: 1 - l.y2,
          }));
        }
        return {
          ...prev,
          geometry: g,
          lightShape: flipLightShape(prev.lightShape, axis),
        };
      }),
    }));
  },

  toggleConstrainCrop: () => {
    const { imageStats } = get();
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => {
        const g = cloneGeometryState(prev.geometry);
        g.constrainCrop = !g.constrainCrop;
        if (g.constrainCrop && imageStats) {
          g.crop = refitCropForGeometry(g, imageStats.width, imageStats.height);
        }
        return { ...prev, geometry: g };
      }),
    }));
  },

  setGuidedLines: (lines, commit = true) => {
    const { imageStats } = get();
    set((s) => {
      const updater = (prev: EditState): EditState => {
        const g = cloneGeometryState(prev.geometry);
        g.guidedLines = lines.slice(0, 4).map((l) => ({ ...l }));
        g.hasCustomCrop = false;
        if (imageStats && g.guidedLines.length > 0) {
          const solved = solveGuidedUpright(g.guidedLines, g, imageStats.width, imageStats.height);
          g.rotate = solved.rotate;
          g.vertical = solved.vertical;
          g.horizontal = solved.horizontal;
          if (g.constrainCrop) {
            g.crop = refitCropForGeometry(g, imageStats.width, imageStats.height, true);
          }
        }
        return { ...prev, geometry: g };
      };
      return {
        history: commit
          ? commitHistoryUpdater(s.history, updater)
          : updateHistoryPresent(s.history, updater),
      };
    });
  },

  clearGuidedLines: () => {
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => ({
        ...prev,
        geometry: {
          ...cloneGeometryState(prev.geometry),
          guidedLines: [],
        },
      })),
    }));
  },

  resetCrop: () => {
    const { imageStats, flashToast } = get();
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => {
        const g = cloneGeometryState(prev.geometry);
        // Undo sign flips on perspective angles & light shaping when clearing active flips
        let nextLight = prev.lightShape;
        if (g.flipH) {
          g.horizontal = -g.horizontal;
          g.rotate = -g.rotate;
          nextLight = flipLightShape(nextLight, 'h');
        }
        if (g.flipV) {
          g.vertical = -g.vertical;
          g.rotate = -g.rotate;
          nextLight = flipLightShape(nextLight, 'v');
        }
        // Undo rotate90 axis swaps on perspective angles & light shaping so perspective stays aligned
        if (g.rotate90 === 1) {
          const prevV = g.vertical;
          g.vertical = g.horizontal;
          g.horizontal = -prevV;
          g.aspect = -g.aspect;
          nextLight = rotateLightShapeQuarterTurn(nextLight, -1);
        } else if (g.rotate90 === 2) {
          g.vertical = -g.vertical;
          g.horizontal = -g.horizontal;
          nextLight = rotateLightShapeQuarterTurn(rotateLightShapeQuarterTurn(nextLight, -1), -1);
        } else if (g.rotate90 === 3) {
          const prevV = g.vertical;
          g.vertical = -g.horizontal;
          g.horizontal = prevV;
          g.aspect = -g.aspect;
          nextLight = rotateLightShapeQuarterTurn(nextLight, 1);
        }
        g.cropAspect = 'free';
        g.cropAspectInverted = false;
        g.hasCustomCrop = false;
        g.rotate90 = 0;
        g.flipH = false;
        g.flipV = false;
        g.guidedLines = [];
        g.crop =
          g.constrainCrop && imageStats
            ? refitCropForGeometry(g, imageStats.width, imageStats.height, true)
            : createDefaultCropRect();
        return { ...prev, geometry: g, lightShape: nextLight };
      }),
    }));
    flashToast('Reset crop');
  },

  resetPerspective: () => {
    const { imageStats, flashToast } = get();
    set((s) => ({
      guidedMode: false,
      history: commitHistoryUpdater(s.history, (prev) => {
        const defaults = createDefaultGeometryState();
        const g = cloneGeometryState(prev.geometry);
        g.rotate = defaults.rotate;
        g.vertical = defaults.vertical;
        g.horizontal = defaults.horizontal;
        g.aspect = defaults.aspect;
        g.focalNorm = defaults.focalNorm;
        g.lensDistortion = defaults.lensDistortion;
        g.guidedLines = [];
        if (g.constrainCrop && imageStats && !g.hasCustomCrop) {
          g.crop = refitCropForGeometry(g, imageStats.width, imageStats.height, true);
        }
        return { ...prev, geometry: g };
      }),
    }));
    flashToast('Reset perspective');
  },

  resetGeometry: () => {
    const { flashToast } = get();
    set((s) => ({
      guidedMode: false,
      history: commitHistoryUpdater(s.history, (prev) => ({
        ...prev,
        geometry: createDefaultGeometryState(),
      })),
    }));
    flashToast('Reset crop & perspective');
  },

  resetAdjustTool: (toolId) => {
    const { history, flashToast } = get();
    const tool = ADJUST_TOOLS.find((t) => t.id === toolId);
    if (!tool?.isModified(history.present)) return;
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => resetAdjustToolState(prev, toolId)),
    }));
    flashToast(`Reset ${tool.label}`);
  },

  resetAdjustGroup: (groupId) => {
    const { history, flashToast } = get();
    if (!isAdjustGroupModified(history.present, groupId)) return;
    const group = ADJUST_TOOL_GROUPS.find((g) => g.id === groupId);
    set((s) => ({
      history: commitHistoryUpdater(s.history, (prev) => resetAdjustGroupState(prev, groupId)),
    }));
    if (group) {
      flashToast(`Reset ${group.label}`);
    }
  },

  mountAnalyzedImage: (name, stats, solvedDim) => {
    set((s) => ({
      imageStats: stats,
      dimSolution: solvedDim,
      imageName: name,
      hasImage: true,
      eyedropperActive: false,
      guidedMode: false,
      splitCompare: false,
      presetThumbnails: {},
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
    // Preserve crop & perspective geometry across look switches
    next.geometry = cloneGeometryState(history.present.geometry);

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
    const { refThumbUrl, imageStats, dimSolution, history, flashToast } = get();
    revokeObjectUrlSafe(refThumbUrl);

    if (imageStats) {
      const matched = buildMatchReferenceState(imageStats, stats);
      matched.geometry = cloneGeometryState(history.present.geometry);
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
    const { imageStats, refStats, dimSolution, history, flashToast } = get();
    if (!imageStats || !refStats) return;
    const matched = buildMatchReferenceState(imageStats, refStats);
    matched.geometry = cloneGeometryState(history.present.geometry);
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
    const { dimSolution, customLuts, history, flashToast } = get();
    const sanitized = sanitizeEditState(recipe.state);
    sanitized.activeLook = 'custom';
    // Preserve the active photo's crop, orientation & perspective when applying a color recipe
    sanitized.geometry = cloneGeometryState(history.present.geometry);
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
