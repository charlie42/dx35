import type React from 'react';
import { ADJUST_TOOLS } from '../../../config/controls';
import { FILM_STOCKS } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { Keycap } from '../../Keycap';
import { getAdjustIcon } from './adjustIcons';

export const AdjustToolGrid: React.FC = () => {
  const editState = useEditorStore((s) => s.history.present);
  const adjustTool = useEditorStore((s) => s.focus.adjustTool);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setFocus = useEditorStore((s) => s.setFocus);
  const focusActiveFilmControls = useEditorStore((s) => s.focusActiveFilmControls);

  return (
    <div className="flex flex-col gap-3">
      {(editState.filmStock !== 'none' || editState.lutName) && (
        <button
          type="button"
          onClick={focusActiveFilmControls}
          title="Adjust active film emulation or LUT in Presets"
          className="flex items-center justify-between border border-white/20 bg-black px-3 py-2 text-left transition-colors hover:border-white"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-white">
              {editState.filmStock !== 'none' ? FILM_STOCKS[editState.filmStock].code : 'LUT'}
            </span>
            <span className="truncate text-[12px] font-medium text-white/75">
              {editState.filmStock !== 'none'
                ? FILM_STOCKS[editState.filmStock].name
                : editState.lutName}
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-white/55 tabular-nums">
            {editState.filmStock !== 'none'
              ? `${Math.round(editState.filmStrength * 100)}%`
              : `${Math.round(editState.lutStrength * 100)}%`}
          </span>
        </button>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        {ADJUST_TOOLS.map((tool) => {
          const active = adjustTool === tool.id;
          const modified = tool.isModified(editState);
          const badge = tool.badgeText?.(editState);
          return (
            <button
              key={tool.id}
              type="button"
              data-active={active}
              onClick={() => setFocus({ adjustTool: tool.id })}
              className={`relative flex h-[90px] flex-col items-center justify-center gap-2.5 border transition-colors ${
                active
                  ? 'border-white bg-white text-black'
                  : modified
                    ? 'border-white/40 bg-black text-white hover:border-white'
                    : 'border-white/15 bg-black text-white/60 hover:border-white/45 hover:text-white'
              }`}
            >
              {modified && !active && (
                <span className="absolute inset-x-0 top-0 h-[2px] bg-white" />
              )}
              {showHints && active && (
                <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
              )}
              {badge && (
                <span
                  className={`absolute top-2 right-2 font-mono text-[11px] font-medium tabular-nums ${
                    active ? 'text-black/75' : 'text-white/75'
                  }`}
                >
                  {badge}
                </span>
              )}
              {getAdjustIcon(tool.id)}
              <span className="text-[13px] font-medium">{tool.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
