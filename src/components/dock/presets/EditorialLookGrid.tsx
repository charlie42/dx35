import type React from 'react';
import { EDITORIAL_LOOKS, LOOK_TILE_STYLE } from '../../../config/controls';
import { FILM_STOCK_LIST } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { Keycap } from '../../Keycap';

export const EditorialLookGrid: React.FC = () => {
  const activeLook = useEditorStore((s) => s.history.present.activeLook);
  const presetCursor = useEditorStore((s) => s.presetCursor);
  const presetThumbnails = useEditorStore((s) => s.presetThumbnails);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setPresetCursor = useEditorStore((s) => s.setPresetCursor);
  const setFocus = useEditorStore((s) => s.setFocus);
  const selectSmartLook = useEditorStore((s) => s.selectSmartLook);

  const editorialStart = FILM_STOCK_LIST.length;

  return (
    <div className="border-t border-white/[0.08] pt-4">
      <div className="mb-2.5 flex items-baseline justify-between">
        <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
          Editorial
        </span>
        <span className="text-[11px] text-white/25">Full auto-grade</span>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {EDITORIAL_LOOKS.map((look, i) => {
          const tileIdx = editorialStart + i;
          const isApplied = activeLook === look.id;
          const isCursor = presetCursor === tileIdx;
          const style = LOOK_TILE_STYLE[look.id] ?? { bg: '#0a0a0a' };
          const thumbUrl = presetThumbnails[`look:${look.id}`];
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
              className="group flex flex-col text-left focus-visible:outline-none"
            >
              <div
                className={`relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-[2px] transition-all duration-150 ${
                  isApplied
                    ? 'ring-[1.5px] ring-white ring-offset-2 ring-offset-black'
                    : isCursor
                      ? 'ring-1 ring-white/45 ring-offset-2 ring-offset-black'
                      : 'ring-1 ring-inset ring-white/[0.08] group-hover:ring-white/30'
                }`}
                style={{ backgroundColor: style.isOriginal ? '#0a0a0a' : style.bg }}
              >
                {thumbUrl && (
                  <>
                    <img
                      src={thumbUrl}
                      alt=""
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                  </>
                )}

                {!style.isOriginal && thumbUrl && (
                  <span
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: style.bg }}
                  />
                )}

                {showHints && isCursor && (
                  <>
                    <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                    <Keycap className="absolute top-1.5 right-1.5 z-20">↵</Keycap>
                  </>
                )}
                <span
                  className={
                    thumbUrl
                      ? 'relative z-10 mt-auto mb-1.5 w-full px-1.5 font-mono text-[11px] font-medium tracking-[0.06em] text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                      : 'font-mono text-[16px] font-medium tracking-[0.06em] text-white/85'
                  }
                >
                  {look.code}
                </span>
              </div>
              <span
                className={`mt-1.5 truncate text-[11.5px] font-normal transition-colors duration-150 ${
                  isApplied
                    ? 'text-[#f5f5f5]'
                    : isCursor
                      ? 'text-white/80'
                      : 'text-white/45 group-hover:text-white/85'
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
