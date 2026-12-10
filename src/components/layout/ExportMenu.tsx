import { Copy, Download } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useEditorStore } from '../../state/useEditorStore';

interface ExportMenuProps {
  open: boolean;
  imageSize: { w: number; h: number };
  onOpenChange: (open: boolean) => void;
  onExport: (format: 'jpeg' | 'png') => void;
  onCopyClipboard: () => void;
}

export const ExportMenu: React.FC<ExportMenuProps> = ({
  open,
  imageSize,
  onOpenChange,
  onExport,
  onCopyClipboard,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const exporting = useEditorStore((s) => s.exporting);
  const contextLost = useEditorStore((s) => s.contextLost);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open, onOpenChange]);

  const handleSelect = (format: 'jpeg' | 'png') => {
    onOpenChange(false);
    onExport(format);
  };

  const handleCopy = () => {
    onOpenChange(false);
    onCopyClipboard();
  };

  return (
    <div ref={menuRef} className="relative ml-2">
      <button
        type="button"
        disabled={exporting || contextLost}
        onClick={() => onOpenChange(!open)}
        title="Export or copy photo (⌘E)"
        className="flex h-8 items-center gap-1.5 rounded-[2px] bg-[#f5f5f5] px-3.5 text-[12.5px] font-medium text-black transition-all duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-40"
      >
        <Download className="h-3.5 w-3.5" strokeWidth={2} />
        <span>{exporting ? 'Saving…' : 'Export'}</span>
      </button>

      {open && (
        <div className="animate-dx-in absolute top-full right-0 z-50 mt-2 w-56 rounded-[3px] border border-white/[0.14] bg-[#080808]/95 p-1 shadow-[0_20px_56px_rgba(0,0,0,0.92)] backdrop-blur-xl">
          {imageSize.w > 0 && (
            <div className="mb-1 flex items-center justify-between border-b border-white/[0.08] px-2.5 py-1.5 font-mono text-[10px] tracking-[0.08em] text-white/35 tabular-nums">
              <span>FULL RES</span>
              <span className="text-white/55">
                {imageSize.w} × {imageSize.h}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex h-9 w-full items-center justify-between rounded-[2px] px-2.5 text-left text-[12.5px] font-medium text-white/85 transition-colors duration-100 hover:bg-white/[0.09] hover:text-white"
          >
            <span className="flex items-center gap-2">
              <Copy className="h-3.5 w-3.5 text-white/45" strokeWidth={1.7} />
              <span>Copy Image</span>
            </span>
            <span className="font-mono text-[10px] text-white/35">⌘⇧C</span>
          </button>
          <div className="my-1 h-px bg-white/[0.07]" />
          <button
            type="button"
            onClick={() => handleSelect('jpeg')}
            className="flex h-9 w-full items-center justify-between rounded-[2px] px-2.5 text-left text-[12.5px] font-medium text-white/85 transition-colors duration-100 hover:bg-white/[0.09] hover:text-white"
          >
            <span>JPEG High</span>
            <span className="font-mono text-[10.5px] text-white/40">.JPG</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelect('png')}
            className="flex h-9 w-full items-center justify-between rounded-[2px] px-2.5 text-left text-[12.5px] font-medium text-white/85 transition-colors duration-100 hover:bg-white/[0.09] hover:text-white"
          >
            <span>Lossless PNG</span>
            <span className="font-mono text-[10.5px] text-white/40">.PNG</span>
          </button>
        </div>
      )}
    </div>
  );
};
