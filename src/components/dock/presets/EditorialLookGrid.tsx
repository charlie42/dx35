import type React from 'react';
import { EDITORIAL_LOOKS, LOOK_TILE_STYLE } from '../../../config/controls';
import { FILM_STOCK_LIST } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { Keycap } from '../../Keycap';

export const EditorialLookGrid: React.FC = () => {
  const activeLook = useEditorStore((s) => s.history.present.activeLook);
  const presetCursor = useEditorStore((s) => s.presetCursor);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setPresetCursor = useEditorStore((s) => s.setPresetCursor);
  const setFocus = useEditorStore((s) => s.setFocus);
  const selectSmartLook = useEditorStore((s) => s.selectSmartLook);

  const editorialStart = FILM_STOCK_LIST.length;

  return (
    <div className="border-t border-white/15 pt-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[12px] font-medium text-white/50">Editorial</span>
        <span className="text-[12px] text-white/35">Full auto-grade</span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {EDITORIAL_LOOKS.map((look, i) => {
          const tileIdx = editorialStart + i;
          const isApplied = activeLook === look.id;
          const isCursor = presetCursor === tileIdx;
          const style = LOOK_TILE_STYLE[look.id] ?? { bg: '#000000' };
          return (
            <button
              key={look.id}
              type="button"
              data-active={isCursor}
              title={look.subtitle}
              onClick={() => {
                setPresetCursor(tileIdx);
                setFocus({ presetControl: 'look' });
                selectSmartLook(look.id);
              }}
              className="group flex flex-col text-left"
            >
              <div
                className={`relative flex aspect-square w-full items-center justify-center transition-all ${
                  isApplied
                    ? 'ring-2 ring-white ring-offset-2 ring-offset-black'
                    : isCursor
                      ? 'ring-1 ring-white/60 ring-offset-2 ring-offset-black'
                      : style.isOriginal
                        ? 'border border-white/25 group-hover:border-white/75'
                        : 'opacity-90 group-hover:opacity-100'
                }`}
                style={{ backgroundColor: style.bg }}
              >
                {showHints && isCursor && (
                  <>
                    <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                    <Keycap className="absolute top-1.5 right-1.5 z-20">↵</Keycap>
                  </>
                )}
                <span className="font-mono text-[20px] font-semibold tracking-[0.04em] text-white">
                  {look.code}
                </span>
              </div>
              <span
                className={`mt-2 truncate text-[13px] font-medium ${
                  isApplied
                    ? 'text-white'
                    : isCursor
                      ? 'text-white/85'
                      : 'text-white/55 group-hover:text-white/90'
                }`}
              >
                {look.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
