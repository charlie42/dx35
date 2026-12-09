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
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setPresetCursor = useEditorStore((s) => s.setPresetCursor);
  const setFocus = useEditorStore((s) => s.setFocus);
  const selectFilmStock = useEditorStore((s) => s.selectFilmStock);
  const clearCustomLut = useEditorStore((s) => s.clearCustomLut);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[12px] font-medium text-white/50">35mm Film</span>
        <span className="text-[12px] text-white/35">Keeps edits</span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {FILM_STOCK_LIST.map((stock, idx) => {
          const isApplied = filmStock === stock.id;
          const isCursor = presetCursor === idx;
          const style = FILM_TILE_STYLE[stock.id];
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
              className="group flex flex-col text-left"
            >
              <div
                className={`relative flex aspect-square w-full items-center justify-center transition-all ${
                  isApplied
                    ? 'ring-2 ring-white ring-offset-2 ring-offset-black'
                    : isCursor
                      ? 'ring-1 ring-white/60 ring-offset-2 ring-offset-black'
                      : style.isRaw || style.isBW
                        ? 'border border-white/25 group-hover:border-white/75'
                        : 'opacity-90 group-hover:opacity-100'
                }`}
                style={{ backgroundColor: style.bg }}
              >
                {style.isBW && <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white" />}
                {showHints && isCursor && (
                  <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                )}
                <span className="font-mono text-[20px] font-semibold tracking-[0.04em] text-white">
                  {stock.code}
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
            className={`relative flex aspect-square w-full flex-col items-center justify-center gap-2 border border-dashed bg-black transition-colors ${
              lutName
                ? 'border-white text-white'
                : 'border-white/30 text-white/60 hover:border-white hover:text-white'
            }`}
          >
            <Upload className="h-6 w-6" strokeWidth={1.6} />
            <span className="font-mono text-[13px] font-semibold">LUT</span>
          </button>
          {lutName && (
            <button
              type="button"
              onClick={clearCustomLut}
              title="Remove custom LUT"
              aria-label="Remove custom LUT"
              className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center bg-black text-white/75 hover:bg-white hover:text-black"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <span className="mt-2 truncate text-[13px] font-medium text-white/55">
            {lutName ?? 'Import'}
          </span>
        </div>
      </div>

      {lutError && <div className="mt-2 text-[13px] text-[#e57373]">{lutError}</div>}
    </div>
  );
};
