import { Pipette, RotateCcw, Wand2 } from 'lucide-react';
import type React from 'react';
import {
  ADJUST_TOOLS,
  type AdjustToolId,
  type FilmParamId,
  GRAIN_PARAMS,
  getAvailableFilmParams,
  HALATION_PARAMS,
  HSL_AXES,
  type LightParam,
  SPLIT_AXES,
  SPLIT_ZONES,
} from '../../../config/controls';
import { FILM_STOCKS } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { HSL_BAND_META, HSL_BAND_ORDER, type HslBandKey } from '../../../types/editor';
import { Keycap } from '../../Keycap';

const SEGMENT_GROUP_CLS =
  'overflow-hidden rounded-[2px] border border-white/[0.12] divide-x divide-white/[0.1] bg-black';
const SEGMENT_ACTIVE = 'bg-[#f5f5f5] text-black';
const SEGMENT_IDLE = 'bg-black text-white/50 hover:bg-white/[0.05] hover:text-white';

const WhiteBalanceButtons: React.FC<{ variant: 'presets' | 'adjust' }> = ({ variant }) => {
  const eyedropperActive = useEditorStore((s) => s.eyedropperActive);
  const applyAutoWb = useEditorStore((s) => s.applyAutoWb);
  const toggleEyedropper = useEditorStore((s) => s.toggleEyedropper);

  const heightCls = variant === 'presets' ? 'h-9' : 'h-8';

  return (
    <div className="grid grid-cols-2 gap-1.5">
      <button
        type="button"
        onClick={applyAutoWb}
        className={`flex items-center justify-center gap-1.5 rounded-[2px] border border-white/[0.12] bg-white/[0.02] text-[12px] font-medium text-white/75 transition-colors duration-150 hover:border-white/35 hover:bg-white/[0.06] hover:text-white active:bg-[#f5f5f5] active:text-black ${heightCls}`}
      >
        <Wand2 className="h-3.5 w-3.5" strokeWidth={1.6} />
        <span>Auto WB</span>
      </button>
      <button
        type="button"
        onClick={toggleEyedropper}
        className={`flex items-center justify-center gap-1.5 rounded-[2px] border text-[12px] font-medium transition-colors duration-150 ${heightCls} ${
          eyedropperActive
            ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
            : 'border-white/[0.12] bg-white/[0.02] text-white/75 hover:border-white/35 hover:bg-white/[0.06] hover:text-white'
        }`}
      >
        <Pipette className="h-3.5 w-3.5" strokeWidth={1.6} />
        <span>WB Pick</span>
      </button>
    </div>
  );
};

const ToolResetButton: React.FC<{ toolId: AdjustToolId }> = ({ toolId }) => {
  const editState = useEditorStore((s) => s.history.present);
  const resetAdjustTool = useEditorStore((s) => s.resetAdjustTool);
  const tool = ADJUST_TOOLS.find((t) => t.id === toolId);
  if (!tool?.isModified(editState)) return null;

  return (
    <button
      type="button"
      onClick={() => resetAdjustTool(toolId)}
      title={`Reset all ${tool.label} adjustments`}
      aria-label={`Reset all ${tool.label} adjustments`}
      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[2px] border border-white/[0.12] bg-black text-white/55 transition-colors duration-150 hover:border-white/40 hover:bg-white/[0.07] hover:text-white"
    >
      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.6} />
    </button>
  );
};

const SplitToneControls: React.FC = () => {
  const editState = useEditorStore((s) => s.history.present);
  const splitZone = useEditorStore((s) => s.focus.splitZone);
  const splitAxis = useEditorStore((s) => s.focus.splitAxis);
  const setFocus = useEditorStore((s) => s.setFocus);

  return (
    <div className="flex flex-col gap-1.5">
      <div className={`grid grid-cols-3 ${SEGMENT_GROUP_CLS}`}>
        {SPLIT_ZONES.map((z) => {
          const val = editState[z.id];
          const active = splitZone === z.id;
          const swatch =
            val.amount > 0.01
              ? `hsl(${val.hue}, ${Math.round(val.amount * 85)}%, 55%)`
              : 'transparent';
          return (
            <button
              key={z.id}
              type="button"
              onClick={() => setFocus({ splitZone: z.id })}
              className={`flex h-8 items-center justify-center gap-1.5 text-[11.5px] font-medium transition-colors duration-150 ${
                active ? SEGMENT_ACTIVE : SEGMENT_IDLE
              }`}
            >
              <span
                className="h-2 w-2 rounded-full border border-current/35"
                style={{ backgroundColor: swatch }}
              />
              <span>{z.label}</span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1.5">
        <div className={`grid flex-1 grid-cols-2 ${SEGMENT_GROUP_CLS}`}>
          {SPLIT_AXES.map((ax) => (
            <button
              key={ax}
              type="button"
              onClick={() => setFocus({ splitAxis: ax })}
              className={`h-8 text-[12px] font-medium capitalize transition-colors duration-150 ${
                splitAxis === ax ? SEGMENT_ACTIVE : SEGMENT_IDLE
              }`}
            >
              {ax}
            </button>
          ))}
        </div>
        <ToolResetButton toolId="splitTone" />
      </div>
    </div>
  );
};

const HslControls: React.FC = () => {
  const hsl = useEditorStore((s) => s.history.present.hsl);
  const hslBand = useEditorStore((s) => s.focus.hslBand);
  const hslAxis = useEditorStore((s) => s.focus.hslAxis);
  const setFocus = useEditorStore((s) => s.setFocus);

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-8 gap-1.5">
        {HSL_BAND_ORDER.map((band: HslBandKey) => {
          const meta = HSL_BAND_META[band];
          const bVal = hsl[band];
          const modified =
            Math.abs(bVal.hue) > 0.01 || Math.abs(bVal.sat) > 0.01 || Math.abs(bVal.density) > 0.01;
          const active = hslBand === band;
          return (
            <button
              key={band}
              type="button"
              title={meta.label}
              onClick={() => setFocus({ hslBand: band })}
              className={`flex h-7 items-center justify-center rounded-[2px] transition-all duration-150 ${
                active
                  ? 'ring-[1.5px] ring-white ring-offset-2 ring-offset-black'
                  : 'opacity-70 hover:opacity-100'
              }`}
              style={{ backgroundColor: meta.swatch }}
            >
              {modified && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1.5">
        <div className={`grid flex-1 grid-cols-3 ${SEGMENT_GROUP_CLS}`}>
          {HSL_AXES.map((ax) => (
            <button
              key={ax.id}
              type="button"
              onClick={() => setFocus({ hslAxis: ax.id })}
              className={`h-8 text-[12px] font-medium transition-colors duration-150 ${
                hslAxis === ax.id ? SEGMENT_ACTIVE : SEGMENT_IDLE
              }`}
            >
              {ax.label}
            </button>
          ))}
        </div>
        <ToolResetButton toolId="hsl" />
      </div>
    </div>
  );
};

const LightShapeControls: React.FC = () => {
  const lightShape = useEditorStore((s) => s.history.present.lightShape);
  const lightParam = useEditorStore((s) => s.focus.lightParam);
  const setFocus = useEditorStore((s) => s.setFocus);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);
  const updateEditState = useEditorStore((s) => s.updateEditState);

  const params: { id: LightParam; label: string }[] = [
    { id: 'exposure', label: 'Exposure' },
    { id: 'radius', label: lightShape.type === 'linear' ? 'Feather' : 'Radius' },
    ...(lightShape.type === 'linear' ? [{ id: 'angle' as LightParam, label: 'Angle' }] : []),
  ];

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            pushSnapshot();
            updateEditState((p) => {
              const enabling = !p.lightShape.enabled;
              const crop = p.geometry.crop;
              const inCrop =
                p.lightShape.x >= crop.x &&
                p.lightShape.x <= crop.x + crop.w &&
                p.lightShape.y >= crop.y &&
                p.lightShape.y <= crop.y + crop.h;
              return {
                ...p,
                activeLook: p.activeLook === 'original' ? 'custom' : p.activeLook,
                lightShape: {
                  ...p.lightShape,
                  enabled: enabling,
                  ...(enabling && !inCrop
                    ? { x: crop.x + crop.w * 0.5, y: crop.y + crop.h * 0.5 }
                    : {}),
                },
              };
            });
          }}
          className={`h-8 flex-1 rounded-[2px] border text-[12px] font-medium transition-colors duration-150 ${
            lightShape.enabled
              ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
              : 'border-white/[0.14] bg-white/[0.02] text-white/80 hover:border-white/35 hover:text-white'
          }`}
        >
          {lightShape.enabled ? 'Light On' : 'Enable Light'}
        </button>

        {lightShape.enabled && (
          <>
            <button
              type="button"
              onClick={() => {
                pushSnapshot();
                const nextType = lightShape.type === 'linear' ? 'radial' : 'linear';
                if (nextType === 'radial' && lightParam === 'angle') {
                  setFocus({ lightParam: 'exposure' });
                }
                updateEditState((p) => ({
                  ...p,
                  lightShape: {
                    ...p.lightShape,
                    type: p.lightShape.type === 'linear' ? 'radial' : 'linear',
                  },
                }));
              }}
              className="h-8 rounded-[2px] border border-white/[0.14] bg-black px-2.5 text-[12px] font-medium text-white/80 transition-colors hover:border-white/35 hover:text-white"
            >
              {lightShape.type === 'linear' ? 'Linear' : 'Radial'}
            </button>
            <button
              type="button"
              onClick={() => {
                pushSnapshot();
                updateEditState((p) => ({
                  ...p,
                  lightShape: { ...p.lightShape, invert: !p.lightShape.invert },
                }));
              }}
              className={`h-8 rounded-[2px] border px-2.5 text-[12px] font-medium transition-colors ${
                lightShape.invert
                  ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                  : 'border-white/[0.14] bg-black text-white/65 hover:border-white/35 hover:text-white'
              }`}
            >
              Invert
            </button>
            <button
              type="button"
              title="Center light pin"
              onClick={() => {
                pushSnapshot();
                updateEditState((p) => ({
                  ...p,
                  lightShape: {
                    ...p.lightShape,
                    x: p.geometry.crop.x + p.geometry.crop.w * 0.5,
                    y: p.geometry.crop.y + p.geometry.crop.h * 0.5,
                    angle: -0.6,
                    radius: 0.55,
                  },
                }));
              }}
              className="flex h-8 w-8 items-center justify-center rounded-[2px] border border-white/[0.14] bg-black text-white/60 transition-colors hover:border-white/35 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {lightShape.enabled && (
        <div className={`flex ${SEGMENT_GROUP_CLS}`}>
          {params.map((lp) => (
            <button
              key={lp.id}
              type="button"
              onClick={() => setFocus({ lightParam: lp.id })}
              className={`h-8 flex-1 text-[12px] font-medium transition-colors duration-150 ${
                lightParam === lp.id ? SEGMENT_ACTIVE : SEGMENT_IDLE
              }`}
            >
              {lp.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const SubControlPanel: React.FC = () => {
  const editState = useEditorStore((s) => s.history.present);
  const focus = useEditorStore((s) => s.focus);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const setFocus = useEditorStore((s) => s.setFocus);

  const filmParams = getAvailableFilmParams(editState);
  const activeFilmParam: FilmParamId = filmParams.some((p) => p.id === focus.filmParam)
    ? focus.filmParam
    : (filmParams[0]?.id ?? 'filmStrength');

  const activeStock = editState.filmStock !== 'none' ? FILM_STOCKS[editState.filmStock] : null;

  const showFilmSubControls =
    focus.mode === 'presets' && focus.presetControl === 'film' && filmParams.length > 0;

  const showAdjustSubControls =
    focus.mode === 'adjust' &&
    (focus.adjustTool === 'temperature' ||
      focus.adjustTool === 'tint' ||
      focus.adjustTool === 'splitTone' ||
      focus.adjustTool === 'hsl' ||
      focus.adjustTool === 'light' ||
      focus.adjustTool === 'grain' ||
      focus.adjustTool === 'halation');

  const showPresetsWbBar = focus.mode === 'presets' && !showFilmSubControls;

  if (!showFilmSubControls && !showAdjustSubControls && !showPresetsWbBar) {
    return null;
  }

  return (
    <div className="relative shrink-0 border-t border-white/[0.08] bg-black px-4 py-3">
      {showHints && (showFilmSubControls || showAdjustSubControls) && (
        <Keycap className="absolute -top-2.5 right-4 z-20">Enter</Keycap>
      )}

      {showFilmSubControls && (
        <div className="flex flex-col gap-2">
          {activeStock && (
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="shrink-0 font-mono font-medium text-white/75">
                {activeStock.name}
              </span>
              <span className="truncate text-white/32">{activeStock.description}</span>
            </div>
          )}
          <div className={`flex ${SEGMENT_GROUP_CLS}`}>
            {filmParams.map((fp) => (
              <button
                key={fp.id}
                type="button"
                onClick={() => setFocus({ presetControl: 'film', filmParam: fp.id })}
                className={`h-8 flex-1 px-2 text-[11.5px] font-medium transition-colors duration-150 ${
                  activeFilmParam === fp.id ? SEGMENT_ACTIVE : SEGMENT_IDLE
                }`}
              >
                {fp.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {showPresetsWbBar && <WhiteBalanceButtons variant="presets" />}

      {focus.mode === 'adjust' &&
        (focus.adjustTool === 'temperature' || focus.adjustTool === 'tint') && (
          <WhiteBalanceButtons variant="adjust" />
        )}

      {focus.mode === 'adjust' && focus.adjustTool === 'splitTone' && <SplitToneControls />}

      {focus.mode === 'adjust' && focus.adjustTool === 'hsl' && <HslControls />}

      {focus.mode === 'adjust' && focus.adjustTool === 'light' && <LightShapeControls />}

      {focus.mode === 'adjust' && focus.adjustTool === 'grain' && (
        <div className="flex items-center gap-1.5">
          <div className={`grid flex-1 grid-cols-3 ${SEGMENT_GROUP_CLS}`}>
            {GRAIN_PARAMS.map((gp) => (
              <button
                key={gp.id}
                type="button"
                onClick={() => setFocus({ grainParam: gp.id })}
                className={`h-8 text-[12px] font-medium transition-colors duration-150 ${
                  focus.grainParam === gp.id ? SEGMENT_ACTIVE : SEGMENT_IDLE
                }`}
              >
                {gp.label}
              </button>
            ))}
          </div>
          <ToolResetButton toolId="grain" />
        </div>
      )}

      {focus.mode === 'adjust' && focus.adjustTool === 'halation' && (
        <div className="flex items-center gap-1.5">
          <div className={`grid flex-1 grid-cols-2 ${SEGMENT_GROUP_CLS}`}>
            {HALATION_PARAMS.map((hp) => (
              <button
                key={hp.id}
                type="button"
                onClick={() => setFocus({ halationParam: hp.id })}
                className={`h-8 text-[12px] font-medium transition-colors duration-150 ${
                  focus.halationParam === hp.id ? SEGMENT_ACTIVE : SEGMENT_IDLE
                }`}
              >
                {hp.label}
              </button>
            ))}
          </div>
          <ToolResetButton toolId="halation" />
        </div>
      )}
    </div>
  );
};
