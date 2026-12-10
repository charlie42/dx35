import type React from 'react';
import { ADJUST_TOOL_GROUPS, isAdjustGroupModified } from '../../../config/controls';
import { FILM_STOCKS } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { Keycap } from '../../Keycap';
import { getAdjustIcon } from './adjustIcons';

export const AdjustToolGrid: React.FC = () => {
  const editState = useEditorStore((s) => s.history.present);
  const adjustTool = useEditorStore((s) => s.focus.adjustTool);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setFocus = useEditorStore((s) => s.setFocus);
  const resetAdjustTool = useEditorStore((s) => s.resetAdjustTool);
  const resetAdjustGroup = useEditorStore((s) => s.resetAdjustGroup);
  const focusActiveFilmControls = useEditorStore((s) => s.focusActiveFilmControls);

  return (
    <div className="flex flex-col gap-5">
      {(editState.filmStock !== 'none' || editState.lutName) && (
        <button
          type="button"
          onClick={focusActiveFilmControls}
          title="Adjust active film emulation or LUT in Presets"
          className="flex items-center justify-between rounded-[2px] border border-white/[0.1] bg-white/[0.025] px-2.5 py-2 text-left transition-colors duration-150 hover:border-white/30 hover:bg-white/[0.05]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono text-[10.5px] font-medium tracking-[0.08em] text-[#f5f5f5]">
              {editState.filmStock !== 'none' ? FILM_STOCKS[editState.filmStock].code : 'LUT'}
            </span>
            <span className="truncate text-[12px] text-white/60">
              {editState.filmStock !== 'none'
                ? FILM_STOCKS[editState.filmStock].name
                : editState.lutName}
            </span>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] text-white/45 tabular-nums">
            {editState.filmStock !== 'none'
              ? `${Math.round(editState.filmStrength * 100)}%`
              : `${Math.round(editState.lutStrength * 100)}%`}
          </span>
        </button>
      )}

      {ADJUST_TOOL_GROUPS.map((group, groupIdx) => {
        const groupModified = isAdjustGroupModified(editState, group.id);
        return (
          <div
            key={group.id}
            className={groupIdx > 0 ? 'border-t border-white/[0.07] pt-4' : undefined}
          >
            <div className="mb-2.5 flex items-baseline justify-between">
              <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
                {group.label}
              </span>
              {groupModified ? (
                <button
                  type="button"
                  onClick={() => resetAdjustGroup(group.id)}
                  title={`Reset all ${group.label} adjustments`}
                  className="text-[10.5px] font-medium text-white/40 transition-colors hover:text-white"
                >
                  Reset
                </button>
              ) : groupIdx === 0 ? (
                <span className="text-[10.5px] text-white/25">Double-click resets</span>
              ) : null}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {group.tools.map((tool) => {
                const active = adjustTool === tool.id;
                const modified = tool.isModified(editState);
                const badge = tool.badgeText?.(editState);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-active={active}
                    title={modified ? `${tool.label} · Double-click to reset` : tool.label}
                    onClick={() => setFocus({ adjustTool: tool.id })}
                    onDoubleClick={() => {
                      if (modified) resetAdjustTool(tool.id);
                    }}
                    className={`relative flex h-[70px] flex-col items-center justify-center gap-1.5 rounded-[2px] border transition-colors duration-150 focus-visible:outline-none ${
                      active
                        ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                        : modified
                          ? 'border-white/[0.16] bg-white/[0.04] text-[#f5f5f5] hover:border-white/40 hover:bg-white/[0.07]'
                          : 'border-white/[0.06] bg-white/[0.02] text-white/50 hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-white/90'
                    }`}
                  >
                    {modified && !active && (
                      <span className="absolute inset-x-0 top-0 h-[1.5px] bg-white/80" />
                    )}
                    {showHints && active && (
                      <Keycap className="absolute top-1 left-1 z-20">← →</Keycap>
                    )}
                    {badge && (
                      <span
                        className={`absolute top-1.5 right-1.5 font-mono text-[9.5px] font-medium tabular-nums ${
                          active ? 'text-black/65' : 'text-white/60'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                    {getAdjustIcon(tool.id)}
                    <span className="text-[11.5px] font-medium tracking-[0.005em]">
                      {tool.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
