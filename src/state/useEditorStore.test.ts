import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADJUST_TOOL_GROUPS,
  ADJUST_TOOLS,
  countModifiedAdjustTools,
  createInitialFocusState,
  EDITORIAL_LOOK_IDS,
  hasAnyEdits,
  resolveActiveControl,
} from '../config/controls';
import { FILM_STOCK_LIST } from '../engine/filmStocks';
import type { DimSolution } from '../engine/restoreDim';
import type { ImageStats, Lut3D } from '../types/editor';
import { createInitialHistory } from './history';
import { useEditorStore } from './useEditorStore';

const MOCK_STATS: ImageStats = {
  width: 1600,
  height: 1067,
  p01: 0.03,
  p05: 0.1,
  p50: 0.48,
  p95: 0.88,
  p99: 0.96,
  meanSat: 0.24,
  p90Sat: 0.56,
  shadowBias: [0, 0, 0],
  highlightBias: [0, 0, 0],
  neutralCastTemp: 0.15,
  neutralCastTint: -0.1,
  oklabMean: [0.55, 0.0, 0.02],
  hdrFlatness: 0.45,
  hueEnergy: {
    red: 0.2,
    orange: 0.6,
    yellow: 0.4,
    green: 0.9,
    aqua: 0.1,
    blue: 0.5,
    purple: 0.05,
    magenta: 0.02,
  },
};

const MOCK_DIM: DimSolution = {
  enabled: true,
  gains: [1.04, 1.0, 0.96],
  rawGains: [1.08, 1.0, 0.92],
  balance: 0.5,
  k: 0.85,
  b: 0.8,
  share: 0.35,
  greyChroma: 5.0,
};

function resetStore() {
  useEditorStore.setState({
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
    recipes: [],
  });
}

describe('useEditorStore', () => {
  beforeEach(() => {
    resetStore();
  });

  it('mounts analyzed image and seeds photo-specific restoreDim gains', () => {
    useEditorStore.getState().mountAnalyzedImage('street.jpg', MOCK_STATS, MOCK_DIM);
    const state = useEditorStore.getState();
    expect(state.hasImage).toBe(true);
    expect(state.imageName).toBe('street.jpg');
    expect(state.history.present.restoreDim.rawGains).toEqual(MOCK_DIM.rawGains);
    expect(state.history.past).toHaveLength(0);
  });

  it('selects film stocks with calibrated physical optics and supports undo/redo', () => {
    const store = useEditorStore.getState();
    store.selectFilmStock('portra400');

    const afterFilm = useEditorStore.getState().history.present;
    expect(afterFilm.filmStock).toBe('portra400');
    expect(afterFilm.filmStrength).toBe(0.85);
    expect(afterFilm.grain).toBeGreaterThan(0);

    store.selectFilmStock('trix400');
    expect(useEditorStore.getState().history.present.filmStrength).toBe(1.0);

    store.undo();
    expect(useEditorStore.getState().history.present.filmStock).toBe('portra400');

    store.redo();
    expect(useEditorStore.getState().history.present.filmStock).toBe('trix400');
  });

  it('registers custom LUTs and preserves them across creative looks but not original/restore_dim', () => {
    const store = useEditorStore.getState();
    const lut: Lut3D = { name: 'Kodak 2383', size: 2, data: new Float32Array(24) };

    store.mountAnalyzedImage('frame.jpg', MOCK_STATS, MOCK_DIM);
    store.registerCustomLut(lut);
    expect(useEditorStore.getState().history.present.lutName).toBe('Kodak 2383');
    expect(useEditorStore.getState().focus.filmParam).toBe('lutStrength');

    store.selectSmartLook('dense_natural');
    expect(useEditorStore.getState().history.present.lutName).toBe('Kodak 2383');

    store.selectSmartLook('restore_dim');
    expect(useEditorStore.getState().history.present.lutName).toBeNull();
  });

  it('saves, applies, and deletes recipes while rebinding photo dim gains', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('a.jpg', MOCK_STATS, MOCK_DIM);
    store.selectFilmStock('gold200');
    store.saveRecipe('Warm Gold');

    const [saved] = useEditorStore.getState().recipes;
    expect(saved.name).toBe('Warm Gold');
    expect(saved.state.filmStock).toBe('gold200');

    // Mount a second photo with different grey-cast gains and apply saved recipe
    const otherDim: DimSolution = {
      ...MOCK_DIM,
      gains: [0.95, 1.0, 1.05],
      rawGains: [0.9, 1.0, 1.1],
    };
    store.mountAnalyzedImage('b.jpg', MOCK_STATS, otherDim);
    store.applyRecipe(saved);

    const applied = useEditorStore.getState().history.present;
    expect(applied.filmStock).toBe('gold200');
    expect(applied.restoreDim.rawGains).toEqual(otherDim.rawGains);

    store.deleteRecipe(saved.id);
    expect(useEditorStore.getState().recipes).toHaveLength(0);
  });

  it('applies conservative auto WB and resets cleanly', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('a.jpg', MOCK_STATS, MOCK_DIM);
    store.applyAutoWb();

    const wb = useEditorStore.getState().history.present;
    expect(wb.temperature).toBeCloseTo(-MOCK_STATS.neutralCastTemp * 0.72, 5);
    expect(wb.tint).toBeCloseTo(-MOCK_STATS.neutralCastTint * 0.72, 5);

    store.resetEdits();
    expect(useEditorStore.getState().history.present.temperature).toBe(0);
    expect(useEditorStore.getState().history.present.restoreDim.rawGains).toEqual(
      MOCK_DIM.rawGains
    );
  });

  it('keeps presetCursor synced into the film section on registerCustomLut and focusActiveFilmControls', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('sample.png', MOCK_STATS, MOCK_DIM);
    store.applySampleLook(MOCK_STATS, MOCK_DIM);

    // Sample look leaves presetCursor on editorial dense_natural (>= FILM_STOCK_LIST.length)
    expect(useEditorStore.getState().presetCursor).toBeGreaterThanOrEqual(13);

    const lut: Lut3D = { name: 'Custom 2383', size: 2, data: new Float32Array(24) };
    store.registerCustomLut(lut);
    expect(useEditorStore.getState().focus.presetControl).toBe('film');
    expect(useEditorStore.getState().presetCursor).toBeLessThan(13);

    // Simulate navigating back onto an editorial look in Adjust mode, then clicking the film banner
    store.setPresetCursor(15);
    store.setFocus({ mode: 'adjust', presetControl: 'look' });
    store.focusActiveFilmControls();

    const afterBanner = useEditorStore.getState();
    expect(afterBanner.focus.mode).toBe('presets');
    expect(afterBanner.focus.presetControl).toBe('film');
    expect(afterBanner.presetCursor).toBeLessThan(13);
  });

  it('supports split-curtain comparison, per-tool reset with undo, and edit counts', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('frame.jpg', MOCK_STATS, MOCK_DIM);

    expect(hasAnyEdits(useEditorStore.getState().history.present)).toBe(false);
    expect(countModifiedAdjustTools(useEditorStore.getState().history.present)).toBe(0);

    // Split curtain toggles and clamps cleanly
    store.toggleSplitCompare();
    expect(useEditorStore.getState().splitCompare).toBe(true);
    store.setSplitPosition(1.5);
    expect(useEditorStore.getState().splitPosition).toBe(0.98);
    store.setSplitPosition(-0.5);
    expect(useEditorStore.getState().splitPosition).toBe(0.02);

    // Modify multiple tools and verify counts + single-tool reset + undo
    store.updateEditState((p) => ({
      ...p,
      exposure: 0.6,
      grain: 0.45,
      grainSize: 2.0,
      shadowTone: { hue: 210, amount: 0.3 },
    }));
    expect(countModifiedAdjustTools(useEditorStore.getState().history.present)).toBe(3);
    expect(hasAnyEdits(useEditorStore.getState().history.present)).toBe(true);

    store.resetAdjustTool('grain');
    const afterReset = useEditorStore.getState().history.present;
    expect(afterReset.grain).toBe(0);
    expect(afterReset.grainSize).toBe(1.0);
    expect(afterReset.exposure).toBe(0.6);
    expect(countModifiedAdjustTools(afterReset)).toBe(2);

    store.undo();
    expect(useEditorStore.getState().history.present.grain).toBe(0.45);
  });

  it('groups all 24 adjust tools cleanly and provides spectrum/context metadata', () => {
    const grouped = ADJUST_TOOL_GROUPS.flatMap((g) => g.tools);
    expect(grouped).toHaveLength(24);
    expect(grouped.map((t) => t.id)).toEqual(ADJUST_TOOLS.map((t) => t.id));

    const present = useEditorStore.getState().history.present;
    const tempCtrl = resolveActiveControl(present, {
      ...createInitialFocusState(),
      mode: 'adjust',
      adjustTool: 'temperature',
    });
    expect(tempCtrl?.spectrum).toBe('temp');

    const tintCtrl = resolveActiveControl(present, {
      ...createInitialFocusState(),
      mode: 'adjust',
      adjustTool: 'tint',
    });
    expect(tintCtrl?.spectrum).toBe('tint');
  });

  it('handles crop aspect, orientation, constrained auto-crop, and preserves geometry across looks', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('arch.jpg', MOCK_STATS, MOCK_DIM);

    // Adjusting vertical keystone with Constrain Crop ON auto-fits crop inside valid bounds
    store.updateGeometry((g) => ({ ...g, vertical: 12 }), { commit: true });
    const afterTilt = useEditorStore.getState().history.present.geometry;
    expect(afterTilt.vertical).toBe(12);
    expect(afterTilt.crop.w).toBeLessThan(1);
    expect(hasAnyEdits(useEditorStore.getState().history.present)).toBe(true);

    // Switching creative look, applying recipe, or matching reference preserves geometry
    store.saveRecipe('Geo Test');
    const saved = useEditorStore.getState().recipes[0];
    store.selectSmartLook('dense_natural');
    expect(useEditorStore.getState().history.present.geometry.vertical).toBe(12);

    store.updateGeometry((g) => ({ ...g, rotate: 4 }), { commit: true });
    store.applyRecipe(saved);
    expect(useEditorStore.getState().history.present.geometry.rotate).toBe(4);

    store.setReferencePhoto('blob:mock', 'ref.jpg', MOCK_STATS);
    expect(useEditorStore.getState().history.present.geometry.rotate).toBe(4);

    // 1:1 aspect ratio crops cleanly; quarter-turn reverses internal rotate90 when flipH is active
    store.applyCropAspect('1:1');
    const afterSquare = useEditorStore.getState().history.present.geometry;
    expect(afterSquare.cropAspect).toBe('1:1');
    expect(afterSquare.hasCustomCrop).toBe(false);
    expect(afterSquare.crop.w).toBeGreaterThan(0.2);

    store.toggleFlip('h');
    store.rotateQuarterTurn(1);
    expect(useEditorStore.getState().history.present.geometry.rotate90).toBe(3);

    // Resetting geometry restores defaults cleanly with Undo support
    store.resetGeometry();
    expect(useEditorStore.getState().history.present.geometry.vertical).toBe(0);
    expect(useEditorStore.getState().history.present.geometry.rotate90).toBe(0);
    store.undo();
    expect(useEditorStore.getState().history.present.geometry.rotate90).toBe(3);
  });

  it('keeps light shaping and perspective angles aligned across rotate, flip, and resetCrop', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('arch.jpg', MOCK_STATS, MOCK_DIM);
    store.updateEditState((p) => ({
      ...p,
      geometry: { ...p.geometry, vertical: 10, horizontal: -6, aspect: 0.2 },
      lightShape: { ...p.lightShape, enabled: true, x: 0.25, y: 0.4, angle: 0.3 },
    }));

    store.toggleFlip('h');
    expect(useEditorStore.getState().history.present.lightShape.x).toBeCloseTo(0.75, 5);
    store.rotateQuarterTurn(1);
    expect(useEditorStore.getState().history.present.lightShape.x).toBeCloseTo(0.6, 5);
    expect(useEditorStore.getState().history.present.lightShape.y).toBeCloseTo(0.75, 5);

    store.resetCrop();
    const afterReset = useEditorStore.getState().history.present;
    expect(afterReset.geometry.rotate90).toBe(0);
    expect(afterReset.geometry.flipH).toBe(false);
    expect(afterReset.geometry.vertical).toBeCloseTo(10, 5);
    expect(afterReset.geometry.horizontal).toBeCloseTo(-6, 5);
    expect(afterReset.geometry.aspect).toBeCloseTo(0.2, 5);
    expect(afterReset.lightShape.x).toBeCloseTo(0.25, 5);
    expect(afterReset.lightShape.y).toBeCloseTo(0.4, 5);
    expect(afterReset.lightShape.angle).toBeCloseTo(0.3, 5);
  });

  it('resets individual Adjust subsections without affecting other subsections', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('frame.jpg', MOCK_STATS, MOCK_DIM);
    store.updateEditState((p) => ({
      ...p,
      exposure: 0.7,
      temperature: 0.35,
      saturation: -0.2,
      grain: 0.4,
    }));

    store.resetAdjustGroup('color');
    const after = useEditorStore.getState().history.present;
    expect(after.temperature).toBe(0);
    expect(after.saturation).toBe(0);
    expect(after.exposure).toBe(0.7);
    expect(after.grain).toBe(0.4);

    store.undo();
    expect(useEditorStore.getState().history.present.temperature).toBe(0.35);
  });

  it('steps preset cursor across 35mm film stocks, editorial looks, match, and saved recipes', () => {
    const store = useEditorStore.getState();
    store.mountAnalyzedImage('street.jpg', MOCK_STATS, MOCK_DIM);
    store.updateEditState((p) => ({ ...p, exposure: 0.42 }));
    store.saveRecipe('Warm Street');

    // Step across the last film stock into Editorial looks
    const lastFilmIdx = FILM_STOCK_LIST.length - 1;
    store.setPresetCursor(lastFilmIdx - 1);
    store.stepPresetCursor(1);
    expect(useEditorStore.getState().presetCursor).toBe(lastFilmIdx);
    expect(useEditorStore.getState().focus.presetControl).toBe('film');
    expect(useEditorStore.getState().history.present.filmStock).toBe(
      FILM_STOCK_LIST[lastFilmIdx].id
    );

    // Next step enters Editorial looks and applies each look live
    for (let i = 0; i < EDITORIAL_LOOK_IDS.length; i++) {
      store.stepPresetCursor(1);
      expect(useEditorStore.getState().presetCursor).toBe(FILM_STOCK_LIST.length + i);
      expect(useEditorStore.getState().focus.presetControl).toBe('look');
      expect(useEditorStore.getState().history.present.activeLook).toBe(EDITORIAL_LOOK_IDS[i]);
    }

    // Step onto Match (no ref loaded -> keeps look without crashing), then onto Saved Recipe
    const matchIdx = FILM_STOCK_LIST.length + EDITORIAL_LOOK_IDS.length;
    store.stepPresetCursor(1);
    expect(useEditorStore.getState().presetCursor).toBe(matchIdx);
    expect(useEditorStore.getState().history.present.activeLook).toBe(
      EDITORIAL_LOOK_IDS[EDITORIAL_LOOK_IDS.length - 1]
    );

    store.stepPresetCursor(1);
    expect(useEditorStore.getState().presetCursor).toBe(matchIdx + 1);
    expect(useEditorStore.getState().history.present.exposure).toBe(0.42);

    // Stepping back onto Editorial re-applies the last editorial look
    store.stepPresetCursor(-1);
    store.stepPresetCursor(-1);
    expect(useEditorStore.getState().history.present.activeLook).toBe(
      EDITORIAL_LOOK_IDS[EDITORIAL_LOOK_IDS.length - 1]
    );
  });
});
