import { useCallback, useEffect, useRef, useState } from 'react';
import { FILM_STOCKS } from '../engine/filmStocks';
import { analyzeImage, computeWbFromSrgbPatch, sampleSourcePatch } from '../engine/imageAnalysis';
import { loadBakedFilmLut, parseCubeLut, parseHaldClutPng } from '../engine/lutParser';
import { solveRestoreDim } from '../engine/restoreDim';
import { WebGLPhotoEngine } from '../engine/webglEngine';
import { useEditorStore } from '../state/useEditorStore';
import { loadImageFromFile } from '../utils/imageLoader';
import { clamp } from '../utils/math';
import { createSampleTestPhoto } from '../utils/samplePhoto';

export function usePhotoEngine() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WebGLPhotoEngine | null>(null);
  const sourceImageRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const editState = useEditorStore((s) => s.history.present);
  const hasImage = useEditorStore((s) => s.hasImage);
  const showOriginal = useEditorStore((s) => s.showOriginal);
  const contextLost = useEditorStore((s) => s.contextLost);
  const activeFilmLut = useEditorStore((s) => s.activeFilmLut);
  const activeCustomLut = useEditorStore((s) =>
    s.history.present.lutName ? (s.customLuts[s.history.present.lutName] ?? null) : null
  );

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

  // Render frame whenever editState, showOriginal, displaySize, or GPU LUT textures change
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeCustomLut and activeFilmLut trigger redraw after GPU texture upload
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !hasImage || contextLost || displaySize.w === 0 || displaySize.h === 0) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const renderW = Math.round(displaySize.w * dpr);
    const renderH = Math.round(displaySize.h * dpr);

    const raf = requestAnimationFrame(() => {
      engine.render(editState, showOriginal, renderW, renderH);
    });
    return () => cancelAnimationFrame(raf);
  }, [editState, showOriginal, displaySize, hasImage, contextLost, activeCustomLut, activeFilmLut]);

  const mountSourceImage = useCallback(
    (source: HTMLImageElement | HTMLCanvasElement, name: string) => {
      const engine = engineRef.current;
      if (!engine) return null;
      sourceImageRef.current = source;
      engine.setImage(source);
      const stats = analyzeImage(source);
      const solvedDim = solveRestoreDim(source);
      useEditorStore.getState().mountAnalyzedImage(name, stats, solvedDim);
      requestAnimationFrame(() => computeDisplaySize());
      return { stats, solvedDim };
    },
    [computeDisplaySize]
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
      a.href = url;
      a.download = `${base}-${currentEdit.activeLook}.${format === 'png' ? 'png' : 'jpg'}`;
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

  const sampleEyedropperAtClientPoint = useCallback((clientX: number, clientY: number) => {
    const store = useEditorStore.getState();
    if (!store.eyedropperActive || !sourceImageRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const u = (clientX - rect.left) / rect.width;
    const v = (clientY - rect.top) / rect.height;
    const [r, g, b] = sampleSourcePatch(sourceImageRef.current, u, v);
    const { temperature, tint } = computeWbFromSrgbPatch(r, g, b);
    store.applyEyedropperWb(temperature, tint);
  }, []);

  const updateLightPinFromClientPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clamp((clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((clientY - rect.top) / rect.height, 0, 1);
    useEditorStore.getState().updateEditState((prev) => ({
      ...prev,
      lightShape: { ...prev.lightShape, x, y },
    }));
  }, []);

  return {
    canvasRef,
    stageRef,
    displaySize,
    openPhotoFile,
    loadSamplePhoto,
    openReferenceFile,
    importLutFile,
    exportPhoto,
    sampleEyedropperAtClientPoint,
    updateLightPinFromClientPoint,
  };
}
