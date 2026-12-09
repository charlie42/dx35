import { Eye, ImagePlus, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import type React from 'react';
import { useEditorStore } from '../../state/useEditorStore';
import { Keycap } from '../Keycap';
import { ExportMenu } from './ExportMenu';

interface TopBarProps {
  exportMenuOpen: boolean;
  onExportMenuOpenChange: (open: boolean) => void;
  onOpenPhoto: () => void;
  onExport: (format: 'jpeg' | 'png') => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  exportMenuOpen,
  onExportMenuOpenChange,
  onOpenPhoto,
  onExport,
}) => {
  const hasImage = useEditorStore((s) => s.hasImage);
  const imageName = useEditorStore((s) => s.imageName);
  const canUndo = useEditorStore((s) => s.history.past.length > 0);
  const canRedo = useEditorStore((s) => s.history.future.length > 0);
  const showOriginal = useEditorStore((s) => s.showOriginal);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const resetEdits = useEditorStore((s) => s.resetEdits);
  const setShowOriginal = useEditorStore((s) => s.setShowOriginal);

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-white/15 bg-black px-5">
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
              onClick={onOpenPhoto}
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

      {hasImage && (
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (⌘Z)"
            aria-label="Undo"
            className="relative flex h-10 w-10 items-center justify-center bg-black text-white/75 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <Undo2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
            {showHints && canUndo && (
              <Keycap className="absolute -bottom-2.5 left-1/2 z-40 -translate-x-1/2">⌘Z</Keycap>
            )}
          </button>

          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (⌘⇧Z)"
            aria-label="Redo"
            className="relative flex h-10 w-10 items-center justify-center bg-black text-white/75 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-20"
          >
            <Redo2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
            {showHints && canRedo && (
              <Keycap className="absolute -bottom-2.5 left-1/2 z-40 -translate-x-1/2">⌘⇧Z</Keycap>
            )}
          </button>

          <button
            type="button"
            onPointerDown={() => setShowOriginal(true)}
            onPointerUp={() => setShowOriginal(false)}
            onPointerLeave={() => setShowOriginal(false)}
            onPointerCancel={() => setShowOriginal(false)}
            title="Hold (or hold Space) to compare with original"
            className={`relative flex h-10 items-center gap-2 px-3.5 text-[13px] font-medium transition-colors ${
              showOriginal ? 'bg-white text-black' : 'bg-black text-white/75 hover:text-white'
            }`}
          >
            <Eye className="h-[18px] w-[18px]" strokeWidth={1.7} />
            <span className="hidden sm:inline">Compare</span>
            {showHints && (
              <Keycap className="absolute -bottom-2.5 left-1/2 z-40 -translate-x-1/2">Space</Keycap>
            )}
          </button>

          <button
            type="button"
            onClick={resetEdits}
            title="Reset all edits"
            className="flex h-10 items-center gap-2 bg-black px-3.5 text-[13px] font-medium text-white/70 transition-colors hover:text-white"
          >
            <RotateCcw className="h-[17px] w-[17px]" strokeWidth={1.7} />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <ExportMenu
            open={exportMenuOpen}
            onOpenChange={onExportMenuOpenChange}
            onExport={onExport}
          />
        </div>
      )}
    </header>
  );
};
