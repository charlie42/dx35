import { GripVertical, ZoomIn, ZoomOut } from 'lucide-react';
import type React from 'react';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { type ActiveControlSpec, resolveActiveControl } from '../../config/controls';
import type { GrayImageBuffer } from '../../engine/geometry/imageBuffer';
import { useEditorStore } from '../../state/useEditorStore';
import { clamp } from '../../utils/math';
import { computeDragScrub, computeWheelScrub } from '../../utils/scrubGesture';
import { CropOverlay } from './CropOverlay';
import { EmptyState } from './EmptyState';
import { GuidedOverlay } from './GuidedOverlay';
import { LightShapePin } from './LightShapePin';

interface CanvasStageProps {
  stageRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  displaySize: { w: number; h: number };
  rawImageSize: { w: number; h: number };
  orientedImageSize: { w: number; h: number };
  zoom: number;
  pan: { x: number; y: number };
  onZoomChange: (zoom: number, pan: { x: number; y: number }) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onToggleZoom: (clientX?: number, clientY?: number) => void;
  onChoosePhoto: () => void;
  onLoadSample: () => void;
  onDropImage: (file: File) => void;
  onDropLut: (file: File) => void;
  onCanvasClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onMoveLightPin: (clientX: number, clientY: number) => void;
  getOrientedGrayBuffer: () => GrayImageBuffer | null;
}

const SHORTCUT_ITEMS: { key: string; label: string }[] = [
  { key: 'Scroll / Drag ↕', label: 'Adjust on photo' },
  { key: 'Space', label: 'Original' },
  { key: '\\', label: 'Split' },
  { key: 'Z', label: 'Zoom 2×' },
  { key: '1 · 2 · 3', label: 'Tabs' },
  { key: 'C · G', label: 'Crop / Guides' },
  { key: '← →', label: 'Tools' },
  { key: '⇧', label: 'Fine' },
  { key: 'R', label: 'Reset' },
  { key: '⌘Z', label: 'Undo' },
];

const DRAG_SCRUB_DEADZONE_PX = 6;

function formatControlReadout(control: ActiveControlSpec, value: number): string {
  return control.format
    ? control.format(value)
    : `${value > 0 && control.min < 0 ? '+' : ''}${Math.round(value * 100)}`;
}

function showControlHud(control: ActiveControlSpec, value: number, fineMode = false): void {
  const span = control.max - control.min || 1;
  const pct = clamp(((value - control.min) / span) * 100, 0, 100);
  const defaultPct = clamp(((control.defaultValue - control.min) / span) * 100, 0, 100);
  const baseLabel = control.contextLabel
    ? `${control.contextLabel} · ${control.label}`
    : control.label;
  const hudLabel = fineMode ? `${baseLabel} · Fine` : baseLabel;
  useEditorStore
    .getState()
    .flashScrubHud(hudLabel, formatControlReadout(control, value), pct, defaultPct);
}

interface DirectScrubState {
  pointerId: number;
  startX: number;
  startY: number;
  lastY: number;
  floatVal: number;
  engaged: boolean;
}

interface TouchPinchState {
  startDist: number;
  startZoom: number;
  startPan: { x: number; y: number };
  startMidX: number;
  startMidY: number;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  stageRef,
  canvasRef,
  displaySize,
  rawImageSize,
  orientedImageSize,
  zoom,
  pan,
  onZoomChange,
  onPanChange,
  onToggleZoom,
  onChoosePhoto,
  onLoadSample,
  onDropImage,
  onDropLut,
  onCanvasClick,
  onMoveLightPin,
  getOrientedGrayBuffer,
}) => {
  const [isDraggingStage, setIsDraggingStage] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const scrubRef = useRef<DirectScrubState | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<TouchPinchState | null>(null);
  const didGestureRef = useRef(false);

  // Smooth wheel scrubbing accumulator (resets cleanly on control switch or idle gap)
  const wheelScrubRef = useRef<{ key: string; floatVal: number; ts: number }>({
    key: '',
    floatVal: 0,
    ts: 0,
  });

  const hasImage = useEditorStore((s) => s.hasImage);
  const webglError = useEditorStore((s) => s.webglError);
  const contextLost = useEditorStore((s) => s.contextLost);
  const showOriginal = useEditorStore((s) => s.showOriginal);
  const splitCompare = useEditorStore((s) => s.splitCompare);
  const splitPosition = useEditorStore((s) => s.splitPosition);
  const eyedropperActive = useEditorStore((s) => s.eyedropperActive);
  const studioMode = useEditorStore((s) => s.focus.mode);
  const guidedMode = useEditorStore((s) => s.guidedMode);
  const guidedCount = useEditorStore((s) => s.history.present.geometry.guidedLines.length);
  const lightEnabled = useEditorStore((s) => s.history.present.lightShape.enabled);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const hintsPinned = useEditorStore((s) => s.hintsPinned);
  const toast = useEditorStore((s) => s.toast);
  const scrubHud = useEditorStore((s) => s.scrubHud);
  const toggleHintsPinned = useEditorStore((s) => s.toggleHintsPinned);
  const setSplitPosition = useEditorStore((s) => s.setSplitPosition);

  const clampPan = useCallback(
    (px: number, py: number, targetZoom: number) => {
      if (targetZoom <= 1.001) return { x: 0, y: 0 };
      const stage = stageRef.current;
      const stageW = stage?.clientWidth ?? displaySize.w;
      const stageH = stage?.clientHeight ?? displaySize.h;
      const maxX = Math.max(0, (displaySize.w * targetZoom - stageW) / 2 + 48);
      const maxY = Math.max(0, (displaySize.h * targetZoom - stageH) / 2 + 48);
      return {
        x: clamp(px, -maxX, maxX),
        y: clamp(py, -maxY, maxY),
      };
    },
    [displaySize.h, displaySize.w, stageRef]
  );

  // Re-clamp pan cleanly whenever displaySize changes (e.g. entering/leaving Crop mode while zoomed)
  useEffect(() => {
    if (zoom <= 1.001) return;
    const clamped = clampPan(pan.x, pan.y, zoom);
    if (Math.abs(clamped.x - pan.x) > 0.5 || Math.abs(clamped.y - pan.y) > 0.5) {
      onPanChange(clamped);
    }
  }, [clampPan, onPanChange, pan.x, pan.y, zoom]);
  // - Ctrl/Meta + wheel (incl. trackpad pinch) => smooth zoom around cursor
  // - Vertical scroll / two-finger trackpad scroll => directly adjusts active slider
  const wheelCtxRef = useRef({ zoom, pan, hasImage, clampPan, onZoomChange });
  wheelCtxRef.current = { zoom, pan, hasImage, clampPan, onZoomChange };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      const s = wheelCtxRef.current;
      if (!s.hasImage) return;

      // 1. Pinch / Ctrl+Wheel => Zoom
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0045);
        const nextZoom = clamp(Number((s.zoom * factor).toFixed(3)), 1, 4);
        if (Math.abs(nextZoom - s.zoom) < 0.002) return;
        if (nextZoom <= 1.02) {
          s.onZoomChange(1, { x: 0, y: 0 });
          return;
        }
        const rect = stage.getBoundingClientRect();
        const cx = e.clientX - (rect.left + rect.width / 2);
        const cy = e.clientY - (rect.top + rect.height / 2);
        const ratio = nextZoom / s.zoom;
        const nextPan = s.clampPan(
          cx - (cx - s.pan.x) * ratio,
          cy - (cy - s.pan.y) * ratio,
          nextZoom
        );
        s.onZoomChange(nextZoom, nextPan);
        return;
      }

      // 2. Direct scroll / two-finger trackpad gesture => Scrub active control
      const store = useEditorStore.getState();
      if (store.showOriginal || store.eyedropperActive) return;
      const control = resolveActiveControl(store.history.present, store.focus);
      if (!control) return;

      const controlKey = `${control.contextLabel ?? ''}:${control.label}`;
      const now = Date.now();
      const ws = wheelScrubRef.current;
      const isFreshStream = ws.key !== controlKey || now - ws.ts > 650;
      const baseFloat = isFreshStream ? control.value : ws.floatVal;

      const result = computeWheelScrub(baseFloat, e.deltaY, e.deltaX, e.deltaMode, e.shiftKey, {
        min: control.min,
        max: control.max,
        step: control.step,
        fineStep: control.fineStep,
        defaultValue: control.defaultValue,
      });
      if (!result) return;

      e.preventDefault();
      if (isFreshStream) {
        store.pushSnapshot();
      }
      ws.key = controlKey;
      ws.floatVal = result.nextFloat;
      ws.ts = now;

      store.updateEditState((prev) => control.apply(prev, result.snapped));
      showControlHud(control, result.snapped, e.shiftKey);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [stageRef]);

  // Split-curtain dragging listener
  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMove = (e: PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      setSplitPosition((e.clientX - rect.left) / rect.width);
    };
    const onUp = () => setIsDraggingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDraggingSplit, canvasRef, setSplitPosition]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasImage || eyedropperActive || e.button !== 0) return;
    // Never hijack clicks on floating stage buttons (zoom pill, shortcuts button)
    if ((e.target as HTMLElement | null)?.closest('button')) return;

    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        // Two-finger touch pinch takes over cleanly — cancel single-finger scrub/pan
        scrubRef.current = null;
        panStartRef.current = null;
        setIsScrubbing(false);
        setIsPanning(false);
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchRef.current = {
          startDist: Math.max(dist, 1),
          startZoom: zoom,
          startPan: pan,
          startMidX: (pts[0].x + pts[1].x) / 2,
          startMidY: (pts[0].y + pts[1].y) / 2,
        };
        didGestureRef.current = true;
        return;
      }
      if (activeTouchesRef.current.size > 2) return;
    }

    didGestureRef.current = false;

    // When zoomed in, dragging pans the photo
    if (zoom > 1.001) {
      e.preventDefault();
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // At Fit (1x), single-finger / pointer vertical drag directly scrubs the active control
    const store = useEditorStore.getState();
    if (store.showOriginal) return;
    const control = resolveActiveControl(store.history.present, store.focus);
    if (!control) return;

    scrubRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      floatVal: control.value,
      engaged: false,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // 1. Two-finger touchscreen pinch-to-zoom
    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinchRef.current && activeTouchesRef.current.size === 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const nextZoom = clamp(
          Number((pinchRef.current.startZoom * (dist / pinchRef.current.startDist)).toFixed(3)),
          1,
          4
        );
        if (nextZoom <= 1.02) {
          onZoomChange(1, { x: 0, y: 0 });
        } else {
          const stage = stageRef.current;
          const rect = stage?.getBoundingClientRect();
          const cx = rect ? pinchRef.current.startMidX - (rect.left + rect.width / 2) : 0;
          const cy = rect ? pinchRef.current.startMidY - (rect.top + rect.height / 2) : 0;
          const ratio = nextZoom / pinchRef.current.startZoom;
          const panDx = midX - pinchRef.current.startMidX;
          const panDy = midY - pinchRef.current.startMidY;
          const nextPan = clampPan(
            cx - (cx - pinchRef.current.startPan.x) * ratio + panDx,
            cy - (cy - pinchRef.current.startPan.y) * ratio + panDy,
            nextZoom
          );
          onZoomChange(nextZoom, nextPan);
        }
        return;
      }
    }

    // 2. Zoomed pan
    const panStart = panStartRef.current;
    if (panStart && isPanning) {
      const dx = e.clientX - panStart.x;
      const dy = e.clientY - panStart.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        didGestureRef.current = true;
      }
      onPanChange(clampPan(panStart.panX + dx, panStart.panY + dy, zoom));
      return;
    }

    // 3. Direct vertical finger / pointer scrub at Fit (1x)
    const scrub = scrubRef.current;
    if (!scrub || scrub.pointerId !== e.pointerId) return;

    const totalDx = e.clientX - scrub.startX;
    const totalDy = e.clientY - scrub.startY;
    if (!scrub.engaged) {
      if (Math.hypot(totalDx, totalDy) < DRAG_SCRUB_DEADZONE_PX) return;
      // Require vertical intent so stray horizontal swipes don't accidentally scrub
      if (Math.abs(totalDy) < Math.abs(totalDx) * 0.75) {
        scrubRef.current = null;
        return;
      }
      scrub.engaged = true;
      scrub.lastY = e.clientY;
      didGestureRef.current = true;
      setIsScrubbing(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic events
      }
      useEditorStore.getState().pushSnapshot();
      const store = useEditorStore.getState();
      const engagedControl = resolveActiveControl(store.history.present, store.focus);
      if (engagedControl) {
        showControlHud(engagedControl, engagedControl.value, e.shiftKey);
      }
      return;
    }

    const store = useEditorStore.getState();
    const control = resolveActiveControl(store.history.present, store.focus);
    if (!control) return;

    const dyUp = scrub.lastY - e.clientY;
    scrub.lastY = e.clientY;
    const res = computeDragScrub(scrub.floatVal, dyUp, e.shiftKey, {
      min: control.min,
      max: control.max,
      step: control.step,
      fineStep: control.fineStep,
      defaultValue: control.defaultValue,
    });
    scrub.floatVal = res.nextFloat;
    store.updateEditState((prev) => control.apply(prev, res.snapped));
    showControlHud(control, res.snapped, e.shiftKey);
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        pinchRef.current = null;
      }
    }

    if (scrubRef.current?.pointerId === e.pointerId) {
      scrubRef.current = null;
      setIsScrubbing(false);
    }

    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (eyedropperActive || !hasImage) return;
    onToggleZoom(e.clientX, e.clientY);
  };

  const handleCanvasClickInternal = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (didGestureRef.current) {
      didGestureRef.current = false;
      return;
    }
    onCanvasClick(e);
  };

  const stepZoom = (dir: -1 | 1) => {
    const levels = [1, 1.5, 2, 3, 4];
    let idx = levels.findIndex((z) => z >= zoom - 0.05);
    if (idx === -1) idx = levels.length - 1;
    const nextIdx = clamp(idx + dir, 0, levels.length - 1);
    const nextZoom = levels[nextIdx];
    onZoomChange(nextZoom, clampPan(pan.x, pan.y, nextZoom));
  };

  const isCropMode = studioMode === 'crop';
  const showSplit = hasImage && splitCompare && !showOriginal && !isCropMode;

  return (
    <main
      ref={stageRef}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingStage(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDraggingStage(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingStage(false);
        const file = e.dataTransfer.files?.[0];
        if (file?.type.startsWith('image/')) {
          onDropImage(file);
        } else if (file?.name.toLowerCase().endsWith('.cube')) {
          onDropLut(file);
        }
      }}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
      className={`relative flex min-h-0 min-w-0 flex-1 touch-none items-center justify-center overflow-hidden bg-black ${
        isScrubbing
          ? 'cursor-ns-resize'
          : zoom > 1.001 && !eyedropperActive
            ? isPanning
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : ''
      }`}
    >
      {webglError && (
        <div className="max-w-md border border-white/25 bg-black p-6 text-center text-[14px] text-white/80">
          {webglError}
        </div>
      )}

      {/* Always keep canvas mounted so WebGL2 context stays initialized */}
      <div
        className={`relative will-change-transform ${
          hasImage ? 'opacity-100' : 'pointer-events-none opacity-0'
        } ${isPanning || pinchRef.current ? '' : 'transition-transform duration-150 ease-out'}`}
        style={{
          width: hasImage ? displaySize.w : 1,
          height: hasImage ? displaySize.h : 1,
          transform: hasImage ? `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` : undefined,
          transformOrigin: 'center center',
        }}
      >
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClickInternal}
          onDoubleClick={handleCanvasDoubleClick}
          style={{
            width: hasImage ? displaySize.w : 1,
            height: hasImage ? displaySize.h : 1,
          }}
          className={`block ${
            eyedropperActive
              ? 'cursor-crosshair'
              : isScrubbing
                ? 'cursor-ns-resize'
                : zoom > 1.001
                  ? isPanning
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : 'cursor-default'
          }`}
        />

        {/* Interactive Split-Curtain Divider */}
        {showSplit && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setIsDraggingSplit(true);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSplitPosition(0.5);
            }}
            title="Drag to compare before & after · Double-click to center"
            style={{ left: `${splitPosition * 100}%` }}
            className="absolute inset-y-0 z-20 w-7 -translate-x-1/2 cursor-ew-resize touch-none"
          >
            <div className="pointer-events-none mx-auto h-full w-px bg-white/80 shadow-[0_0_8px_rgba(0,0,0,0.9)]" />
            <div
              style={{ transform: `translate(-50%, -50%) scale(${1 / zoom})` }}
              className="pointer-events-none absolute top-1/2 left-1/2 flex h-8 w-5 items-center justify-center rounded-[2px] border border-white/60 bg-black/80 text-white/90 backdrop-blur-md"
            >
              <GripVertical className="h-3 w-3" strokeWidth={1.75} />
            </div>
          </div>
        )}

        {hasImage && lightEnabled && !showOriginal && !isCropMode && (
          <LightShapePin zoom={zoom} onMovePointer={onMoveLightPin} />
        )}

        {hasImage && isCropMode && !guidedMode && !showOriginal && (
          <CropOverlay
            displaySize={displaySize}
            rawImageSize={rawImageSize}
            orientedImageSize={orientedImageSize}
            zoom={zoom}
            onToggleZoom={onToggleZoom}
          />
        )}

        {hasImage && isCropMode && guidedMode && !showOriginal && (
          <GuidedOverlay
            canvasRef={canvasRef}
            displaySize={displaySize}
            rawImageSize={rawImageSize}
            orientedImageSize={orientedImageSize}
            zoom={zoom}
            getOrientedGrayBuffer={getOrientedGrayBuffer}
          />
        )}

        {hasImage && contextLost && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="rounded-[2px] border border-white/[0.16] bg-black px-4 py-2.5 text-[12.5px] font-medium text-white/85">
              Restoring WebGL2 graphics context…
            </div>
          </div>
        )}
      </div>

      {/* Stage-level status badges (stay stationary even when zoomed/panned) */}
      {hasImage && showOriginal && (
        <div className="pointer-events-none absolute top-3.5 left-3.5 z-30 rounded-[2px] border border-white/30 bg-black/80 px-2.5 py-1 font-mono text-[10px] font-medium tracking-[0.14em] text-[#f5f5f5] uppercase backdrop-blur-md">
          Original
        </div>
      )}

      {showSplit && (
        <>
          <div className="pointer-events-none absolute top-3.5 left-3.5 z-30 rounded-[2px] border border-white/[0.14] bg-black/75 px-2 py-1 font-mono text-[10px] font-medium tracking-[0.14em] text-white/70 uppercase backdrop-blur-md">
            Before
          </div>
          <div className="pointer-events-none absolute top-3.5 right-3.5 z-30 rounded-[2px] border border-white/[0.14] bg-black/75 px-2 py-1 font-mono text-[10px] font-medium tracking-[0.14em] text-[#f5f5f5] uppercase backdrop-blur-md">
            After
          </div>
        </>
      )}

      {/* Floating live scrub HUD with hairline gauge so eyes stay on the photo */}
      {hasImage && scrubHud && !eyedropperActive && !showOriginal && (
        <div className="pointer-events-none absolute top-3.5 left-1/2 z-30 flex min-w-[164px] -translate-x-1/2 flex-col gap-1.5 rounded-[2px] border border-white/[0.14] bg-black/80 px-3 py-2 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono text-[10px] font-medium tracking-[0.1em] text-white/50 uppercase">
              {scrubHud.label}
            </span>
            <span className="font-mono text-[12px] font-medium text-[#f5f5f5] tabular-nums">
              {scrubHud.value}
            </span>
          </div>
          {scrubHud.pct !== undefined && scrubHud.defaultPct !== undefined && (
            <div className="relative h-px w-full bg-white/15">
              <div
                className="absolute inset-y-0 bg-white/90"
                style={{
                  left: `${Math.min(scrubHud.pct, scrubHud.defaultPct)}%`,
                  width: `${Math.abs(scrubHud.pct - scrubHud.defaultPct)}%`,
                }}
              />
              <span
                className="absolute top-1/2 h-1.5 w-px -translate-y-1/2 bg-white/45"
                style={{ left: `${scrubHud.defaultPct}%` }}
              />
              <span
                className="absolute top-1/2 h-2 w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-white"
                style={{ left: `${scrubHud.pct}%` }}
              />
            </div>
          )}
        </div>
      )}

      {hasImage && eyedropperActive && !showOriginal && (
        <div className="pointer-events-none absolute top-3.5 left-1/2 z-30 -translate-x-1/2 rounded-[2px] bg-[#f5f5f5] px-3.5 py-1.5 text-[12px] font-medium text-black shadow-[0_8px_24px_rgba(0,0,0,0.75)]">
          Click any neutral surface · Esc to cancel
        </div>
      )}

      {hasImage && isCropMode && guidedMode && !showOriginal && !eyedropperActive && (
        <div className="pointer-events-none absolute top-3.5 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-[2px] bg-[#f5f5f5] px-3.5 py-1.5 text-[12px] font-medium text-black shadow-[0_8px_24px_rgba(0,0,0,0.75)]">
          {guidedCount < 2
            ? 'Draw 2–4 lines along vertical or horizontal edges · Hold Alt to disable snap'
            : `${guidedCount}/4 guides active · Drag endpoints to refine · Right-click removes · Esc to finish`}
        </div>
      )}

      {/* Full-stage Drag & Drop Overlay */}
      {isDraggingStage && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-[2px] border border-dashed border-white/45 bg-black/85 backdrop-blur-sm">
          <div className="text-center">
            <div className="font-mono text-[12px] font-medium tracking-[0.16em] text-[#f5f5f5] uppercase">
              Drop photo or .CUBE LUT
            </div>
            <div className="mt-1.5 text-[11.5px] text-white/40">
              Processed 100% locally in WebGL2
            </div>
          </div>
        </div>
      )}

      {!hasImage && !webglError && (
        <EmptyState onChoosePhoto={onChoosePhoto} onLoadSample={onLoadSample} />
      )}

      {/* Bottom-left Shortcuts toggle + discoverable darkroom legend when pinned */}
      {hasImage && (
        <div className="absolute bottom-3.5 left-3.5 z-30 flex flex-col items-start gap-2">
          {hintsPinned && (
            <div className="animate-dx-in hidden flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-[2px] border border-white/[0.12] bg-black/85 px-3 py-2 backdrop-blur-md sm:flex">
              {SHORTCUT_ITEMS.map((item) => (
                <div key={item.key} className="flex items-center gap-1.5 text-[11px]">
                  <kbd className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-[2px] border border-white/20 bg-white/[0.04] px-1 font-mono text-[9.5px] font-medium text-white/85">
                    {item.key}
                  </kbd>
                  <span className="text-white/45">{item.label}</span>
                </div>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={toggleHintsPinned}
            title="Toggle shortcuts (press ? or hold Alt/Option)"
            className={`flex h-7 items-center gap-1.5 rounded-[2px] bg-black/70 px-2 text-[11.5px] font-medium backdrop-blur-md transition-colors duration-150 ${
              showHints ? 'text-[#f5f5f5]' : 'text-white/35 hover:text-white/85'
            }`}
          >
            <kbd
              className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[2px] border px-1 font-mono text-[10px] font-medium leading-none transition-colors ${
                showHints
                  ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                  : 'border-white/20 bg-black text-white/60'
              }`}
            >
              ?
            </kbd>
            <span>shortcuts</span>
          </button>
        </div>
      )}

      {/* Bottom-right minimalist Zoom inspection bar */}
      {hasImage && (
        <div className="absolute right-3.5 bottom-3.5 z-30 flex items-center overflow-hidden rounded-[2px] border border-white/[0.1] bg-black/75 backdrop-blur-md">
          <button
            type="button"
            disabled={zoom <= 1.001}
            onClick={() => stepZoom(-1)}
            title="Zoom out"
            aria-label="Zoom out"
            className="flex h-7 w-7 items-center justify-center text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <ZoomOut className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => onToggleZoom()}
            title="Toggle Fit / 2× zoom (Z or double-click photo)"
            className="flex h-7 min-w-[46px] items-center justify-center border-x border-white/[0.09] px-2 font-mono text-[10.5px] font-medium tracking-[0.06em] text-white/65 tabular-nums transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            {zoom <= 1.01 ? 'FIT' : `${zoom.toFixed(1)}×`}
          </button>
          <button
            type="button"
            disabled={zoom >= 3.99}
            onClick={() => stepZoom(1)}
            title="Zoom in"
            aria-label="Zoom in"
            className="flex h-7 w-7 items-center justify-center text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <ZoomIn className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
        </div>
      )}

      {toast && (
        <div className="animate-dx-in pointer-events-none absolute bottom-13 left-1/2 z-30 -translate-x-1/2 rounded-[2px] border border-white/[0.14] bg-black/85 px-3.5 py-1.5 text-[12px] font-medium text-[#f5f5f5] backdrop-blur-md sm:bottom-4">
          {toast}
        </div>
      )}
    </main>
  );
};
