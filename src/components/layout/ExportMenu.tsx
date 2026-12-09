import { Download } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useEditorStore } from '../../state/useEditorStore';

interface ExportMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExport: (format: 'jpeg' | 'png') => void;
}

export const ExportMenu: React.FC<ExportMenuProps> = ({ open, onOpenChange, onExport }) => {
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

  return (
    <div ref={menuRef} className="relative ml-2">
      <button
        type="button"
        disabled={exporting || contextLost}
        onClick={() => onOpenChange(!open)}
        className="flex h-10 items-center gap-2 bg-white px-5 text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        <Download className="h-4 w-4" strokeWidth={2} />
        <span>{exporting ? 'Saving…' : 'Export'}</span>
      </button>

      {open && (
        <div className="absolute top-full right-0 z-50 mt-2 w-56 border border-white/25 bg-black p-1 shadow-[0_24px_60px_rgba(0,0,0,0.95)]">
          <button
            type="button"
            onClick={() => handleSelect('jpeg')}
            className="flex h-12 w-full items-center justify-between bg-black px-3.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white hover:text-black"
          >
            <span>JPEG High</span>
            <span className="font-mono text-[12px] opacity-60">.JPG</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelect('png')}
            className="flex h-12 w-full items-center justify-between bg-black px-3.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white hover:text-black"
          >
            <span>Lossless PNG</span>
            <span className="font-mono text-[12px] opacity-60">.PNG</span>
          </button>
        </div>
      )}
    </div>
  );
};
