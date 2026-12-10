import type React from 'react';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { inferGuidedOrientation, snapUvToStrongEdge } from '../../engine/geometry/guidedSolver';
import type { GrayImageBuffer } from '../../engine/geometry/imageBuffer';
import {
  buildGeometryTransform,
  type GeometryTransform,
  orientedToRectifiedUv,
  rectifiedToOrientedUv,
} from '../../engine/geometry/transform';
import { useEditorStore } from '../../state/useEditorStore';
import type { GuidedLine } from '../../types/geometry';
import { clamp } from '../../utils/math';

interface GuidedOverlayProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  displaySize: { w: number; h: number };
  rawImageSize: { w: number; h: number };
  orientedImageSize: { w: number; h: number };
  zoom: number;
  getOrientedGrayBuffer: () => GrayImageBuffer | null;
}

interface DraftLine {
  x1: number; // oriented source UV
  y1: number;
  x2: number;
  y2: number;
  orientation: 'vertical' | 'horizontal';
}

interface LoupeState {
  /** Rectified display UV [0..1] where the cursor is pointing */
  rectU: number;
  rectV: number;
}

type ActiveAction =
  | {
      kind: 'new';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startU: number;
      startV: number;
      frozenTransform: GeometryTransform;
    }
  | {
      kind: 'endpoint';
      pointerId: number;
      lineId: string;
      end: '1' | '2';
      startClientX: number;
      startClientY: number;
      moved: boolean;
      frozenTransform: GeometryTransform;
    };

const LOUPE_SIZE_PX = 104;
const LOUPE_MAG = 3.2;

export const GuidedOverlay: React.FC<GuidedOverlayProps> = ({
  canvasRef,
  displaySize,
  rawImageSize,
  orientedImageSize,
  zoom,
  getOrientedGrayBuffer,
}) => {
  const geometry = useEditorStore((s) => s.history.present.geometry);
  const setGuidedLines = useEditorStore((s) => s.setGuidedLines);
  const flashToast = useEditorStore((s) => s.flashToast);

  const [draft, setDraft] = useState<DraftLine | null>(null);
  const [draggingLines, setDraggingLines] = useState<GuidedLine[] | null>(null);
  const [loupe, setLoupe] = useState<LoupeState | null>(null);

  const actionRef = useRef<ActiveAction | null>(null);
  const draggingLinesRef = useRef<GuidedLine[] | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const liveTransform = buildGeometryTransform(geometry, rawImageSize.w || 1, rawImageSize.h || 1);
  const displayTransform = actionRef.current?.frozenTransform ?? liveTransform;

  // Render live 3.2x magnified loupe directly from the WebGL canvas around cursor (zoom-aware)
  useEffect(() => {
    const loupeCanvas = loupeCanvasRef.current;
    const srcCanvas = canvasRef.current;
    if (!loupe || !loupeCanvas || !srcCanvas) return;
    const ctx = loupeCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const targetSize = Math.round(LOUPE_SIZE_PX * dpr);
    if (loupeCanvas.width !== targetSize || loupeCanvas.height !== targetSize) {
      loupeCanvas.width = targetSize;
      loupeCanvas.height = targetSize;
    }

    ctx.clearRect(0, 0, targetSize, targetSize);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, targetSize, targetSize);

    const effectiveZoom = Math.max(zoom, 1);
    const sxCenter = loupe.rectU * srcCanvas.width;
    const syCenter = loupe.rectV * srcCanvas.height;
    const patchW =
      (LOUPE_SIZE_PX / (LOUPE_MAG * effectiveZoom)) *
      (srcCanvas.width / Math.max(displaySize.w, 1));
    const patchH =
      (LOUPE_SIZE_PX / (LOUPE_MAG * effectiveZoom)) *
      (srcCanvas.height / Math.max(displaySize.h, 1));

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      srcCanvas,
      sxCenter - patchW * 0.5,
      syCenter - patchH * 0.5,
      patchW,
      patchH,
      0,
      0,
      targetSize,
      targetSize
    );
  }, [canvasRef, displaySize.h, displaySize.w, loupe, zoom]);

  /** Convert client pointer position to rectified UV and snapped oriented source UV using `t`. */
  const clientToCoords = useCallback(
    (
      clientX: number,
      clientY: number,
      disableSnap: boolean,
      t: GeometryTransform
    ): { rectU: number; rectV: number; srcU: number; srcV: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const rectU = clamp((clientX - rect.left) / rect.width, 0, 1);
      const rectV = clamp((clientY - rect.top) / rect.height, 0, 1);

      const ori = rectifiedToOrientedUv(t, rectU, rectV);
      if (!ori) return null;

      let srcU = clamp(ori[0], 0, 1);
      let srcV = clamp(ori[1], 0, 1);

      if (!disableSnap) {
        const gray = getOrientedGrayBuffer();
        if (gray) {
          [srcU, srcV] = snapUvToStrongEdge(gray.data, gray.width, gray.height, srcU, srcV, 6);
        }
      }
      const snappedRect = orientedToRectifiedUv(t, srcU, srcV);
      return {
        rectU: snappedRect ? clamp(snappedRect[0], 0, 1) : rectU,
        rectV: snappedRect ? clamp(snappedRect[1], 0, 1) : rectV,
        srcU,
        srcV,
      };
    },
    [canvasRef, getOrientedGrayBuffer]
  );

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow secondary touch pointers to bubble to CanvasStage for pinch-to-zoom
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    if (geometry.guidedLines.length >= 4) {
      flashToast('Maximum 4 guides · Drag any handle or right-click a line to remove');
      return;
    }

    const frozenTransform = buildGeometryTransform(
      useEditorStore.getState().history.present.geometry,
      rawImageSize.w || 1,
      rawImageSize.h || 1
    );
    const pt = clientToCoords(e.clientX, e.clientY, e.altKey, frozenTransform);
    if (!pt) return;

    actionRef.current = {
      kind: 'new',
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startU: pt.srcU,
      startV: pt.srcV,
      frozenTransform,
    };
    setDraft({
      x1: pt.srcU,
      y1: pt.srcV,
      x2: pt.srcU,
      y2: pt.srcV,
      orientation: 'vertical',
    });
    setLoupe({ rectU: pt.rectU, rectV: pt.rectV });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleEndpointPointerDown = (
    lineId: string,
    end: '1' | '2',
    e: React.PointerEvent<SVGCircleElement>
  ) => {
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    // Freeze transform while dragging endpoint so the image does not warp away under the loupe
    const curGeo = useEditorStore.getState().history.present.geometry;
    const frozenTransform = buildGeometryTransform(
      curGeo,
      rawImageSize.w || 1,
      rawImageSize.h || 1
    );
    actionRef.current = {
      kind: 'endpoint',
      pointerId: e.pointerId,
      lineId,
      end,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
      frozenTransform,
    };
    const initialLines = curGeo.guidedLines.map((l) => ({ ...l }));
    draggingLinesRef.current = initialLines;
    setDraggingLines(initialLines);

    const pt = clientToCoords(e.clientX, e.clientY, e.altKey, frozenTransform);
    if (pt) setLoupe({ rectU: pt.rectU, rectV: pt.rectV });
    (e.currentTarget as unknown as Element).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const act = actionRef.current;
    if (!act || act.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const pt = clientToCoords(e.clientX, e.clientY, e.altKey, act.frozenTransform);
    if (!pt) return;
    setLoupe({ rectU: pt.rectU, rectV: pt.rectV });

    if (act.kind === 'new') {
      const orientation = inferGuidedOrientation(
        act.startU,
        act.startV,
        pt.srcU,
        pt.srcV,
        orientedImageSize.w,
        orientedImageSize.h
      );
      setDraft({
        x1: act.startU,
        y1: act.startV,
        x2: pt.srcU,
        y2: pt.srcV,
        orientation,
      });
      return;
    }

    if (Math.hypot(e.clientX - act.startClientX, e.clientY - act.startClientY) > 2) {
      act.moved = true;
    }
    const baseLines =
      draggingLinesRef.current ?? useEditorStore.getState().history.present.geometry.guidedLines;
    const updated: GuidedLine[] = baseLines.map((l) => {
      if (l.id !== act.lineId) return l;
      const nx1 = act.end === '1' ? pt.srcU : l.x1;
      const ny1 = act.end === '1' ? pt.srcV : l.y1;
      const nx2 = act.end === '2' ? pt.srcU : l.x2;
      const ny2 = act.end === '2' ? pt.srcV : l.y2;
      const orientation = inferGuidedOrientation(
        nx1,
        ny1,
        nx2,
        ny2,
        orientedImageSize.w,
        orientedImageSize.h
      );
      return { ...l, x1: nx1, y1: ny1, x2: nx2, y2: ny2, orientation };
    });
    draggingLinesRef.current = updated;
    setDraggingLines(updated);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const act = actionRef.current;
    if (!act || act.pointerId !== e.pointerId) return;
    e.stopPropagation();
    actionRef.current = null;
    setLoupe(null);

    if (act.kind === 'new' && draft) {
      // Measure drag length in actual screen pixels so zoomed fine lines are never dropped
      const screenDistPx = Math.hypot(e.clientX - act.startClientX, e.clientY - act.startClientY);
      if (screenDistPx >= 14) {
        const nextLine: GuidedLine = {
          id: `gl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          orientation: draft.orientation,
          x1: draft.x1,
          y1: draft.y1,
          x2: draft.x2,
          y2: draft.y2,
        };
        const cur = useEditorStore.getState().history.present.geometry.guidedLines;
        setGuidedLines([...cur, nextLine], true);
      }
      setDraft(null);
    } else if (act.kind === 'endpoint') {
      const committed = draggingLinesRef.current;
      draggingLinesRef.current = null;
      setDraggingLines(null);
      if (act.moved && committed) {
        setGuidedLines(committed, true);
      }
    }

    if ((e.currentTarget as Element).hasPointerCapture?.(e.pointerId)) {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    }
  };

  const removeLine = (lineId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const next = geometry.guidedLines.filter((l) => l.id !== lineId);
    setGuidedLines(next, true);
  };

  const invScale = 1 / Math.max(zoom, 1);
  const renderedLines = draggingLines ?? geometry.guidedLines;
  const allVisibleLines: { line: GuidedLine; isDraft: boolean }[] = [
    ...renderedLines.map((line) => ({ line, isDraft: false })),
    ...(draft ? [{ line: { id: '__draft__', ...draft }, isDraft: true }] : []),
  ];

  // Position loupe cleanly above cursor (scaled cleanly at any zoom level)
  const loupeLeftPx = loupe ? loupe.rectU * displaySize.w : 0;
  const loupeTopPx = loupe ? loupe.rectV * displaySize.h : 0;
  const placeLoupeBelow = loupeTopPx < (LOUPE_SIZE_PX + 28) * invScale;

  return (
    <div
      onPointerDown={handleOverlayPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="absolute inset-0 z-30 cursor-crosshair touch-none select-none"
    >
      {/* Subtle reference alignment grid so user can judge straightness */}
      <div className="pointer-events-none absolute inset-0 opacity-20">
        <div className="absolute inset-y-0 left-1/4 w-px bg-white" />
        <div className="absolute inset-y-0 left-1/2 w-px bg-white" />
        <div className="absolute inset-y-0 left-3/4 w-px bg-white" />
        <div className="absolute inset-x-0 top-1/4 h-px bg-white" />
        <div className="absolute inset-x-0 top-1/2 h-px bg-white" />
        <div className="absolute inset-x-0 top-3/4 h-px bg-white" />
      </div>

      {/* SVG Guide Lines projected onto rectified canvas */}
      <svg
        width={displaySize.w}
        height={displaySize.h}
        viewBox={`0 0 ${Math.max(displaySize.w, 1)} ${Math.max(displaySize.h, 1)}`}
        className="pointer-events-none absolute inset-0 overflow-visible"
      >
        <title>Guided perspective lines</title>
        {allVisibleLines.map(({ line, isDraft }) => {
          const p1 = orientedToRectifiedUv(displayTransform, line.x1, line.y1);
          const p2 = orientedToRectifiedUv(displayTransform, line.x2, line.y2);
          if (!p1 || !p2) return null;

          const x1 = p1[0] * displaySize.w;
          const y1 = p1[1] * displaySize.h;
          const x2 = p2[0] * displaySize.w;
          const y2 = p2[1] * displaySize.h;
          const strokeColor = line.orientation === 'vertical' ? '#38bdf8' : '#fbbf24';

          return (
            <g key={line.id}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="rgba(0,0,0,0.75)"
                strokeWidth={3.5 * invScale}
                strokeLinecap="round"
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={1.75 * invScale}
                strokeDasharray={isDraft ? `${4 * invScale} ${3 * invScale}` : undefined}
                strokeLinecap="round"
                className={isDraft ? undefined : 'pointer-events-auto cursor-pointer'}
                onContextMenu={isDraft ? undefined : (e) => removeLine(line.id, e)}
              />

              {!isDraft && (
                <>
                  <circle
                    cx={x1}
                    cy={y1}
                    r={6.5 * invScale}
                    fill="#ffffff"
                    stroke="#000000"
                    strokeWidth={2 * invScale}
                    className="pointer-events-auto cursor-grab touch-none"
                    onPointerDown={(e) => handleEndpointPointerDown(line.id, '1', e)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onContextMenu={(e) => removeLine(line.id, e)}
                    onDoubleClick={(e) => removeLine(line.id, e)}
                  />
                  <circle
                    cx={x2}
                    cy={y2}
                    r={6.5 * invScale}
                    fill="#ffffff"
                    stroke="#000000"
                    strokeWidth={2 * invScale}
                    className="pointer-events-auto cursor-grab touch-none"
                    onPointerDown={(e) => handleEndpointPointerDown(line.id, '2', e)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onContextMenu={(e) => removeLine(line.id, e)}
                    onDoubleClick={(e) => removeLine(line.id, e)}
                  />
                </>
              )}
            </g>
          );
        })}
      </svg>

      {/* Precision 3.2x Magnifier Loupe while placing/dragging endpoints */}
      {loupe && (
        <div
          style={{
            left: loupeLeftPx,
            top: placeLoupeBelow ? loupeTopPx + 24 * invScale : loupeTopPx - 24 * invScale,
            width: LOUPE_SIZE_PX,
            height: LOUPE_SIZE_PX,
            transform: `translate(-50%, ${placeLoupeBelow ? '0%' : '-100%'}) scale(${invScale})`,
            transformOrigin: placeLoupeBelow ? 'top center' : 'bottom center',
          }}
          className="pointer-events-none absolute z-40 overflow-hidden rounded-full border-2 border-white/90 bg-black shadow-[0_8px_28px_rgba(0,0,0,0.85)]"
        >
          <canvas ref={loupeCanvasRef} className="h-full w-full" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/75 mix-blend-difference" />
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/75 mix-blend-difference" />
        </div>
      )}
    </div>
  );
};
