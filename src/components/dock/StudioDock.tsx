import type React from 'react';
import { useEffect, useRef } from 'react';
import { STUDIO_MODES } from '../../config/controls';
import { useEditorStore } from '../../state/useEditorStore';
import { Keycap } from '../Keycap';
import { AdjustToolGrid } from './adjust/AdjustToolGrid';
import { SubControlPanel } from './adjust/SubControlPanel';
import { EditorialLookGrid } from './presets/EditorialLookGrid';
import { FilmStockGrid } from './presets/FilmStockGrid';
import { SavedRecipesSection } from './presets/SavedRecipesSection';

interface StudioDockProps {
  onImportLut: (file: File) => void;
  onPickReference: () => void;
  onDropReference: (file: File) => void;
}

export const StudioDock: React.FC<StudioDockProps> = ({
  onImportLut,
  onPickReference,
  onDropReference,
}) => {
  const lutInputRef = useRef<HTMLInputElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  const mode = useEditorStore((s) => s.focus.mode);
  const adjustTool = useEditorStore((s) => s.focus.adjustTool);
  const presetCursor = useEditorStore((s) => s.presetCursor);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setFocus = useEditorStore((s) => s.setFocus);

  const activeScrollKey = mode === 'presets' ? `preset-${presetCursor}` : `adj-${adjustTool}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll active tile into view when selection changes
  useEffect(() => {
    const container = gridContainerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>('[data-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeScrollKey]);

  return (
    <aside className="flex max-h-[46vh] w-full shrink-0 flex-col border-t border-white/15 bg-black md:max-h-none md:w-[356px] md:border-t-0 md:border-l lg:w-[388px]">
      <input
        ref={lutInputRef}
        type="file"
        accept=".cube,.png"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportLut(f);
          e.target.value = '';
        }}
      />

      {/* TOP: 2 Clean VSCO Tabs (Presets · Adjust) */}
      <nav
        aria-label="Editor sections"
        className="relative grid h-14 shrink-0 grid-cols-2 border-b border-white/15 bg-black"
      >
        {STUDIO_MODES.map((m) => {
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setFocus({ mode: m.id })}
              className={`relative flex items-center justify-center bg-black text-[14px] font-semibold tracking-[0.04em] transition-colors ${
                active ? 'text-white' : 'text-white/40 hover:text-white/80'
              }`}
            >
              <span>{m.label}</span>
              {showHints && <Keycap className="absolute top-2 right-2.5 z-20">{m.keyHint}</Keycap>}
              {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-white" />}
            </button>
          );
        })}
      </nav>

      {/* MIDDLE: Full-Height Vertical Grid */}
      <div ref={gridContainerRef} className="min-h-0 flex-1 overflow-y-auto bg-black px-4 py-4">
        {mode === 'presets' ? (
          <div className="flex flex-col gap-5">
            <FilmStockGrid onPickLut={() => lutInputRef.current?.click()} />
            <EditorialLookGrid />
            <SavedRecipesSection
              onPickReference={onPickReference}
              onDropReference={onDropReference}
            />
          </div>
        ) : (
          <AdjustToolGrid />
        )}
      </div>

      {/* BOTTOM: Clean Pinned Sub-Controls */}
      <SubControlPanel />
    </aside>
  );
};
