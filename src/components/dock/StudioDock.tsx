import type React from 'react';
import { useEffect, useRef } from 'react';
import { countModifiedAdjustTools, STUDIO_MODES } from '../../config/controls';
import { useEditorStore } from '../../state/useEditorStore';
import { type AutoPerspectiveMode, isGeometryModified } from '../../types/geometry';
import { Keycap } from '../Keycap';
import { AdjustToolGrid } from './adjust/AdjustToolGrid';
import { SubControlPanel } from './adjust/SubControlPanel';
import { CropPanel } from './crop/CropPanel';
import { EditorialLookGrid } from './presets/EditorialLookGrid';
import { FilmStockGrid } from './presets/FilmStockGrid';
import { SavedRecipesSection } from './presets/SavedRecipesSection';

interface StudioDockProps {
  onImportLut: (file: File) => void;
  onPickReference: () => void;
  onDropReference: (file: File) => void;
  onAutoPerspective: (mode: AutoPerspectiveMode) => void;
  onClearAiCache: () => void;
}

export const StudioDock: React.FC<StudioDockProps> = ({
  onImportLut,
  onPickReference,
  onDropReference,
  onAutoPerspective,
  onClearAiCache,
}) => {
  const lutInputRef = useRef<HTMLInputElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  const mode = useEditorStore((s) => s.focus.mode);
  const adjustTool = useEditorStore((s) => s.focus.adjustTool);
  const cropParam = useEditorStore((s) => s.focus.cropParam);
  const editState = useEditorStore((s) => s.history.present);
  const presetCursor = useEditorStore((s) => s.presetCursor);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setFocus = useEditorStore((s) => s.setFocus);

  const modifiedAdjustCount = countModifiedAdjustTools(editState);
  const geometryModified = isGeometryModified(editState.geometry);
  const activeScrollKey =
    mode === 'presets'
      ? `preset-${presetCursor}`
      : mode === 'adjust'
        ? `adj-${adjustTool}`
        : `crop-${cropParam}`;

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
    <aside className="flex max-h-[46vh] w-full shrink-0 flex-col border-t border-white/[0.08] bg-black md:max-h-none md:w-[336px] md:border-t-0 md:border-l lg:w-[364px]">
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

      {/* TOP: 3 Minimal Hairline Tabs (Presets · Adjust · Crop) */}
      <nav
        aria-label="Editor sections"
        className="relative grid h-11 shrink-0 grid-cols-3 border-b border-white/[0.08] bg-black"
      >
        {STUDIO_MODES.map((m) => {
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setFocus({ mode: m.id })}
              className={`relative flex items-center justify-center gap-1.5 bg-black text-[12.5px] font-medium tracking-[0.02em] transition-colors duration-150 ${
                active ? 'text-[#f5f5f5]' : 'text-white/35 hover:text-white/75'
              }`}
            >
              <span>{m.label}</span>
              {m.id === 'adjust' && modifiedAdjustCount > 0 && (
                <span
                  className={`font-mono text-[10.5px] tabular-nums ${
                    active ? 'text-white/55' : 'text-white/25'
                  }`}
                >
                  {modifiedAdjustCount}
                </span>
              )}
              {m.id === 'crop' && geometryModified && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : 'bg-white/40'}`}
                />
              )}
              {showHints && <Keycap className="absolute top-2 right-2 z-20">{m.keyHint}</Keycap>}
              {active && <span className="absolute inset-x-0 bottom-0 h-[1.5px] bg-[#f5f5f5]" />}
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
        ) : mode === 'adjust' ? (
          <AdjustToolGrid />
        ) : (
          <CropPanel onAutoPerspective={onAutoPerspective} onClearAiCache={onClearAiCache} />
        )}
      </div>

      {/* BOTTOM: Clean Pinned Sub-Controls */}
      <SubControlPanel />
    </aside>
  );
};
