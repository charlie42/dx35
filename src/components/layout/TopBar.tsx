import { Columns2, Eye, ImagePlus, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import type React from 'react';
import { hasAnyEdits } from '../../config/controls';
import { useEditorStore } from '../../state/useEditorStore';
import { Keycap } from '../Keycap';
import { ExportMenu } from './ExportMenu';

interface TopBarProps {
  exportMenuOpen: boolean;
  imageSize: { w: number; h: number };
  onExportMenuOpenChange: (open: boolean) => void;
  onOpenPhoto: () => void;
  onExport: (format: 'jpeg' | 'png') => void;
  onCopyClipboard: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  exportMenuOpen,
  imageSize,
  onExportMenuOpenChange,
  onOpenPhoto,
  onExport,
  onCopyClipboard,
}) => {
  const hasImage = useEditorStore((s) => s.hasImage);
  const imageName = useEditorStore((s) => s.imageName);
  const editState = useEditorStore((s) => s.history.present);
  const canUndo = useEditorStore((s) => s.history.past.length > 0);
  const canRedo = useEditorStore((s) => s.history.future.length > 0);
  const showOriginal = useEditorStore((s) => s.showOriginal);
  const splitCompare = useEditorStore((s) => s.splitCompare);
  const isCropMode = useEditorStore((s) => s.focus.mode === 'crop');
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const resetEdits = useEditorStore((s) => s.resetEdits);
  const setShowOriginal = useEditorStore((s) => s.setShowOriginal);
  const toggleSplitCompare = useEditorStore((s) => s.toggleSplitCompare);

  const edited = hasImage && hasAnyEdits(editState);

  return (
    <header className="relative z-20 flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-black px-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex shrink-0 items-center gap-2">
          <span className="grid h-3.5 w-3.5 grid-cols-2 grid-rows-2 border border-white/85">
            <span className="bg-white" />
            <span className="bg-black" />
            <span className="bg-black" />
            <span className="bg-white" />
          </span>
          <span className="font-mono text-[13px] font-semibold tracking-[0.22em] text-[#f5f5f5]">
            DX35
          </span>
        </div>

        {hasImage && (
          <div className="flex min-w-0 items-center gap-3 border-l border-white/[0.09] pl-3.5">
            <button
              type="button"
              onClick={onOpenPhoto}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-[2px] px-2 text-[12.5px] font-medium text-white/60 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white"
            >
              <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>Open</span>
            </button>

            {imageName && (
              <div className="hidden min-w-0 items-center gap-2.5 md:flex">
                <span className="max-w-[200px] truncate text-[12px] text-white/40">
                  {imageName}
                </span>
                {imageSize.w > 0 && (
                  <span className="shrink-0 font-mono text-[10.5px] text-white/25 tabular-nums">
                    {imageSize.w}×{imageSize.h}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {hasImage && (
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (⌘Z)"
            aria-label="Undo"
            className="relative flex h-8 w-8 items-center justify-center rounded-[2px] text-white/60 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <Undo2 className="h-[15px] w-[15px]" strokeWidth={1.6} />
            {showHints && canUndo && (
              <Keycap className="absolute -bottom-3 left-1/2 z-40 -translate-x-1/2">⌘Z</Keycap>
            )}
          </button>

          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (⌘⇧Z)"
            aria-label="Redo"
            className="relative flex h-8 w-8 items-center justify-center rounded-[2px] text-white/60 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <Redo2 className="h-[15px] w-[15px]" strokeWidth={1.6} />
            {showHints && canRedo && (
              <Keycap className="absolute -bottom-3 left-1/2 z-40 -translate-x-1/2">⌘⇧Z</Keycap>
            )}
          </button>

          <span aria-hidden="true" className="mx-1.5 h-3.5 w-px bg-white/[0.1]" />

          <button
            type="button"
            disabled={isCropMode}
            onClick={toggleSplitCompare}
            title={
              isCropMode
                ? 'Split compare unavailable in Crop mode'
                : 'Split before/after curtain (\\)'
            }
            aria-label="Toggle split before and after view"
            aria-pressed={splitCompare && !isCropMode}
            className={`relative flex h-8 w-8 items-center justify-center rounded-[2px] transition-colors duration-150 disabled:pointer-events-none disabled:opacity-20 ${
              splitCompare && !isCropMode
                ? 'bg-[#f5f5f5] text-black'
                : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Columns2 className="h-[15px] w-[15px]" strokeWidth={1.6} />
            {showHints && (
              <Keycap className="absolute -bottom-3 left-1/2 z-40 -translate-x-1/2">\</Keycap>
            )}
          </button>

          <button
            type="button"
            onPointerDown={() => setShowOriginal(true)}
            onPointerUp={() => setShowOriginal(false)}
            onPointerLeave={() => setShowOriginal(false)}
            onPointerCancel={() => setShowOriginal(false)}
            title="Hold (or hold Space) to compare with original"
            className={`relative flex h-8 items-center gap-1.5 rounded-[2px] px-2.5 text-[12.5px] font-medium transition-colors duration-150 ${
              showOriginal
                ? 'bg-[#f5f5f5] text-black'
                : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Eye className="h-[15px] w-[15px]" strokeWidth={1.6} />
            <span className="hidden sm:inline">Compare</span>
            {showHints && (
              <Keycap className="absolute -bottom-3 left-1/2 z-40 -translate-x-1/2">Space</Keycap>
            )}
          </button>

          <button
            type="button"
            onClick={resetEdits}
            disabled={!edited}
            title="Reset all edits"
            className="flex h-8 items-center gap-1.5 rounded-[2px] px-2.5 text-[12.5px] font-medium text-white/55 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <RotateCcw className="h-[14px] w-[14px]" strokeWidth={1.6} />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <ExportMenu
            open={exportMenuOpen}
            imageSize={imageSize}
            onOpenChange={onExportMenuOpenChange}
            onExport={onExport}
            onCopyClipboard={onCopyClipboard}
          />
        </div>
      )}
    </header>
  );
};
