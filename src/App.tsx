import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  ImagePlus,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { PrecisionScrubber } from './components/PrecisionScrubber';
import { StudioDock } from './components/StudioDock';
import {
  ADJUST_TOOLS,
  getAvailableFilmParams,
  resolveActiveControl,
  STUDIO_MODES,
  type LightParam,
  type SplitAxis,
  type SplitZone,
  type StudioFocusState,
} from './components/studioConfig';
import {
  buildAdaptiveLook,
  buildMatchReferenceState,
  SMART_LOOKS,
} from './engine/adaptiveLooks';
import { FILM_STOCKS, FILM_STOCK_LIST } from './engine/filmStocks';
import {
  analyzeImage,
  computeWbFromSrgbPatch,
  sampleSourcePatch,
} from './engine/imageAnalysis';
import { loadBakedFilmLut, parseCubeLut, parseHaldClutPng } from './engine/lutParser';
import { solveRestoreDim, type DimSolution } from './engine/restoreDim';
import { WebGLPhotoEngine } from './engine/webglEngine';
import {
  cloneEditState,
  createDefaultEditState,
  HSL_BAND_ORDER,
  type EditState,
  type FilmStockId,
  type ImageStats,
  type Lut3D,
  type SavedRecipe,
  type SmartLookId,
} from './types/editor';
import { createSampleTestPhoto } from './utils/samplePhoto';

const RECIPES_STORAGE_KEY = 'dx35_saved_recipes_v1';
const LEGACY_RECIPES_STORAGE_KEY = 'emulsion_saved_recipes_v1';

function loadStoredRecipes(): SavedRecipe[] {
  try {
    const raw =
      localStorage.getItem(RECIPES_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_RECIPES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

function snapValue(v: number, min: number, max: number, step: number): number {
  const snapped = Math.round((v - min) / step) * step + min;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  return Math.min(max, Math.max(min, Number(snapped.toFixed(decimals))));
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WebGLPhotoEngine | null>(null);
  const sourceImageRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const lastKeyHistoryTsRef = useRef<number>(0);

  const [hasImage, setHasImage] = useState(false);
  const [imageName, setImageName] = useState<string>('');
  const [imageStats, setImageStats] = useState<ImageStats | null>(null);
  const [dimSolution, setDimSolution] = useState<DimSolution | null>(null);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const [editState, setEditState] = useState<EditState>(() => createDefaultEditState());
  const [history, setHistory] = useState<EditState[]>([]);
  const [future, setFuture] = useState<EditState[]>([]);
  const [showOriginal, setShowOriginal] = useState(false);

  const [focus, setFocus] = useState<StudioFocusState>({
    mode: 'looks',
    adjustTool: 'exposure',
    wbParam: 'temperature',
    splitZone: 'shadowTone',
    splitAxis: 'amount',
    hslBand: 'green',
    hslAxis: 'density',
    lightParam: 'exposure',
    filmParam: 'filmStrength',
  });
  const [selectedRecipeIdx, setSelectedRecipeIdx] = useState(0);

  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isDraggingStage, setIsDraggingStage] = useState(false);
  const [draggingShapePin, setDraggingShapePin] = useState(false);

  // Match Reference state
  const [refThumbUrl, setRefThumbUrl] = useState<string | null>(null);
  const [refName, setRefName] = useState<string | null>(null);
  const [refStats, setRefStats] = useState<ImageStats | null>(null);

  // Custom 3D LUT + active baked datasheet film LUT
  const [loadedLut, setLoadedLut] = useState<Lut3D | null>(null);
  const [activeFilmLut, setActiveFilmLut] = useState<Lut3D | null>(null);
  const [lutError, setLutError] = useState<string | null>(null);

  // Saved recipes & export UI
  const [recipes, setRecipes] = useState<SavedRecipe[]>(() => loadStoredRecipes());
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const flashToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(t);
  }, [toast]);

  // Close export popover on outside click
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [exportMenuOpen]);

  // Persist recipes
  useEffect(() => {
    try {
      localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(recipes));
    } catch {
      // ignore storage quota errors
    }
  }, [recipes]);

  // Initialize WebGL2 engine once canvas mounts
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const engine = new WebGLPhotoEngine(canvas);
      engineRef.current = engine;
      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Failed to initialize WebGL2');
    }
  }, []);

  // Recompute fitted canvas dimensions whenever stage or image changes
  const computeDisplaySize = useCallback(() => {
    const stage = stageRef.current;
    const src = sourceImageRef.current;
    if (!stage || !src) return;

    const pad = 40;
    const availW = Math.max(120, stage.clientWidth - pad);
    const availH = Math.max(120, stage.clientHeight - pad);
    const scale = Math.min(availW / src.width, availH / src.height, 1.5);
    setDisplaySize({
      w: Math.max(1, Math.round(src.width * scale)),
      h: Math.max(1, Math.round(src.height * scale)),
    });
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => computeDisplaySize());
    ro.observe(stage);
    return () => ro.disconnect();
  }, [computeDisplaySize]);

  // Render frame whenever editState, showOriginal, displaySize, or LUTs change
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !hasImage || displaySize.w === 0 || displaySize.h === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const renderW = Math.round(displaySize.w * dpr);
    const renderH = Math.round(displaySize.h * dpr);

    const raf = requestAnimationFrame(() => {
      engine.render(editState, showOriginal, renderW, renderH);
    });
    return () => cancelAnimationFrame(raf);
  }, [editState, showOriginal, displaySize, hasImage, loadedLut, activeFilmLut]);

  // Sync custom LUT into WebGL engine
  useEffect(() => {
    engineRef.current?.setLut(loadedLut);
  }, [loadedLut]);

  // Load & upload baked 33^3 datasheet LUT whenever filmStock changes
  useEffect(() => {
    let cancelled = false;
    const stock = FILM_STOCKS[editState.filmStock];
    if (!stock.hasBakedLut) {
      engineRef.current?.setFilmLut(null);
      setActiveFilmLut(null);
      return;
    }
    loadBakedFilmLut(stock.id)
      .then((lut) => {
        if (cancelled) return;
        engineRef.current?.setFilmLut(lut);
        setActiveFilmLut(lut);
      })
      .catch((err) => {
        if (!cancelled) flashToast(err instanceof Error ? err.message : 'Failed to load film LUT');
      });
    return () => {
      cancelled = true;
    };
  }, [editState.filmStock, flashToast]);

  // Snapshot current state into Undo history (used before continuous drags or nudges)
  const pushSnapshot = useCallback((snapshot: EditState) => {
    setHistory((h) => [...h.slice(-29), cloneEditState(snapshot)]);
    setFuture([]);
  }, []);

  // Push history helper for discrete actions
  const commitState = useCallback((next: EditState) => {
    setEditState((prev) => {
      setHistory((h) => [...h.slice(-29), cloneEditState(prev)]);
      setFuture([]);
      return next;
    });
  }, []);

  const handleScrubberStart = useCallback(() => {
    pushSnapshot(editState);
  }, [editState, pushSnapshot]);

  const handleFocusChange = useCallback((patch: Partial<StudioFocusState>) => {
    setFocus((prev) => ({ ...prev, ...patch }));
  }, []);

  // Load any image source into the editor
  const mountSourceImage = useCallback(
    (source: HTMLImageElement | HTMLCanvasElement, name: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      sourceImageRef.current = source;
      engine.setImage(source);
      const stats = analyzeImage(source);
      const solvedDim = solveRestoreDim(source);
      setImageStats(stats);
      setDimSolution(solvedDim);
      setImageName(name);
      setHasImage(true);
      setEyedropperActive(false);

      setEditState((prev) => {
        if (
          prev.activeLook !== 'original' &&
          prev.activeLook !== 'custom' &&
          prev.activeLook !== 'reference'
        ) {
          return buildAdaptiveLook(prev.activeLook, stats, solvedDim);
        }
        return createDefaultEditState();
      });
      setHistory([]);
      setFuture([]);
      requestAnimationFrame(() => computeDisplaySize());
    },
    [computeDisplaySize]
  );

  const handleOpenPhotoFile = useCallback(
    async (file: File) => {
      try {
        const img = await loadImageFromFile(file);
        mountSourceImage(img, file.name);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : 'Failed to load photo');
      }
    },
    [mountSourceImage, flashToast]
  );

  const handleLoadSample = useCallback(() => {
    const sample = createSampleTestPhoto();
    mountSourceImage(sample, 'sample-courtyard.png');
    const stats = analyzeImage(sample);
    setEditState(buildAdaptiveLook('dense_natural', stats));
    flashToast('Sample loaded · Hold Space to compare');
  }, [mountSourceImage, flashToast]);

  // Match Reference image loader
  const handleReferenceFile = useCallback(
    async (file: File) => {
      try {
        const img = await loadImageFromFile(file);
        const rStats = analyzeImage(img);
        if (refThumbUrl) URL.revokeObjectURL(refThumbUrl);
        const thumbUrl = URL.createObjectURL(file);
        setRefThumbUrl(thumbUrl);
        setRefName(file.name);
        setRefStats(rStats);

        if (imageStats) {
          const matched = buildMatchReferenceState(imageStats, rStats);
          commitState(matched);
          flashToast(`Matched ${file.name}`);
        } else {
          flashToast('Reference loaded · Open a photo to apply');
        }
      } catch (err) {
        flashToast(err instanceof Error ? err.message : 'Could not read reference image');
      }
    },
    [imageStats, refThumbUrl, commitState, flashToast]
  );

  const handleReapplyReference = useCallback(() => {
    if (!imageStats || !refStats) return;
    commitState(buildMatchReferenceState(imageStats, refStats));
    flashToast('Reference look applied');
  }, [imageStats, refStats, commitState, flashToast]);

  const handleClearReference = useCallback(() => {
    if (refThumbUrl) URL.revokeObjectURL(refThumbUrl);
    setRefThumbUrl(null);
    setRefName(null);
    setRefStats(null);
  }, [refThumbUrl]);

  const handleSelectSmartLook = useCallback(
    (lookId: SmartLookId) => {
      const next = buildAdaptiveLook(lookId, imageStats, dimSolution);
      if (loadedLut) {
        next.lutName = loadedLut.name;
        next.lutStrength = editState.lutStrength;
      }
      commitState(next);
      if (lookId === 'restore_dim' && dimSolution) {
        flashToast(
          `Restore Dim · k=${dimSolution.k.toFixed(2)} · ×${dimSolution.b.toFixed(2)}`
        );
      }
    },
    [imageStats, dimSolution, loadedLut, editState.lutStrength, commitState, flashToast]
  );

  const handleSelectFilmStock = useCallback(
    (stockId: FilmStockId) => {
      const stock = FILM_STOCKS[stockId];
      commitState({
        ...cloneEditState(editState),
        activeLook: editState.activeLook === 'original' ? 'custom' : editState.activeLook,
        filmStock: stockId,
        filmStrength:
          stockId === 'none'
            ? 0
            : stock.isBW
              ? 1.0
              : Math.max(editState.filmStrength, 0.75),
      });
    },
    [editState, commitState]
  );

  const handleAutoWb = useCallback(() => {
    if (!imageStats) return;
    const nextTemp = Math.max(-0.5, Math.min(0.5, -imageStats.neutralCastTemp * 0.72));
    const nextTint = Math.max(-0.35, Math.min(0.35, -imageStats.neutralCastTint * 0.72));
    commitState({
      ...cloneEditState(editState),
      activeLook: editState.activeLook === 'original' ? 'custom' : editState.activeLook,
      temperature: nextTemp,
      tint: nextTint,
    });
    flashToast('Auto white balance applied');
  }, [imageStats, editState, commitState, flashToast]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [...f.slice(-29), cloneEditState(editState)]);
      setEditState(last);
      return prev.slice(0, -1);
    });
  }, [editState]);

  const handleRedo = useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setHistory((h) => [...h.slice(-29), cloneEditState(editState)]);
      setEditState(next);
      return prev.slice(0, -1);
    });
  }, [editState]);

  const handleReset = useCallback(() => {
    commitState(createDefaultEditState());
    setLoadedLut(null);
    flashToast('Reset to original');
  }, [commitState, flashToast]);

  // Import custom .cube or RawTherapee HaldCLUT .png 3D LUT
  const handleImportLut = useCallback(
    async (file: File) => {
      try {
        const parsed = file.name.toLowerCase().endsWith('.png')
          ? await parseHaldClutPng(file)
          : parseCubeLut(await file.text(), file.name.replace(/\.cube$/i, ''));
        setLoadedLut(parsed);
        setLutError(null);
        commitState({
          ...cloneEditState(editState),
          activeLook: editState.activeLook === 'original' ? 'custom' : editState.activeLook,
          lutName: parsed.name,
          lutStrength: 0.85,
        });
        setFocus((prev) => ({ ...prev, mode: 'film', filmParam: 'lutStrength' }));
        flashToast(`Loaded ${parsed.size}³ LUT · ${parsed.name}`);
      } catch (err) {
        setLutError(err instanceof Error ? err.message : 'Invalid LUT file');
      }
    },
    [editState, commitState, flashToast]
  );

  const handleClearLut = useCallback(() => {
    setLoadedLut(null);
    setLutError(null);
    setEditState((p) => ({ ...p, lutName: null }));
  }, []);

  // Export full-res PNG or JPEG
  const handleExport = useCallback(
    async (format: 'jpeg' | 'png') => {
      const engine = engineRef.current;
      if (!engine || !hasImage) return;
      setExporting(true);
      setExportMenuOpen(false);
      try {
        const mime = format === 'png' ? 'image/png' : 'image/jpeg';
        const blob = await engine.exportBlob(editState, mime, 0.96);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const base = imageName.replace(/\.[^.]+$/, '') || 'dx35-edit';
        a.href = url;
        a.download = `${base}-${editState.activeLook}.${format === 'png' ? 'png' : 'jpg'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        flashToast(`Exported ${format.toUpperCase()}`);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : 'Export failed');
      } finally {
        setExporting(false);
      }
    },
    [hasImage, editState, imageName, flashToast]
  );

  const handleSaveRecipe = useCallback(
    (name: string) => {
      const recipe: SavedRecipe = {
        id: crypto.randomUUID(),
        name,
        createdAt: Date.now(),
        state: cloneEditState(editState),
      };
      setRecipes((prev) => [recipe, ...prev]);
      flashToast(`Saved "${name}"`);
    },
    [editState, flashToast]
  );

  const handleApplyRecipe = useCallback(
    (recipe: SavedRecipe) => {
      commitState({ ...cloneEditState(recipe.state), activeLook: 'custom' });
      flashToast(`Applied "${recipe.name}"`);
    },
    [commitState, flashToast]
  );

  const handleDeleteRecipe = useCallback((id: string) => {
    setRecipes((prev) => prev.filter((r) => r.id !== id));
    setSelectedRecipeIdx(0);
  }, []);

  // Unified, zero-memorization spatial keyboard controller
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

      if (e.key === 'Escape') {
        if (isTextInput) {
          target.blur();
          return;
        }
        setEyedropperActive(false);
        setExportMenuOpen(false);
        return;
      }

      if (isTextInput) return;

      // Undo / Redo
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (!hasImage) return;

      // Hold Space to compare original
      if (e.code === 'Space') {
        e.preventDefault();
        setShowOriginal(true);
        return;
      }

      // Direct 1-4 mode switching (printed directly on the 4 bottom tabs)
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '1') {
          e.preventDefault();
          setFocus((f) => ({ ...f, mode: 'looks' }));
          return;
        }
        if (e.key === '2') {
          e.preventDefault();
          setFocus((f) => ({ ...f, mode: 'adjust' }));
          return;
        }
        if (e.key === '3') {
          e.preventDefault();
          setFocus((f) => ({ ...f, mode: 'film' }));
          return;
        }
        if (e.key === '4') {
          e.preventDefault();
          setFocus((f) => ({ ...f, mode: 'recipes' }));
          return;
        }
      }

      // Tab / Shift+Tab cycles the 4 sections cleanly
      if (e.key === 'Tab') {
        e.preventDefault();
        const curIdx = STUDIO_MODES.findIndex((m) => m.id === focus.mode);
        const dir = e.shiftKey ? -1 : 1;
        const nextIdx = (curIdx + dir + STUDIO_MODES.length) % STUDIO_MODES.length;
        setFocus((f) => ({ ...f, mode: STUDIO_MODES[nextIdx].id }));
        return;
      }

      // Left / Right arrows move across the visible square tile strip
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;

        if (focus.mode === 'looks') {
          const idx = SMART_LOOKS.findIndex((l) => l.id === editState.activeLook);
          const baseIdx = idx === -1 ? 0 : idx;
          const nextIdx = Math.max(0, Math.min(SMART_LOOKS.length - 1, baseIdx + dir));
          if (nextIdx !== idx) {
            handleSelectSmartLook(SMART_LOOKS[nextIdx].id);
          }
          return;
        }

        if (focus.mode === 'adjust') {
          const idx = ADJUST_TOOLS.findIndex((t) => t.id === focus.adjustTool);
          const nextIdx = Math.max(0, Math.min(ADJUST_TOOLS.length - 1, idx + dir));
          setFocus((f) => ({ ...f, adjustTool: ADJUST_TOOLS[nextIdx].id }));
          return;
        }

        if (focus.mode === 'film') {
          const idx = FILM_STOCK_LIST.findIndex((s) => s.id === editState.filmStock);
          const nextIdx = Math.max(0, Math.min(FILM_STOCK_LIST.length - 1, idx + dir));
          if (nextIdx !== idx) {
            handleSelectFilmStock(FILM_STOCK_LIST[nextIdx].id);
          }
          return;
        }

        if (focus.mode === 'recipes') {
          const total = recipes.length + 1;
          setSelectedRecipeIdx((prev) => Math.max(0, Math.min(total - 1, prev + dir)));
          return;
        }
      }

      // Up / Down arrows (or - / +) adjust the active scrubber value
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === '+' ||
        e.key === '=' ||
        e.key === '-'
      ) {
        const control = resolveActiveControl(editState, focus);
        if (!control) return;
        e.preventDefault();
        const now = Date.now();
        if (now - lastKeyHistoryTsRef.current > 650) {
          pushSnapshot(editState);
        }
        lastKeyHistoryTsRef.current = now;
        const dir = e.key === 'ArrowUp' || e.key === '+' || e.key === '=' ? 1 : -1;
        const delta = (e.shiftKey ? control.fineStep : control.keyStep) * dir;
        const nextVal = snapValue(control.value + delta, control.min, control.max, control.step);
        setEditState((prev) => control.apply(prev, nextVal));
        return;
      }

      // Backspace or 0 resets the active control
      if (e.key === 'Backspace' || e.key === '0') {
        const control = resolveActiveControl(editState, focus);
        if (!control) return;
        e.preventDefault();
        if (Math.abs(control.value - control.defaultValue) > control.step * 0.5) {
          pushSnapshot(editState);
          setEditState((prev) => control.apply(prev, control.defaultValue));
          flashToast(`Reset ${control.label}`);
        }
        return;
      }

      // Enter cycles sub-controls or applies selected recipe
      if (e.key === 'Enter') {
        if (focus.mode === 'adjust') {
          if (focus.adjustTool === 'wb') {
            e.preventDefault();
            setFocus((f) => ({
              ...f,
              wbParam: f.wbParam === 'temperature' ? 'tint' : 'temperature',
            }));
            return;
          }
          if (focus.adjustTool === 'splitTone') {
            e.preventDefault();
            const order: { zone: SplitZone; axis: SplitAxis }[] = [
              { zone: 'shadowTone', axis: 'amount' },
              { zone: 'shadowTone', axis: 'hue' },
              { zone: 'midtoneTone', axis: 'amount' },
              { zone: 'midtoneTone', axis: 'hue' },
              { zone: 'highlightTone', axis: 'amount' },
              { zone: 'highlightTone', axis: 'hue' },
            ];
            const idx = order.findIndex(
              (o) => o.zone === focus.splitZone && o.axis === focus.splitAxis
            );
            const next = order[(idx + 1) % order.length];
            setFocus((f) => ({ ...f, splitZone: next.zone, splitAxis: next.axis }));
            return;
          }
          if (focus.adjustTool === 'hsl') {
            e.preventDefault();
            if (e.shiftKey) {
              const bIdx = HSL_BAND_ORDER.indexOf(focus.hslBand);
              const nextBand = HSL_BAND_ORDER[(bIdx + 1) % HSL_BAND_ORDER.length];
              setFocus((f) => ({ ...f, hslBand: nextBand }));
            } else {
              const axes = ['hue', 'sat', 'density'] as const;
              const aIdx = axes.indexOf(focus.hslAxis);
              setFocus((f) => ({ ...f, hslAxis: axes[(aIdx + 1) % axes.length] }));
            }
            return;
          }
          if (focus.adjustTool === 'light') {
            e.preventDefault();
            if (!editState.lightShape.enabled) {
              pushSnapshot(editState);
              setEditState((p) => ({
                ...p,
                activeLook: p.activeLook === 'original' ? 'custom' : p.activeLook,
                lightShape: { ...p.lightShape, enabled: true },
              }));
              return;
            }
            const params: LightParam[] =
              editState.lightShape.type === 'linear'
                ? ['exposure', 'radius', 'angle']
                : ['exposure', 'radius'];
            const idx = params.indexOf(focus.lightParam);
            setFocus((f) => ({ ...f, lightParam: params[(idx + 1) % params.length] }));
            return;
          }
        }

        if (focus.mode === 'film') {
          e.preventDefault();
          const params = getAvailableFilmParams(editState);
          if (params.length > 1) {
            const idx = params.findIndex((p) => p.id === focus.filmParam);
            const next = params[(idx + 1) % params.length];
            setFocus((f) => ({ ...f, filmParam: next.id }));
          }
          return;
        }

        if (focus.mode === 'recipes') {
          e.preventDefault();
          if (selectedRecipeIdx === 0) {
            if (refStats) handleReapplyReference();
            else refInputRef.current?.click();
          } else {
            const recipe = recipes[selectedRecipeIdx - 1];
            if (recipe) handleApplyRecipe(recipe);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setShowOriginal(false);
    };

    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            handleOpenPhotoFile(file);
            flashToast('Pasted image from clipboard');
          }
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('paste', onPaste);
    };
  }, [
    hasImage,
    focus,
    editState,
    recipes,
    selectedRecipeIdx,
    refStats,
    handleUndo,
    handleRedo,
    handleSelectSmartLook,
    handleSelectFilmStock,
    handleReapplyReference,
    handleApplyRecipe,
    handleOpenPhotoFile,
    pushSnapshot,
    flashToast,
  ]);

  // Canvas click for WB Eyedropper
  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!eyedropperActive || !sourceImageRef.current || !canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const u = (e.clientX - rect.left) / rect.width;
      const v = (e.clientY - rect.top) / rect.height;
      const [r, g, b] = sampleSourcePatch(sourceImageRef.current, u, v);
      const { temperature, tint } = computeWbFromSrgbPatch(r, g, b);
      commitState({
        ...cloneEditState(editState),
        activeLook: editState.activeLook === 'original' ? 'custom' : editState.activeLook,
        temperature,
        tint,
      });
      setEyedropperActive(false);
      flashToast(
        `White balance set (${Math.round(temperature * 100)}, ${Math.round(tint * 100)})`
      );
    },
    [eyedropperActive, editState, commitState, flashToast]
  );

  // Drag handler for Light Shaping pin on canvas
  const updateLightPinFromPointer = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    setEditState((prev) => ({
      ...prev,
      lightShape: { ...prev.lightShape, x, y },
    }));
  }, []);

  useEffect(() => {
    if (!draggingShapePin) return;
    const onMove = (e: PointerEvent) => updateLightPinFromPointer(e.clientX, e.clientY);
    const onUp = () => setDraggingShapePin(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingShapePin, updateLightPinFromPointer]);

  const activeControl = resolveActiveControl(editState, focus);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-black text-white">
      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleOpenPhotoFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={refInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleReferenceFile(f);
          e.target.value = '';
        }}
      />

      {/* Minimal Pure-Black macOS Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/15 bg-black px-5">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex shrink-0 items-center gap-2.5">
            <span className="grid h-4 w-4 grid-cols-2 grid-rows-2 border border-white">
              <span className="bg-white" />
              <span className="bg-black" />
              <span className="bg-black" />
              <span className="bg-white" />
            </span>
            <span className="font-mono text-[14px] font-semibold tracking-[0.2em] text-white">
              DX35
            </span>
          </div>

          {hasImage && (
            <div className="flex min-w-0 items-center gap-3 border-l border-white/15 pl-4">
              <button
                type="button"
                tabIndex={-1}
                onClick={() => fileInputRef.current?.click()}
                className="flex h-10 shrink-0 items-center gap-2 bg-black px-2 text-[13px] font-medium text-white/75 transition-colors hover:text-white"
              >
                <ImagePlus className="h-4 w-4" strokeWidth={1.7} />
                <span>Open</span>
              </button>

              {imageName && (
                <span className="hidden max-w-[220px] truncate text-[13px] text-white/45 md:inline">
                  {imageName}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right Document Actions — pure black, crisp legible labels */}
        {hasImage && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              onClick={handleUndo}
              disabled={history.length === 0}
              title="Undo (⌘Z)"
              className="flex h-10 w-10 items-center justify-center bg-black text-white/75 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-20"
            >
              <Undo2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={handleRedo}
              disabled={future.length === 0}
              title="Redo (⌘⇧Z)"
              className="flex h-10 w-10 items-center justify-center bg-black text-white/75 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-20"
            >
              <Redo2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
            </button>

            <button
              type="button"
              tabIndex={-1}
              onPointerDown={() => setShowOriginal(true)}
              onPointerUp={() => setShowOriginal(false)}
              onPointerLeave={() => setShowOriginal(false)}
              onPointerCancel={() => setShowOriginal(false)}
              title="Hold (or hold Space) to compare with original"
              className={`flex h-10 items-center gap-2 px-3.5 text-[13px] font-medium transition-colors ${
                showOriginal
                  ? 'bg-white text-black'
                  : 'bg-black text-white/75 hover:text-white'
              }`}
            >
              <Eye className="h-[18px] w-[18px]" strokeWidth={1.7} />
              <span className="hidden sm:inline">Compare</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={handleReset}
              title="Reset all edits"
              className="flex h-10 items-center gap-2 bg-black px-3.5 text-[13px] font-medium text-white/70 transition-colors hover:text-white"
            >
              <RotateCcw className="h-[17px] w-[17px]" strokeWidth={1.7} />
              <span className="hidden sm:inline">Reset</span>
            </button>

            {/* Export Button & Pure-Black Square Popover */}
            <div ref={exportMenuRef} className="relative ml-2">
              <button
                type="button"
                tabIndex={-1}
                disabled={exporting}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="flex h-10 items-center gap-2 bg-white px-5 text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <Download className="h-4 w-4" strokeWidth={2} />
                <span>{exporting ? 'Saving…' : 'Export'}</span>
              </button>

              {exportMenuOpen && (
                <div className="absolute top-full right-0 z-50 mt-2 w-56 border border-white/25 bg-black p-1 shadow-[0_24px_60px_rgba(0,0,0,0.95)]">
                  <button
                    type="button"
                    onClick={() => handleExport('jpeg')}
                    className="flex h-12 w-full items-center justify-between bg-black px-3.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white hover:text-black"
                  >
                    <span>JPEG High</span>
                    <span className="font-mono text-[12px] opacity-60">.JPG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('png')}
                    className="flex h-12 w-full items-center justify-between bg-black px-3.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white hover:text-black"
                  >
                    <span>Lossless PNG</span>
                    <span className="font-mono text-[12px] opacity-60">.PNG</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* 3-Column Full-Height Pure-Black Studio: [Left Vertical Slider] [Center Photo] [Right VSCO Tiles] */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-black md:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
          {/* Left Full-Height Vertical Slider Rail */}
          {hasImage && (
            <div className="flex h-full shrink-0">
              {activeControl ? (
                <PrecisionScrubber
                  label={activeControl.label}
                  value={activeControl.value}
                  min={activeControl.min}
                  max={activeControl.max}
                  step={activeControl.step}
                  nudgeStep={activeControl.keyStep}
                  defaultValue={activeControl.defaultValue}
                  hueSpectrum={activeControl.hueSpectrum}
                  format={activeControl.format}
                  onInteractionStart={handleScrubberStart}
                  onChange={(v) => setEditState((prev) => activeControl.apply(prev, v))}
                />
              ) : (
                <PrecisionScrubber
                  label={
                    focus.adjustTool === 'light' && focus.mode === 'adjust'
                      ? 'Light Off'
                      : 'Strength'
                  }
                  value={0}
                  min={0}
                  max={1}
                  defaultValue={0}
                  format={() => '—'}
                  disabled
                  onChange={() => {}}
                />
              )}
            </div>
          )}

          {/* Center Full-Height Pure-Black Canvas Stage */}
          <main
            ref={stageRef}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingStage(true);
            }}
            onDragLeave={() => setIsDraggingStage(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingStage(false);
              const file = e.dataTransfer.files?.[0];
              if (file && file.type.startsWith('image/')) {
                handleOpenPhotoFile(file);
              } else if (file && file.name.toLowerCase().endsWith('.cube')) {
                handleImportLut(file);
              }
            }}
            className={`relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden bg-black transition-colors ${
              isDraggingStage ? 'ring-2 ring-inset ring-white/50' : ''
            }`}
          >
            {webglError && (
              <div className="max-w-md border border-white/25 bg-black p-6 text-center text-[14px] text-white/80">
                {webglError}
              </div>
            )}

            {/* Always keep canvas mounted so WebGL2 context stays initialized */}
            <div
              className={`relative transition-opacity duration-200 ${
                hasImage ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
              style={{
                width: hasImage ? displaySize.w : 1,
                height: hasImage ? displaySize.h : 1,
              }}
            >
              <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                style={{
                  width: hasImage ? displaySize.w : 1,
                  height: hasImage ? displaySize.h : 1,
                }}
                className={`block ${eyedropperActive ? 'cursor-crosshair' : 'cursor-default'}`}
              />

              {/* Square Light Shaping Pin */}
              {hasImage && editState.lightShape.enabled && !showOriginal && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pushSnapshot(editState);
                    setDraggingShapePin(true);
                  }}
                  title="Drag to reposition light shaping"
                  style={{
                    left: `${editState.lightShape.x * 100}%`,
                    top: `${editState.lightShape.y * 100}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
                >
                  <div className="flex h-8 w-8 items-center justify-center border-2 border-white bg-black/50">
                    <div className="h-2 w-2 bg-white" />
                  </div>
                </div>
              )}

              {/* Minimal Square HUD Badges */}
              {hasImage && showOriginal && (
                <div className="pointer-events-none absolute top-4 left-4 border border-white bg-black px-3.5 py-1.5 font-mono text-[12px] font-semibold tracking-[0.14em] text-white uppercase">
                  Original
                </div>
              )}

              {hasImage && eyedropperActive && !showOriginal && (
                <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 bg-white px-4 py-2 text-[13px] font-semibold text-black">
                  Click any neutral surface · Esc to cancel
                </div>
              )}
            </div>

            {/* Minimalist Pure-Black Empty State */}
            {!hasImage && !webglError && (
              <div className="absolute inset-0 flex items-center justify-center bg-black p-8">
                <div className="flex w-full max-w-[400px] flex-col items-center text-center">
                  <div className="mb-6 flex h-16 w-16 items-center justify-center border border-white/25 bg-black">
                    <ImagePlus className="h-7 w-7 text-white" strokeWidth={1.5} />
                  </div>

                  <h1 className="text-[22px] font-medium text-white">Open a photo</h1>
                  <p className="mt-2.5 max-w-[300px] text-[14px] leading-relaxed text-white/50">
                    Real-time film emulation and darkroom grading, 100% local.
                  </p>

                  <div className="mt-8 flex w-full flex-col gap-3 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex h-13 flex-1 items-center justify-center gap-2 bg-white px-5 text-[14px] font-semibold text-black transition-opacity hover:opacity-90"
                    >
                      <span>Choose Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadSample}
                      className="flex h-13 flex-1 items-center justify-center gap-2 border border-white/30 bg-black px-5 text-[14px] font-semibold text-white transition-colors hover:border-white"
                    >
                      <Sparkles className="h-4 w-4" strokeWidth={1.7} />
                      <span>Try Sample</span>
                    </button>
                  </div>

                  <div className="mt-7 flex items-center gap-3 text-[12px] text-white/35">
                    <span>Drop image</span>
                    <span>·</span>
                    <span>Paste ⌘V</span>
                    <span>·</span>
                    <span>.CUBE</span>
                  </div>
                </div>
              </div>
            )}

            {/* Crisp Pure-Black Square Toast */}
            {toast && (
              <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 border border-white/30 bg-black px-4 py-2 text-[13px] font-medium text-white">
                {toast}
              </div>
            )}
          </main>
        </div>

        {/* Right Full-Height Vertical VSCO Studio Panel */}
        {hasImage && (
          <StudioDock
            state={editState}
            focus={focus}
            onFocusChange={handleFocusChange}
            onStateChange={setEditState}
            onScrubberStart={handleScrubberStart}
            onSelectLook={handleSelectSmartLook}
            onSelectFilmStock={handleSelectFilmStock}
            onAutoWb={handleAutoWb}
            eyedropperActive={eyedropperActive}
            onToggleEyedropper={() => setEyedropperActive((v) => !v)}
            onImportLut={handleImportLut}
            onClearLut={handleClearLut}
            lutError={lutError}
            refThumbUrl={refThumbUrl}
            refName={refName}
            refStats={refStats}
            onPickReference={() => refInputRef.current?.click()}
            onDropReference={handleReferenceFile}
            onReapplyReference={handleReapplyReference}
            onClearReference={handleClearReference}
            recipes={recipes}
            selectedRecipeIdx={selectedRecipeIdx}
            onSelectRecipeIdx={setSelectedRecipeIdx}
            onSaveRecipe={handleSaveRecipe}
            onApplyRecipe={handleApplyRecipe}
            onDeleteRecipe={handleDeleteRecipe}
          />
        )}
      </div>
    </div>
  );
}

export default App;
