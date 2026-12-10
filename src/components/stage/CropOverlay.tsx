import type React from 'react';
import { useRef, useState } from 'react';
import {
  buildGeometryTransform,
  isCropRectValid,
  resolveTargetCropAspect,
} from '../../engine/geometry/transform';
import { useEditorStore } from '../../state/useEditorStore';
import type { CropRect } from '../../types/geometry';
import { clamp } from '../../utils/math';

interface CropOverlayProps {
  displaySize: { w: number; h: number };
  rawImageSize: { w: number; h: number };
  orientedImageSize: { w: number; h: number };
  zoom: number;
  onToggleZoom: (clientX?: number, clientY?: number) => void;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

interface DragSession {
  handle: DragHandle;
  pointerId: number;
  startX: number;
  startY: number;
  startCrop: CropRect;
  uvAspect: number | null; // w/h in normalized UV space if aspect locked
  snapshotPushed: boolean;
}

const MIN_CROP_SPAN = 0.08;

/**
 * Computes an updated CropRect from a drag delta while honoring minimum size,
 * [0, 1] bounds, and optional locked UV aspect ratio.
 */
function computeDraggedCrop(
  start: CropRect,
  handle: DragHandle,
  du: number,
  dv: number,
  uvAspect: number | null
): CropRect {
  if (handle === 'move') {
    return {
      x: clamp(start.x + du, 0, 1 - start.w),
      y: clamp(start.y + dv, 0, 1 - start.h),
      w: start.w,
      h: start.h,
    };
  }

  let x0 = start.x;
  let y0 = start.y;
  let x1 = start.x + start.w;
  let y1 = start.y + start.h;

  const moveL = handle === 'nw' || handle === 'sw' || handle === 'w';
  const moveR = handle === 'ne' || handle === 'se' || handle === 'e';
  const moveT = handle === 'nw' || handle === 'ne' || handle === 'n';
  const moveB = handle === 'sw' || handle === 'se' || handle === 's';

  if (moveL) x0 = clamp(x0 + du, 0, x1 - MIN_CROP_SPAN);
  if (moveR) x1 = clamp(x1 + du, x0 + MIN_CROP_SPAN, 1);
  if (moveT) y0 = clamp(y0 + dv, 0, y1 - MIN_CROP_SPAN);
  if (moveB) y1 = clamp(y1 + dv, y0 + MIN_CROP_SPAN, 1);

  if (uvAspect !== null) {
    const minW = Math.min(1, Math.max(MIN_CROP_SPAN, MIN_CROP_SPAN * uvAspect));
    const minH = minW / uvAspect;
    let w = x1 - x0;
    let h = y1 - y0;

    if (handle === 'n' || handle === 's') {
      const cx = start.x + start.w * 0.5;
      const maxW = Math.min(2 * cx, 2 * (1 - cx));
      const maxH = Math.min(moveT ? y1 : 1 - y0, maxW / uvAspect);
      h = clamp(h, Math.min(minH, maxH), maxH);
      w = h * uvAspect;
      x0 = cx - w * 0.5;
      x1 = cx + w * 0.5;
      if (moveT) y0 = y1 - h;
      else y1 = y0 + h;
    } else if (handle === 'e' || handle === 'w') {
      const cy = start.y + start.h * 0.5;
      const maxH = Math.min(2 * cy, 2 * (1 - cy));
      const maxW = Math.min(moveL ? x1 : 1 - x0, maxH * uvAspect);
      w = clamp(w, Math.min(minW, maxW), maxW);
      h = w / uvAspect;
      y0 = cy - h * 0.5;
      y1 = cy + h * 0.5;
      if (moveL) x0 = x1 - w;
      else x1 = x0 + w;
    } else {
      const anchorX = moveL ? start.x + start.w : start.x;
      const anchorY = moveT ? start.y + start.h : start.y;
      const maxAvailW = moveL ? anchorX : 1 - anchorX;
      const maxAvailH = moveT ? anchorY : 1 - anchorY;
      const maxFitW = Math.min(maxAvailW, maxAvailH * uvAspect);
      const maxFitH = maxFitW / uvAspect;

      if (Math.abs(du) >= Math.abs(dv)) {
        w = clamp(w, Math.min(minW, maxFitW), maxFitW);
        h = w / uvAspect;
      } else {
        h = clamp(h, Math.min(minH, maxFitH), maxFitH);
        w = h * uvAspect;
      }
      x0 = moveL ? anchorX - w : anchorX;
      x1 = moveL ? anchorX : anchorX + w;
      y0 = moveT ? anchorY - h : anchorY;
      y1 = moveT ? anchorY : anchorY + h;
    }

    const finalW = clamp(x1 - x0, 0.02, 1);
    const finalH = clamp(y1 - y0, 0.02, 1);
    return {
      x: clamp(x0, 0, 1 - finalW),
      y: clamp(y0, 0, 1 - finalH),
      w: finalW,
      h: finalH,
    };
  }

  const finalW = clamp(x1 - x0, MIN_CROP_SPAN, 1);
  const finalH = clamp(y1 - y0, MIN_CROP_SPAN, 1);
  return {
    x: clamp(x0, 0, 1 - finalW),
    y: clamp(y0, 0, 1 - finalH),
    w: finalW,
    h: finalH,
  };
}

export const CropOverlay: React.FC<CropOverlayProps> = ({
  displaySize,
  rawImageSize,
  orientedImageSize,
  zoom,
  onToggleZoom,
}) => {
  const geometry = useEditorStore((s) => s.history.present.geometry);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);
  const updateGeometry = useEditorStore((s) => s.updateGeometry);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragSession | null>(null);

  const { crop } = geometry;
  const invScale = 1 / Math.max(zoom, 1);

  const startDrag = (handle: DragHandle, e: React.PointerEvent) => {
    // Allow secondary touch pointers to bubble to CanvasStage for two-finger pinch zoom
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const orientedAspect = orientedImageSize.w / Math.max(orientedImageSize.h, 1);
    const lockedPixelAspect = resolveTargetCropAspect(
      geometry.cropAspect,
      geometry.cropAspectInverted,
      orientedImageSize.w,
      orientedImageSize.h
    );
    const uvAspect = lockedPixelAspect !== null ? lockedPixelAspect / orientedAspect : null;

    dragRef.current = {
      handle,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
      uvAspect,
      snapshotPushed: false,
    };
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const sess = dragRef.current;
    if (!sess || sess.pointerId !== e.pointerId) return;
    e.stopPropagation();

    if (!sess.snapshotPushed) {
      if (Math.hypot(e.clientX - sess.startX, e.clientY - sess.startY) < 1.5) return;
      pushSnapshot();
      sess.snapshotPushed = true;
    }

    const du = (e.clientX - sess.startX) / Math.max(displaySize.w * zoom, 1);
    const dv = (e.clientY - sess.startY) / Math.max(displaySize.h * zoom, 1);
    const candidate = computeDraggedCrop(sess.startCrop, sess.handle, du, dv, sess.uvAspect);

    // If Constrain Crop is enabled, prevent dragging edges out into empty warped black wedges
    if (geometry.constrainCrop && rawImageSize.w > 0 && rawImageSize.h > 0) {
      const t = buildGeometryTransform(geometry, rawImageSize.w, rawImageSize.h);
      if (!isCropRectValid(t, candidate)) {
        // Binary-search along drag ray from previous valid crop to candidate for smooth edge stop
        const prev = useEditorStore.getState().history.present.geometry.crop;
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 8; i++) {
          const mid = 0.5 * (lo + hi);
          const test: CropRect = {
            x: prev.x + (candidate.x - prev.x) * mid,
            y: prev.y + (candidate.y - prev.y) * mid,
            w: prev.w + (candidate.w - prev.w) * mid,
            h: prev.h + (candidate.h - prev.h) * mid,
          };
          if (isCropRectValid(t, test)) lo = mid;
          else hi = mid;
        }
        const safeCrop: CropRect = {
          x: prev.x + (candidate.x - prev.x) * lo,
          y: prev.y + (candidate.y - prev.y) * lo,
          w: prev.w + (candidate.w - prev.w) * lo,
          h: prev.h + (candidate.h - prev.h) * lo,
        };
        updateGeometry((g) => ({ ...g, crop: safeCrop }), { isManualCrop: true });
        return;
      }
    }

    updateGeometry((g) => ({ ...g, crop: candidate }), { isManualCrop: true });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const sess = dragRef.current;
    if (!sess || sess.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    setDragging(false);
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
  };

  const leftPct = crop.x * 100;
  const topPct = crop.y * 100;
  const widthPct = crop.w * 100;
  const heightPct = crop.h * 100;
  const rightPct = (1 - crop.x - crop.w) * 100;
  const bottomPct = (1 - crop.y - crop.h) * 100;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none">
      {/* Darkroom dim scrim outside crop box */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 bg-black/62"
        style={{ height: `${topPct}%` }}
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/62"
        style={{ height: `${Math.max(0, bottomPct)}%` }}
      />
      <div
        className="pointer-events-none absolute left-0 bg-black/62"
        style={{ top: `${topPct}%`, height: `${heightPct}%`, width: `${leftPct}%` }}
      />
      <div
        className="pointer-events-none absolute right-0 bg-black/62"
        style={{ top: `${topPct}%`, height: `${heightPct}%`, width: `${Math.max(0, rightPct)}%` }}
      />

      {/* Interactive Crop Frame */}
      <div
        onPointerDown={(e) => startDrag('move', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onToggleZoom(e.clientX, e.clientY);
        }}
        style={{
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
        }}
        className={`pointer-events-auto absolute touch-none border border-white/85 shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${
          dragging ? 'cursor-grabbing' : 'cursor-move'
        }`}
      >
        {/* Rule-of-Thirds Grid */}
        <div
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
            dragging ? 'opacity-70' : 'opacity-35'
          }`}
        >
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/75" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/75" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/75" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/75" />
        </div>

        {/* 4 Edge Drag Zones */}
        <div
          onPointerDown={(e) => startDrag('n', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute -top-2 right-3 left-3 h-4 cursor-ns-resize touch-none"
        />
        <div
          onPointerDown={(e) => startDrag('s', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute right-3 -bottom-2 left-3 h-4 cursor-ns-resize touch-none"
        />
        <div
          onPointerDown={(e) => startDrag('w', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute top-3 bottom-3 -left-2 w-4 cursor-ew-resize touch-none"
        />
        <div
          onPointerDown={(e) => startDrag('e', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute top-3 -right-2 bottom-3 w-4 cursor-ew-resize touch-none"
        />

        {/* 4 Precision Corner L-Bracket Handles */}
        {(
          [
            {
              id: 'nw' as const,
              pos: '-top-[2px] -left-[2px]',
              cursor: 'cursor-nwse-resize',
              border: 'border-t-[2.5px] border-l-[2.5px]',
            },
            {
              id: 'ne' as const,
              pos: '-top-[2px] -right-[2px]',
              cursor: 'cursor-nesw-resize',
              border: 'border-t-[2.5px] border-r-[2.5px]',
            },
            {
              id: 'sw' as const,
              pos: '-bottom-[2px] -left-[2px]',
              cursor: 'cursor-nesw-resize',
              border: 'border-b-[2.5px] border-l-[2.5px]',
            },
            {
              id: 'se' as const,
              pos: '-bottom-[2px] -right-[2px]',
              cursor: 'cursor-nwse-resize',
              border: 'border-b-[2.5px] border-r-[2.5px]',
            },
          ] as const
        ).map((c) => (
          <div
            key={c.id}
            onPointerDown={(e) => startDrag(c.id, e)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ transform: `scale(${invScale})`, transformOrigin: 'center' }}
            className={`absolute ${c.pos} flex h-6 w-6 items-center justify-center touch-none ${c.cursor}`}
          >
            <span className={`pointer-events-none block h-3.5 w-3.5 border-white ${c.border}`} />
          </div>
        ))}
      </div>
    </div>
  );
};
