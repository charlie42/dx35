import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  ImagePlus,
  Pipette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { FineTunePanel } from './components/FineTunePanel';
import { Slider } from './components/Slider';
import {
  buildAdaptiveLook,
  buildMatchReferenceState,
  SMART_LOOKS,
} from './engine/adaptiveLooks';
import {
  analyzeImage,
  computeWbFromSrgbPatch,
  sampleSourcePatch,
} from './engine/imageAnalysis';
import { loadBakedFilmLut, parseCubeLut, parseHaldClutPng } from './engine/lutParser';
import { FILM_STOCKS } from './engine/filmStocks';
import { solveRestoreDim, type DimSolution } from './engine/restoreDim';
import { WebGLPhotoEngine } from './engine/webglEngine';
import {
  cloneEditState,
  createDefaultEditState,
  type EditState,
  type ImageStats,
  type Lut3D,
  type SavedRecipe,
  type SmartLookId,
} from './types/editor';
import { createSampleTestPhoto } from './utils/samplePhoto';

const RECIPES_STORAGE_KEY = 'emulsion_saved_recipes_v1';

function loadStoredRecipes(): SavedRecipe[] {
  try {
    const raw = localStorage.getItem(RECIPES_STORAGE_KEY);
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

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WebGLPhotoEngine | null>(null);
  const sourceImageRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);

  const [hasImage, setHasImage] = useState(false);
  const [imageName, setImageName] = useState<string>('');
  const [imageStats, setImageStats] = useState<ImageStats | null>(null);
  const [dimSolution, setDimSolution] = useState<DimSolution | null>(null);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const [editState, setEditState] = useState<EditState>(() => createDefaultEditState());
  const [history, setHistory] = useState<EditState[]>([]);
  const [showOriginal, setShowOriginal] = useState(false);
  const [fineTuneOpen, setFineTuneOpen] = useState(false);

  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isDraggingStage, setIsDraggingStage] = useState(false);
  const [isDraggingRef, setIsDraggingRef] = useState(false);
  const [draggingShapePin, setDraggingShapePin] = useState(false);

  // Match Reference state
  const [refThumbUrl, setRefThumbUrl] = useState<string | null>(null);
  const [refName, setRefName] = useState<string | null>(null);
  const [refStats, setRefStats] = useState<ImageStats | null>(null);

  // Custom 3D LUT + active baked datasheet film LUT
  const [loadedLut, setLoadedLut] = useState<Lut3D | null>(null);
  const [activeFilmLut, setActiveFilmLut] = useState<Lut3D | null>(null);
  const [lutError, setLutError] = useState<string | null>(null);

  // Saved recipes
  const [recipes, setRecipes] = useState<SavedRecipe[]>(() => loadStoredRecipes());
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const flashToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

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

    const pad = 48;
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

  // Push history helper for discrete actions (look clicks, WB picks, resets)
  const commitState = useCallback((next: EditState) => {
    setEditState((prev) => {
      setHistory((h) => [...h.slice(-24), cloneEditState(prev)]);
      return next;
    });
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

      // Preserve current Smart Look adaptively if user already picked one; else start clean
      setEditState((prev) => {
        if (prev.activeLook !== 'original' && prev.activeLook !== 'custom' && prev.activeLook !== 'reference') {
          return buildAdaptiveLook(prev.activeLook, stats, solvedDim);
        }
        return createDefaultEditState();
      });
      setHistory([]);
      computeDisplaySize();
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
    // Apply Dense Natural right away so user sees the anti-HDR magic immediately
    setEditState(buildAdaptiveLook('dense_natural', stats));
    flashToast('Loaded sample photo with Dense Natural — hold Space to compare');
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
          flashToast(`Matched tone & color from ${file.name}`);
        } else {
          flashToast(`Reference loaded — open a photo to apply it`);
        }
      } catch (err) {
        flashToast(err instanceof Error ? err.message : 'Could not read reference image');
      }
    },
    [imageStats, refThumbUrl, commitState, flashToast]
  );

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
          `Restore Dim · k=${dimSolution.k.toFixed(2)} · ×${dimSolution.b.toFixed(2)} · gains [${dimSolution.gains
            .map((g) => g.toFixed(2))
            .join(', ')}]`
        );
      }
    },
    [imageStats, dimSolution, loadedLut, editState.lutStrength, commitState, flashToast]
  );

  const handleAutoWb = useCallback(() => {
    if (!imageStats) return;
    const nextTemp = Math.max(-0.5, Math.min(0.5, -imageStats.neutralCastTemp * 0.72));
    const nextTint = Math.max(-0.35, Math.min(0.35, -imageStats.neutralCastTint * 0.72));
    commitState({
      ...cloneEditState(editState),
      temperature: nextTemp,
      tint: nextTint,
    });
    flashToast('Conservative Auto WB applied');
  }, [imageStats, editState, commitState, flashToast]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setEditState(last);
      return prev.slice(0, -1);
    });
  }, []);

  const handleReset = useCallback(() => {
    commitState(createDefaultEditState());
    setLoadedLut(null);
    flashToast('Reset to original');
  }, [commitState, flashToast]);

  // Global keyboard shortcuts (Space to compare, Ctrl/Cmd+Z undo, Ctrl/Cmd+V paste image)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

      if (e.code === 'Space' && !isInput && hasImage) {
        e.preventDefault();
        setShowOriginal(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isInput) {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Escape') {
        setEyedropperActive(false);
        setExportMenuOpen(false);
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
  }, [hasImage, handleUndo, handleOpenPhotoFile, flashToast]);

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
        temperature,
        tint,
      });
      setEyedropperActive(false);
      flashToast(`WB neutralized (Temp ${Math.round(temperature * 100)}, Tint ${Math.round(tint * 100)})`);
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
          lutName: parsed.name,
          lutStrength: 0.85,
        });
        flashToast(`Loaded ${parsed.size}³ LUT: ${parsed.name}`);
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
        const base = imageName.replace(/\.[^.]+$/, '') || 'emulsion-edit';
        a.href = url;
        a.download = `${base}-${editState.activeLook}.${format === 'png' ? 'png' : 'jpg'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        flashToast(`Exported full-res ${format.toUpperCase()}`);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : 'Export failed');
      } finally {
        setExporting(false);
      }
    },
    [engineRef, hasImage, editState, imageName, flashToast]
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
      flashToast(`Saved recipe "${name}"`);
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
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0b0b0c] text-[#ecece8]">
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

      {/* Minimalist Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#0e0e10] px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ecece8]" />
            <span className="text-[12px] font-semibold tracking-[0.22em] text-white">
              EMULSION
            </span>
          </div>
          {imageStats && (
            <div className="hidden items-center gap-2 border-l border-white/10 pl-3 font-mono text-[10px] text-[#71717a] sm:flex">
              <span className="max-w-[180px] truncate text-[#a1a1aa]">{imageName}</span>
              <span>·</span>
              <span>
                {imageStats.width}×{imageStats.height}
              </span>
              <span>·</span>
              <span title="Source median brightness (low-key editorial is 25-40%)">
                Key {Math.round(imageStats.p50 * 100)}%
              </span>
              {imageStats.hdrFlatness > 0.45 && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-300/90">
                  Flat HDR detected
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-[#d4d4d8] transition-colors hover:border-white/25 hover:text-white"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Open</span>
          </button>

          {hasImage && (
            <>
              <button
                type="button"
                onClick={() => setEyedropperActive((v) => !v)}
                title="1-Click White Balance Eyedropper (click any white/neutral surface)"
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  eyedropperActive
                    ? 'border-white bg-white text-black'
                    : 'border-white/10 bg-white/[0.04] text-[#d4d4d8] hover:border-white/25 hover:text-white'
                }`}
              >
                <Pipette className="h-3.5 w-3.5" />
                <span className="hidden md:inline">WB Pick</span>
              </button>

              <button
                type="button"
                onPointerDown={() => setShowOriginal(true)}
                onPointerUp={() => setShowOriginal(false)}
                onPointerLeave={() => setShowOriginal(false)}
                title="Hold (or hold Spacebar) to compare with original"
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  showOriginal
                    ? 'border-white bg-white text-black'
                    : 'border-white/10 bg-white/[0.04] text-[#d4d4d8] hover:border-white/25 hover:text-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Compare</span>
              </button>

              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length === 0}
                title="Undo (Ctrl+Z)"
                className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-[#a1a1aa] transition-colors hover:text-white disabled:opacity-30"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={handleReset}
                title="Reset all edits"
                className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-[#a1a1aa] transition-colors hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              {/* Export dropdown */}
              <div className="relative ml-1">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setExportMenuOpen((v) => !v)}
                  className="flex items-center gap-1.5 rounded-md bg-[#ecece8] px-3 py-1.5 text-[11px] font-semibold text-[#0b0b0c] transition-colors hover:bg-white disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{exporting ? 'Exporting…' : 'Export'}</span>
                </button>
                {exportMenuOpen && (
                  <div className="absolute right-0 top-full z-40 mt-1.5 w-44 rounded-md border border-white/15 bg-[#161618] p-1 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => handleExport('jpeg')}
                      className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-[11px] text-[#e4e4e7] hover:bg-white/10"
                    >
                      <span>JPEG High (96%)</span>
                      <span className="font-mono text-[9px] text-[#71717a]">.jpg</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('png')}
                      className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-[11px] text-[#e4e4e7] hover:bg-white/10"
                    >
                      <span>Lossless PNG</span>
                      <span className="font-mono text-[9px] text-[#71717a]">.png</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left / Center Canvas Stage */}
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
          className={`relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-[#0b0b0c] transition-colors ${
            isDraggingStage ? 'bg-[#141418]' : ''
          }`}
        >
          {webglError && (
            <div className="max-w-md rounded-lg border border-red-500/30 bg-red-950/30 p-5 text-center text-xs text-red-200">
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
              className={`block shadow-[0_24px_80px_rgba(0,0,0,0.75)] ${
                eyedropperActive ? 'cursor-crosshair' : 'cursor-default'
              }`}
            />

            {/* Interactive Light Shaping pin overlay */}
            {hasImage && editState.lightShape.enabled && !showOriginal && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingShapePin(true);
                }}
                title="Drag to reposition light/shadow shaping"
                style={{
                  left: `${editState.lightShape.x * 100}%`,
                  top: `${editState.lightShape.y * 100}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full border border-white/80 bg-black/50 backdrop-blur-sm">
                  <div className="h-1.5 w-1.5 rounded-full bg-white" />
                </div>
              </div>
            )}

            {/* Original / Eyedropper HUD badge */}
            {hasImage && showOriginal && (
              <div className="pointer-events-none absolute left-3 top-3 rounded bg-black/75 px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-white backdrop-blur">
                Original
              </div>
            )}
            {hasImage && eyedropperActive && !showOriginal && (
              <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-white/20 bg-black/80 px-3 py-1 text-[11px] text-white backdrop-blur">
                Click any white or neutral surface to balance color (Esc to cancel)
              </div>
            )}
          </div>

          {/* Empty state landing dropzone */}
          {!hasImage && !webglError && (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div
                className={`flex w-full max-w-md flex-col items-center rounded-xl border border-dashed p-10 text-center transition-colors ${
                  isDraggingStage
                    ? 'border-white/50 bg-white/[0.05]'
                    : 'border-white/15 bg-white/[0.02]'
                }`}
              >
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]">
                  <ImagePlus className="h-5 w-5 text-[#d4d4d8]" />
                </div>
                <h1 className="text-[15px] font-medium tracking-wide text-white">
                  Drop a photo to start editing
                </h1>
                <p className="mt-1.5 max-w-xs text-[12px] leading-relaxed text-[#71717a]">
                  Real-time WebGL2 film emulation, subtractive color density, and 1-click adaptive
                  looks. 100% local in your browser.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-md bg-[#ecece8] px-4 py-2 text-[12px] font-semibold text-[#0b0b0c] transition-colors hover:bg-white"
                  >
                    Choose Photo
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="flex items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3.5 py-2 text-[12px] font-medium text-[#d4d4d8] transition-colors hover:border-white/30 hover:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Try Sample Photo
                  </button>
                </div>
                <p className="mt-5 font-mono text-[10px] text-[#52525b]">
                  Also supports Ctrl+V paste & .cube 3D LUT drop
                </p>
              </div>
            </div>
          )}

          {/* Subtle Toast */}
          {toast && (
            <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-[#18181b]/95 px-3.5 py-1.5 text-[11px] text-[#f4f4f0] shadow-xl backdrop-blur">
              {toast}
            </div>
          )}
        </main>

        {/* Right Sidebar: 1-2 Click Primary Workflow + Collapsible Fine-Tune */}
        <aside className="flex w-[340px] shrink-0 flex-col border-l border-white/[0.07] bg-[#111113]">
          <div className="flex-1 overflow-y-auto px-4 py-4">
            {/* CLICK 1: Adaptive Smart Looks */}
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8e8e93]">
                  1 · Adaptive Looks
                </span>
                <span className="font-mono text-[9px] text-[#52525b]">AUTO-TUNED</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {SMART_LOOKS.map((look) => {
                  const isActive = editState.activeLook === look.id;
                  return (
                    <button
                      key={look.id}
                      type="button"
                      disabled={!hasImage}
                      onClick={() => handleSelectSmartLook(look.id)}
                      title={look.subtitle}
                      className={`group flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-all disabled:opacity-40 ${
                        isActive
                          ? 'border-white/50 bg-white/[0.10] text-white'
                          : 'border-white/[0.06] bg-white/[0.02] text-[#a1a1aa] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[9px] font-bold text-white shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${look.swatch[0]} 0%, ${look.swatch[1]} 100%)`,
                        }}
                      >
                        {look.code}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium leading-tight">
                          {look.name}
                        </div>
                        <div className="truncate text-[9px] text-[#636366] group-hover:text-[#8e8e93]">
                          {look.adaptive ? 'Adaptive' : 'Reset'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* CLICK 2: Master Quick Controls */}
            <section className="mt-4 border-t border-white/[0.07] pt-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8e8e93]">
                  2 · Quick Adjust
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!hasImage}
                    onClick={handleAutoWb}
                    title="Conservatively remove muddy color cast"
                    className="flex items-center gap-1 rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-[#a1a1aa] hover:border-white/25 hover:text-white disabled:opacity-35"
                  >
                    <Wand2 className="h-2.5 w-2.5" />
                    Auto WB
                  </button>
                  <button
                    type="button"
                    disabled={!hasImage}
                    onClick={() => setEyedropperActive((v) => !v)}
                    title="Click a white/neutral area on the photo"
                    className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] transition-colors disabled:opacity-35 ${
                      eyedropperActive
                        ? 'border-white bg-white text-black'
                        : 'border-white/10 bg-white/[0.03] text-[#a1a1aa] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <Pipette className="h-2.5 w-2.5" />
                    Pick
                  </button>
                </div>
              </div>

              <div className={hasImage ? '' : 'pointer-events-none opacity-40'}>
                <Slider
                  label="Look Strength"
                  value={editState.lookStrength}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={1}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(lookStrength) => setEditState((p) => ({ ...p, lookStrength }))}
                />
                <Slider
                  label="Exposure"
                  value={editState.exposure}
                  min={-2.5}
                  max={2.5}
                  step={0.02}
                  defaultValue={0}
                  format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
                  onChange={(exposure) => setEditState((p) => ({ ...p, exposure }))}
                />
                <Slider
                  label="Color Density"
                  hint="Subtractive film dye richness (not neon saturation)"
                  value={editState.density}
                  min={-1}
                  max={1}
                  step={0.01}
                  defaultValue={0}
                  onChange={(density) => setEditState((p) => ({ ...p, density }))}
                />
              </div>
            </section>

            {/* BONUS 1-CLICK: Match Reference Look */}
            <section className="mt-4 border-t border-white/[0.07] pt-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8e8e93]">
                  Match Reference Look
                </span>
                {refStats && (
                  <button
                    type="button"
                    onClick={() => {
                      if (refThumbUrl) URL.revokeObjectURL(refThumbUrl);
                      setRefThumbUrl(null);
                      setRefName(null);
                      setRefStats(null);
                    }}
                    className="text-[#636366] hover:text-white"
                    title="Clear reference"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingRef(true);
                }}
                onDragLeave={() => setIsDraggingRef(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingRef(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith('image/')) {
                    handleReferenceFile(file);
                  }
                }}
                onClick={() => refInputRef.current?.click()}
                className={`flex cursor-pointer items-center gap-3 rounded-lg border border-dashed p-2.5 transition-colors ${
                  isDraggingRef
                    ? 'border-white/50 bg-white/[0.08]'
                    : editState.activeLook === 'reference'
                    ? 'border-white/40 bg-white/[0.06]'
                    : 'border-white/15 bg-white/[0.02] hover:border-white/30'
                }`}
              >
                {refThumbUrl && refStats ? (
                  <>
                    <img
                      src={refThumbUrl}
                      alt="Reference"
                      className="h-11 w-11 shrink-0 rounded object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium text-white">
                        {refName}
                      </div>
                      <div className="mt-0.5 font-mono text-[9px] text-[#8e8e93]">
                        Key {Math.round(refStats.p50 * 100)}% · Ceil{' '}
                        {Math.round(refStats.p99 * 100)}% · Floor{' '}
                        {Math.round(refStats.p01 * 100)}%
                      </div>
                      {hasImage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (imageStats && refStats) {
                              commitState(buildMatchReferenceState(imageStats, refStats));
                              flashToast('Re-applied reference look');
                            }
                          }}
                          className="mt-1 text-[10px] font-medium text-[#d4d4d8] underline decoration-white/30 hover:text-white"
                        >
                          Re-apply match
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex w-full items-center gap-2.5 py-0.5 text-[#8e8e93]">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#a1a1aa]" />
                    <div className="text-[11px] leading-snug">
                      <span className="font-medium text-[#d4d4d8]">Drop a favorite pic</span> (e.g.
                      from <span className="font-mono text-[10px]">/edits</span>) to transfer its
                      tone curve, ceiling & color split
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Collapsible Fine-Tune Drawer */}
            <section className="mt-4">
              <button
                type="button"
                onClick={() => setFineTuneOpen((v) => !v)}
                className="flex w-full items-center justify-between rounded-md border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[11px] font-medium text-[#d4d4d8] transition-colors hover:border-white/20 hover:text-white"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#8e8e93]" />
                  Fine-Tune Studio
                </span>
                {fineTuneOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[#71717a]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[#71717a]" />
                )}
              </button>

              {fineTuneOpen && (
                <div className={`mt-2 ${hasImage ? '' : 'pointer-events-none opacity-40'}`}>
                  <FineTunePanel
                    state={editState}
                    onChange={(updater) =>
                      setEditState((prev) => ({
                        ...updater(prev),
                        activeLook: prev.activeLook === 'original' ? 'custom' : prev.activeLook,
                      }))
                    }
                    onImportLut={handleImportLut}
                    onClearLut={handleClearLut}
                    lutError={lutError}
                    recipes={recipes}
                    onSaveRecipe={handleSaveRecipe}
                    onApplyRecipe={handleApplyRecipe}
                    onDeleteRecipe={handleDeleteRecipe}
                  />
                </div>
              )}
            </section>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;
