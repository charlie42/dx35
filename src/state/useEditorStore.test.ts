import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialFocusState } from '../config/controls';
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
});
