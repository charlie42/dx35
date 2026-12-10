import { Upload, X } from 'lucide-react';
import type React from 'react';
import { FILM_TILE_STYLE } from '../../../config/controls';
import { FILM_STOCK_LIST } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { Keycap } from '../../Keycap';

interface FilmStockGridProps {
  onPickLut: () => void;
}

export const FilmStockGrid: React.FC<FilmStockGridProps> = ({ onPickLut }) => {
  const filmStock = useEditorStore((s) => s.history.present.filmStock);
  const lutName = useEditorStore((s) => s.history.present.lutName);
  const lutError = useEditorStore((s) => s.lutError);
  const presetCursor = useEditorStore((s) => s.presetCursor);
  const presetThumbnails = useEditorStore((s) => s.presetThumbnails);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setPresetCursor = useEditorStore((s) => s.setPresetCursor);
  const setFocus = useEditorStore((s) => s.setFocus);
  const selectFilmStock = useEditorStore((s) => s.selectFilmStock);
  const clearCustomLut = useEditorStore((s) => s.clearCustomLut);

  return (
    <div>
      <div className="mb-2.5 flex items-baseline justify-between">
        <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
          35mm Film
        </span>
        <span className="text-[11px] text-white/25">Keeps edits</span>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {FILM_STOCK_LIST.map((stock, idx) => {
          const isApplied = filmStock === stock.id;
          const isCursor = presetCursor === idx;
          const style = FILM_TILE_STYLE[stock.id];
          const thumbUrl = presetThumbnails[`film:${stock.id}`];
          return (
            <button
              key={stock.id}
              type="button"
              data-active={isCursor}
              title={stock.description}
              onClick={() => {
                setPresetCursor(idx);
                setFocus({ presetControl: 'film' });
                selectFilmStock(stock.id);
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
                style={{ backgroundColor: style.isRaw || style.isBW ? '#0a0a0a' : style.bg }}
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

                {/* Razor-thin 2px film stock color or monochrome edge */}
                {style.isBW ? (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/85" />
                ) : !style.isRaw && thumbUrl ? (
                  <span
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: style.bg }}
                  />
                ) : null}

                {showHints && isCursor && (
                  <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                )}

                <span
                  className={
                    thumbUrl
                      ? 'relative z-10 mt-auto mb-1.5 w-full px-1.5 font-mono text-[11px] font-medium tracking-[0.06em] text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                      : 'font-mono text-[16px] font-medium tracking-[0.06em] text-white/85'
                  }
                >
                  {stock.code}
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
                {stock.name}
              </span>
            </button>
          );
        })}

        {/* Import .CUBE / HaldCLUT tile */}
        <div className="group relative flex flex-col text-left">
          <button
            type="button"
            onClick={onPickLut}
            className={`relative flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-[2px] border border-dashed bg-black transition-colors duration-150 ${
              lutName
                ? 'border-white/75 text-white'
                : 'border-white/[0.15] text-white/45 hover:border-white/40 hover:bg-white/[0.03] hover:text-white'
            }`}
          >
            <Upload className="h-4 w-4" strokeWidth={1.5} />
            <span className="font-mono text-[11px] font-medium tracking-[0.06em]">LUT</span>
          </button>
          {lutName && (
            <button
              type="button"
              onClick={clearCustomLut}
              title="Remove custom LUT"
              aria-label="Remove custom LUT"
              className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-[2px] bg-black/85 text-white/65 transition-colors hover:bg-white hover:text-black"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="mt-1.5 truncate text-[11.5px] font-normal text-white/45">
            {lutName ?? 'Import'}
          </span>
        </div>
      </div>

      {lutError && <div className="mt-2 text-[12px] text-[#e57373]">{lutError}</div>}
    </div>
  );
};
