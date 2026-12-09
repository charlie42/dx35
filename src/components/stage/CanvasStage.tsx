import type React from 'react';
import { type RefObject, useState } from 'react';
import { useEditorStore } from '../../state/useEditorStore';
import { EmptyState } from './EmptyState';
import { LightShapePin } from './LightShapePin';

interface CanvasStageProps {
  stageRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  displaySize: { w: number; h: number };
  onChoosePhoto: () => void;
  onLoadSample: () => void;
  onDropImage: (file: File) => void;
  onDropLut: (file: File) => void;
  onCanvasClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onMoveLightPin: (clientX: number, clientY: number) => void;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  stageRef,
  canvasRef,
  displaySize,
  onChoosePhoto,
  onLoadSample,
  onDropImage,
  onDropLut,
  onCanvasClick,
  onMoveLightPin,
}) => {
  const [isDraggingStage, setIsDraggingStage] = useState(false);

  const hasImage = useEditorStore((s) => s.hasImage);
  const webglError = useEditorStore((s) => s.webglError);
  const contextLost = useEditorStore((s) => s.contextLost);
  const showOriginal = useEditorStore((s) => s.showOriginal);
  const eyedropperActive = useEditorStore((s) => s.eyedropperActive);
  const lightEnabled = useEditorStore((s) => s.history.present.lightShape.enabled);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const toast = useEditorStore((s) => s.toast);
  const toggleHintsPinned = useEditorStore((s) => s.toggleHintsPinned);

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
          onClick={onCanvasClick}
          style={{
            width: hasImage ? displaySize.w : 1,
            height: hasImage ? displaySize.h : 1,
          }}
          className={`block ${eyedropperActive ? 'cursor-crosshair' : 'cursor-default'}`}
        />

        {hasImage && lightEnabled && !showOriginal && (
          <LightShapePin onMovePointer={onMoveLightPin} />
        )}

        {hasImage && showOriginal && (
          <div className="pointer-events-none absolute top-4 left-4 border border-white bg-black px-3.5 py-1.5 font-mono text-[12px] font-semibold tracking-[0.14em] text-white uppercase">
            Original
          </div>
        )}

        {hasImage && contextLost && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/80">
            <div className="border border-white/30 bg-black px-5 py-3 text-[13px] font-medium text-white">
              Restoring WebGL2 graphics context…
            </div>
          </div>
        )}

        {hasImage && eyedropperActive && !showOriginal && (
          <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 bg-white px-4 py-2 text-[13px] font-semibold text-black">
            Click any neutral surface · Esc to cancel
          </div>
        )}
      </div>

      {!hasImage && !webglError && (
        <EmptyState onChoosePhoto={onChoosePhoto} onLoadSample={onLoadSample} />
      )}

      {hasImage && (
        <button
          type="button"
          onClick={toggleHintsPinned}
          title="Toggle shortcuts (press ? or hold Alt/Option)"
          className={`absolute bottom-4 left-4 flex items-center gap-2 bg-black px-2 py-1.5 text-[12px] font-medium transition-colors ${
            showHints ? 'text-white' : 'text-white/45 hover:text-white'
          }`}
        >
          <kbd
            className={`inline-flex h-5 min-w-[20px] items-center justify-center border px-1.5 font-mono text-[11px] font-semibold leading-none transition-colors ${
              showHints
                ? 'border-white bg-white text-black'
                : 'border-white/30 bg-black text-white/75'
            }`}
          >
            ?
          </kbd>
          <span>shortcuts</span>
        </button>
      )}

      {toast && (
        <div className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 border border-white/30 bg-black px-4 py-2 text-[13px] font-medium text-white sm:bottom-5">
          {toast}
        </div>
      )}
    </main>
  );
};
