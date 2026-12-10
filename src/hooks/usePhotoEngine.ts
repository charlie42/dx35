import { useCallback, useEffect, useRef, useState } from 'react';
import { EDITORIAL_LOOK_IDS } from '../config/controls';
import { buildAdaptiveLook } from '../engine/adaptiveLooks';
import { FILM_STOCK_LIST, FILM_STOCKS, getFilmStockPhysicsDefaults } from '../engine/filmStocks';
import { solveClassicalAutoPerspective } from '../engine/geometry/classicalAuto';
import {
  clearGeoCalibCache,
  isGeoCalibCached,
  solveGeoCalibAutoPerspective,
} from '../engine/geometry/geocalibRuntime';
import { extractOrientedGrayBuffer, type GrayImageBuffer } from '../engine/geometry/imageBuffer';
import {
  getOrientedDimensions,
  getOutputDimensions,
  outputToRawUv,
} from '../engine/geometry/transform';
import { analyzeImage, computeWbFromSrgbPatch, sampleSourcePatch } from '../engine/imageAnalysis';
import { loadBakedFilmLut, parseCubeLut, parseHaldClutPng } from '../engine/lutParser';
import { type DimSolution, solveRestoreDim } from '../engine/restoreDim';
import { WebGLPhotoEngine } from '../engine/webglEngine';
import { useEditorStore } from '../state/useEditorStore';
import {
  type AutoPerspectiveMode,
  cloneGeometryState,
  createDefaultEditState,
  focalNormTo35mmEq,
  type ImageStats,
} from '../types/editor';
import { loadImageFromFile } from '../utils/imageLoader';
import { clamp } from '../utils/math';
import { createSampleTestPhoto } from '../utils/samplePhoto';

export function usePhotoEngine(zoom = 1) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WebGLPhotoEngine | null>(null);
  const sourceImageRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const grayCacheRef = useRef<{ key: string; buffer: GrayImageBuffer } | null>(null);
  const autoRunIdRef = useRef(0);
  const autoAbortRef = useRef<AbortController | null>(null);
  const thumbGenIdRef = useRef(0);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [imageSize, setImageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const editState = useEditorStore((s) => s.history.present);
  const studioMode = useEditorStore((s) => s.focus.mode);
  const hasImage = useEditorStore((s) => s.hasImage);
  const showOriginal = useEditorStore((s) => s.showOriginal);
  const splitCompare = useEditorStore((s) => s.splitCompare);
  const splitPosition = useEditorStore((s) => s.splitPosition);
  const contextLost = useEditorStore((s) => s.contextLost);
  const activeFilmLut = useEditorStore((s) => s.activeFilmLut);
  const activeCustomLut = useEditorStore((s) =>
    s.history.present.lutName ? (s.customLuts[s.history.present.lutName] ?? null) : null
  );

  const isCropMode = studioMode === 'crop';
  const orientedDims = getOrientedDimensions(
    imageSize.w || 1,
    imageSize.h || 1,
    editState.geometry.rotate90
  );
  const outputDims = getOutputDimensions(
    imageSize.w || 1,
    imageSize.h || 1,
    editState.geometry,
    true
  );
  const outputImageSize =
    imageSize.w > 0 ? { w: outputDims.width, h: outputDims.height } : imageSize;
  const orientedImageSize =
    imageSize.w > 0 ? { w: orientedDims.width, h: orientedDims.height } : imageSize;

  // Check once on mount whether GeoCalib AI model is already cached in IndexedDB
  useEffect(() => {
    void isGeoCalibCached().then((cached) => {
      const store = useEditorStore.getState();
      if (store.aiModelStatus.state === 'idle') {
        store.setAiModelStatus({ state: 'idle', cached });
      }
    });
  }, []);

  // Initialize WebGL2 engine once canvas mounts (with context-loss recovery)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const engine = new WebGLPhotoEngine(canvas, {
        onContextLost: () => {
          const store = useEditorStore.getState();
          store.setContextLost(true);
          store.flashToast('Graphics context paused — waiting to restore…');
        },
        onContextRestored: () => {
          const store = useEditorStore.getState();
          store.setContextLost(false);
          store.flashToast('Graphics context restored');
        },
      });
      engineRef.current = engine;
      return () => {
        thumbGenIdRef.current++;
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      useEditorStore
        .getState()
        .setWebglError(err instanceof Error ? err.message : 'Failed to initialize WebGL2');
    }
  }, []);

  // Revoke any active reference thumbnail object URL on unmount
  useEffect(() => {
    return () => {
      const url = useEditorStore.getState().refThumbUrl;
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  // Recompute fitted canvas dimensions whenever stage, image, orientation, or crop changes
  const computeDisplaySize = useCallback(() => {
    const stage = stageRef.current;
    const src = sourceImageRef.current;
    if (!stage || !src) return;

    const store = useEditorStore.getState();
    const geo = store.history.present.geometry;
    const applyCrop = store.focus.mode !== 'crop';
    const dims = getOutputDimensions(src.width, src.height, geo, applyCrop);

    const pad = 40;
    const availW = Math.max(120, stage.clientWidth - pad);
    const availH = Math.max(120, stage.clientHeight - pad);
    const scale = Math.min(availW / dims.width, availH / dims.height, 1.5);
    setDisplaySize({
      w: Math.max(1, Math.round(dims.width * scale)),
      h: Math.max(1, Math.round(dims.height * scale)),
    });
  }, []);

  // Re-fit stage whenever crop mode, quarter-turn rotation, or crop dimensions change
  // biome-ignore lint/correctness/useExhaustiveDependencies: recompute display aspect on crop/orientation change
  useEffect(() => {
    computeDisplaySize();
  }, [
    computeDisplaySize,
    isCropMode,
    editState.geometry.rotate90,
    editState.geometry.crop.w,
    editState.geometry.crop.h,
  ]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => computeDisplaySize());
    ro.observe(stage);
    return () => ro.disconnect();
  }, [computeDisplaySize]);

  // Sync custom LUT into WebGL engine whenever active custom LUT changes
  useEffect(() => {
    engineRef.current?.setLut(activeCustomLut);
  }, [activeCustomLut]);

  // Load & upload baked 33^3 datasheet LUT whenever filmStock changes
  useEffect(() => {
    let cancelled = false;
    const stock = FILM_STOCKS[editState.filmStock];
    if (!stock.hasBakedLut) {
      engineRef.current?.setFilmLut(null, null);
      useEditorStore.getState().setActiveFilmLut(null);
      return;
    }
    loadBakedFilmLut(stock.id)
      .then((lut) => {
        if (cancelled) return;
        engineRef.current?.setFilmLut(lut, stock.id);
        useEditorStore.getState().setActiveFilmLut({ stockId: stock.id, lut });
      })
      .catch((err) => {
        if (!cancelled) {
          engineRef.current?.setFilmLut(null, null);
          const store = useEditorStore.getState();
          store.setActiveFilmLut(null);
          store.flashToast(err instanceof Error ? err.message : 'Failed to load film LUT');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [editState.filmStock]);

  // Render frame whenever editState, compare mode, zoom, displaySize, or GPU LUT textures change
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeCustomLut and activeFilmLut trigger redraw after GPU texture upload
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !hasImage || contextLost || displaySize.w === 0 || displaySize.h === 0) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const baseW = Math.round(displaySize.w * dpr);
    const baseH = Math.round(displaySize.h * dpr);
    const maxDim = Math.min(engine.getMaxRenderDim(), 4096);
    const desiredScale = Math.max(1, zoom);
    const activeDims = isCropMode ? orientedImageSize : outputImageSize;
    const srcW = Math.max(baseW, activeDims.w || baseW);
    const srcH = Math.max(baseH, activeDims.h || baseH);

    // Scale backing buffer cleanly with zoom (up to active dimensions / GPU cap) for razor-sharp 1:1 grain
    const cappedW = Math.min(Math.round(baseW * desiredScale), srcW, maxDim);
    const cappedH = Math.min(Math.round(baseH * desiredScale), srcH, maxDim);
    const aspectScale = Math.min(cappedW / Math.max(baseW, 1), cappedH / Math.max(baseH, 1));
    const renderW = Math.max(1, Math.round(baseW * aspectScale));
    const renderH = Math.max(1, Math.round(baseH * aspectScale));

    const splitX = splitCompare && !showOriginal && !isCropMode ? splitPosition : -1;
    const applyCrop = !isCropMode;
    const showUnwarpedOriginal = isCropMode;

    const raf = requestAnimationFrame(() => {
      engine.render(
        editState,
        showOriginal,
        renderW,
        renderH,
        splitX,
        applyCrop,
        showUnwarpedOriginal
      );
    });
    return () => cancelAnimationFrame(raf);
  }, [
    editState,
    isCropMode,
    showOriginal,
    splitCompare,
    splitPosition,
    displaySize,
    orientedImageSize,
    outputImageSize,
    zoom,
    hasImage,
    contextLost,
    activeCustomLut,
    activeFilmLut,
  ]);

  // Generate live photo thumbnails for all Film Stocks & Editorial Looks in idle batches
  // (also pre-warms the baked LUT cache so switching stocks is instant)
  const generatePresetThumbnails = useCallback((stats: ImageStats, solvedDim: DimSolution) => {
    const genId = ++thumbGenIdRef.current;
    const yieldFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    void (async () => {
      await yieldFrame();
      if (thumbGenIdRef.current !== genId) return;

      const batch: Record<string, string> = {};
      const flush = () => {
        if (Object.keys(batch).length === 0 || thumbGenIdRef.current !== genId) return;
        useEditorStore.getState().setPresetThumbnails({ ...batch });
        for (const k of Object.keys(batch)) delete batch[k];
      };

      // 1. Editorial looks (instant, no LUT fetch needed except film-backed looks)
      for (const lookId of EDITORIAL_LOOK_IDS) {
        if (thumbGenIdRef.current !== genId) return;
        const engine = engineRef.current;
        if (!engine) return;
        const lookState = buildAdaptiveLook(lookId, stats, solvedDim);
        const stock = FILM_STOCKS[lookState.filmStock];
        const lut = stock.hasBakedLut ? await loadBakedFilmLut(stock.id).catch(() => null) : null;
        if (thumbGenIdRef.current !== genId) return;
        const url = engine.renderThumbnailDataUrl(lookState, lut, 152);
        if (url) batch[`look:${lookId}`] = url;
        if (Object.keys(batch).length >= 3) {
          flush();
          await yieldFrame();
        }
      }
      flush();

      // 2. 35mm Film stocks (loads & caches each 33^3 .bin LUT)
      for (const stock of FILM_STOCK_LIST) {
        if (thumbGenIdRef.current !== genId) return;
        const engine = engineRef.current;
        if (!engine) return;
        const state = createDefaultEditState();
        state.filmStock = stock.id;
        const strength = stock.id === 'none' ? 0 : stock.isBW ? 1.0 : 0.85;
        state.filmStrength = strength;
        const phys = getFilmStockPhysicsDefaults(stock.id, strength);
        state.grain = phys.grain;
        state.grainSize = phys.grainSize;
        state.grainClump = phys.grainClump;
        state.halation = phys.halation;
        state.emulsionSoftness = phys.emulsionSoftness;
        state.colorPurity = phys.colorPurity;

        const lut = stock.hasBakedLut ? await loadBakedFilmLut(stock.id).catch(() => null) : null;
        if (thumbGenIdRef.current !== genId) return;
        const url = engine.renderThumbnailDataUrl(state, lut, 152);
        if (url) batch[`film:${stock.id}`] = url;
        if (Object.keys(batch).length >= 3) {
          flush();
          await yieldFrame();
        }
      }
      flush();
    })();
  }, []);

  const mountSourceImage = useCallback(
    (source: HTMLImageElement | HTMLCanvasElement, name: string) => {
      const engine = engineRef.current;
      if (!engine) return null;
      sourceImageRef.current = source;
      grayCacheRef.current = null;
      autoRunIdRef.current++;
      autoAbortRef.current?.abort();
      autoAbortRef.current = null;
      useEditorStore.getState().setAutoPerspectiveMode(null);
      engine.setImage(source);
      setImageSize({ w: source.width, h: source.height });
      const stats = analyzeImage(source);
      const solvedDim = solveRestoreDim(source);
      useEditorStore.getState().mountAnalyzedImage(name, stats, solvedDim);
      requestAnimationFrame(() => computeDisplaySize());
      generatePresetThumbnails(stats, solvedDim);
      return { stats, solvedDim };
    },
    [computeDisplaySize, generatePresetThumbnails]
  );

  const openPhotoFile = useCallback(
    async (file: File): Promise<boolean> => {
      try {
        const img = await loadImageFromFile(file);
        return mountSourceImage(img, file.name) !== null;
      } catch (err) {
        useEditorStore
          .getState()
          .flashToast(err instanceof Error ? err.message : 'Failed to load photo');
        return false;
      }
    },
    [mountSourceImage]
  );

  const loadSamplePhoto = useCallback(() => {
    const sample = createSampleTestPhoto();
    const mounted = mountSourceImage(sample, 'sample-courtyard.png');
    if (!mounted) return;
    useEditorStore.getState().applySampleLook(mounted.stats, mounted.solvedDim);
  }, [mountSourceImage]);

  const openReferenceFile = useCallback(async (file: File) => {
    try {
      const img = await loadImageFromFile(file);
      const rStats = analyzeImage(img);
      const thumbUrl = URL.createObjectURL(file);
      useEditorStore.getState().setReferencePhoto(thumbUrl, file.name, rStats);
    } catch (err) {
      useEditorStore
        .getState()
        .flashToast(err instanceof Error ? err.message : 'Could not read reference image');
    }
  }, []);

  const importLutFile = useCallback(async (file: File) => {
    try {
      const parsed = file.name.toLowerCase().endsWith('.png')
        ? await parseHaldClutPng(file)
        : parseCubeLut(await file.text(), file.name.replace(/\.cube$/i, ''));
      useEditorStore.getState().registerCustomLut(parsed);
    } catch (err) {
      useEditorStore
        .getState()
        .setLutError(err instanceof Error ? err.message : 'Invalid LUT file');
    }
  }, []);

  const exportPhoto = useCallback(async (format: 'jpeg' | 'png') => {
    const engine = engineRef.current;
    const store = useEditorStore.getState();
    if (!engine || !store.hasImage) return;

    const currentEdit = store.history.present;
    store.setExporting(true);
    try {
      const stock = FILM_STOCKS[currentEdit.filmStock];
      if (stock.hasBakedLut) {
        const lut = await loadBakedFilmLut(stock.id);
        engine.setFilmLut(lut, stock.id);
      }
      const mime = format === 'png' ? 'image/png' : 'image/jpeg';
      const blob = await engine.exportBlob(currentEdit, mime, 0.96);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const base = store.imageName.replace(/\.[^.]+$/, '') || 'dx35-edit';
      const suffix =
        currentEdit.filmStock !== 'none' ? currentEdit.filmStock : currentEdit.activeLook;
      a.href = url;
      a.download = `${base}-${suffix}.${format === 'png' ? 'png' : 'jpg'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      store.flashToast(`Exported ${format.toUpperCase()}`);
    } catch (err) {
      store.flashToast(err instanceof Error ? err.message : 'Export failed');
    } finally {
      store.setExporting(false);
    }
  }, []);

  const copyPhotoToClipboard = useCallback(async () => {
    const engine = engineRef.current;
    const store = useEditorStore.getState();
    if (!engine || !store.hasImage) return;
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      store.flashToast('Clipboard image copy is not supported in this browser');
      return;
    }

    const currentEdit = store.history.present;
    store.setExporting(true);
    try {
      const stock = FILM_STOCKS[currentEdit.filmStock];
      if (stock.hasBakedLut) {
        const lut = await loadBakedFilmLut(stock.id);
        engine.setFilmLut(lut, stock.id);
      }
      const blob = await engine.exportBlob(currentEdit, 'image/png', 1);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      store.flashToast('Copied image to clipboard');
    } catch (err) {
      store.flashToast(err instanceof Error ? err.message : 'Failed to copy image');
    } finally {
      store.setExporting(false);
    }
  }, []);

  const sampleEyedropperAtClientPoint = useCallback((clientX: number, clientY: number) => {
    const store = useEditorStore.getState();
    const src = sourceImageRef.current;
    const canvas = canvasRef.current;
    if (!store.eyedropperActive || !src || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const outU = (clientX - rect.left) / rect.width;
    const outV = (clientY - rect.top) / rect.height;
    const mapped = outputToRawUv(
      store.history.present.geometry,
      src.width,
      src.height,
      outU,
      outV,
      store.focus.mode !== 'crop'
    );
    if (!mapped) return;
    const [r, g, b] = sampleSourcePatch(src, mapped[0], mapped[1]);
    const { temperature, tint } = computeWbFromSrgbPatch(r, g, b);
    store.applyEyedropperWb(temperature, tint);
  }, []);

  const getOrientedGrayBuffer = useCallback((): GrayImageBuffer | null => {
    const src = sourceImageRef.current;
    if (!src) return null;
    const store = useEditorStore.getState();
    const g = store.history.present.geometry;
    const key = `${store.imageName}:${src.width}x${src.height}:${g.rotate90}:${g.flipH ? 1 : 0}:${g.flipV ? 1 : 0}`;
    if (grayCacheRef.current?.key === key) {
      return grayCacheRef.current.buffer;
    }
    const buffer = extractOrientedGrayBuffer(src, g, 480);
    grayCacheRef.current = { key, buffer };
    return buffer;
  }, []);

  const runAutoPerspective = useCallback(
    async (mode: AutoPerspectiveMode) => {
      const src = sourceImageRef.current;
      const store = useEditorStore.getState();
      if (!src || !store.hasImage || store.autoPerspectiveMode !== null) return;

      const runId = ++autoRunIdRef.current;
      const baseGeo = cloneGeometryState(store.history.present.geometry);
      const enginePref = store.perspectiveEngine;
      const controller = new AbortController();
      autoAbortRef.current = controller;
      store.setAutoPerspectiveMode(mode);

      const isStale = (): boolean => {
        if (autoRunIdRef.current !== runId || sourceImageRef.current !== src) return true;
        const curGeo = useEditorStore.getState().history.present.geometry;
        return (
          curGeo.rotate90 !== baseGeo.rotate90 ||
          curGeo.flipH !== baseGeo.flipH ||
          curGeo.flipV !== baseGeo.flipV
        );
      };

      const applySolution = (
        rotate: number,
        vertical: number,
        horizontal: number,
        focalNorm: number | undefined,
        toastMsg: string
      ) => {
        if (isStale()) return;
        useEditorStore.getState().updateGeometry(
          (prev) => ({
            ...prev,
            rotate,
            vertical,
            horizontal,
            focalNorm: focalNorm ?? prev.focalNorm,
            guidedLines: [],
            hasCustomCrop: false,
          }),
          { commit: true }
        );
        useEditorStore.getState().flashToast(toastMsg);
      };

      const runClassical = (prefix = 'Fast CV') => {
        if (isStale()) return;
        const gray = getOrientedGrayBuffer();
        if (!gray) return;
        const sol = solveClassicalAutoPerspective(
          gray.data,
          gray.width,
          gray.height,
          baseGeo,
          src.width,
          src.height,
          mode
        );
        if (sol.confidence < 0.08 || sol.lineCount < 2) {
          useEditorStore
            .getState()
            .flashToast('No strong straight lines found · Try AI or Guided lines');
          return;
        }
        const parts = [`${prefix} · ${sol.lineCount} lines`];
        if (Math.abs(sol.rotate) >= 0.05) {
          parts.push(`Roll ${sol.rotate > 0 ? '+' : ''}${sol.rotate.toFixed(1)}°`);
        }
        if (Math.abs(sol.vertical) >= 0.05) {
          parts.push(`V ${sol.vertical > 0 ? '+' : ''}${sol.vertical.toFixed(1)}°`);
        }
        if (Math.abs(sol.horizontal) >= 0.05) {
          parts.push(`H ${sol.horizontal > 0 ? '+' : ''}${sol.horizontal.toFixed(1)}°`);
        }
        applySolution(sol.rotate, sol.vertical, sol.horizontal, undefined, parts.join(' · '));
      };

      try {
        if (enginePref === 'classical') {
          runClassical('Fast CV');
          return;
        }

        const { solution, provider } = await solveGeoCalibAutoPerspective(
          src,
          baseGeo,
          mode,
          enginePref === 'hybrid',
          (status) => {
            if (autoRunIdRef.current === runId) {
              useEditorStore.getState().setAiModelStatus(status);
            }
          },
          controller.signal
        );
        if (isStale()) return;

        const tag =
          solution.engine === 'hybrid'
            ? `Hybrid AI (${provider.toUpperCase()})`
            : `GeoCalib AI (${provider.toUpperCase()})`;
        const parts = [tag];
        parts.push(`Roll ${solution.rotate > 0 ? '+' : ''}${solution.rotate.toFixed(1)}°`);
        if (Math.abs(solution.vertical) >= 0.05) {
          parts.push(`V ${solution.vertical > 0 ? '+' : ''}${solution.vertical.toFixed(1)}°`);
        }
        if (Math.abs(solution.horizontal) >= 0.05) {
          parts.push(`H ${solution.horizontal > 0 ? '+' : ''}${solution.horizontal.toFixed(1)}°`);
        }
        if (solution.focalNorm) {
          parts.push(`${focalNormTo35mmEq(solution.focalNorm)}mm`);
        }
        applySolution(
          solution.rotate,
          solution.vertical,
          solution.horizontal,
          solution.focalNorm,
          parts.join(' · ')
        );
      } catch (err) {
        if (isStale() || (err instanceof DOMException && err.name === 'AbortError')) return;
        if (enginePref === 'hybrid') {
          // Graceful offline/CORS fallback in Hybrid mode so Auto always works
          runClassical('Fast CV fallback');
        } else {
          useEditorStore
            .getState()
            .flashToast(err instanceof Error ? err.message : 'GeoCalib AI failed');
        }
      } finally {
        if (autoAbortRef.current === controller) {
          autoAbortRef.current = null;
        }
        if (autoRunIdRef.current === runId) {
          useEditorStore.getState().setAutoPerspectiveMode(null);
        }
      }
    },
    [getOrientedGrayBuffer]
  );

  const clearAiCache = useCallback(async () => {
    await clearGeoCalibCache();
    const store = useEditorStore.getState();
    store.setAiModelStatus({ state: 'idle', cached: false });
    store.flashToast('Cleared cached GeoCalib AI model');
  }, []);

  const updateLightPinFromClientPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const outU = clamp((clientX - rect.left) / rect.width, 0, 1);
    const outV = clamp((clientY - rect.top) / rect.height, 0, 1);
    useEditorStore.getState().updateEditState((prev) => {
      const crop = prev.geometry.crop;
      return {
        ...prev,
        lightShape: {
          ...prev.lightShape,
          x: clamp(crop.x + outU * crop.w, 0, 1),
          y: clamp(crop.y + outV * crop.h, 0, 1),
        },
      };
    });
  }, []);

  return {
    canvasRef,
    stageRef,
    displaySize,
    imageSize: outputImageSize,
    rawImageSize: imageSize,
    orientedImageSize,
    openPhotoFile,
    loadSamplePhoto,
    openReferenceFile,
    importLutFile,
    exportPhoto,
    copyPhotoToClipboard,
    sampleEyedropperAtClientPoint,
    updateLightPinFromClientPoint,
    getOrientedGrayBuffer,
    runAutoPerspective,
    clearAiCache,
  };
}
