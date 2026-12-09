import { Pipette, RotateCcw, Wand2 } from 'lucide-react';
import type React from 'react';
import {
  type FilmParamId,
  GRAIN_PARAMS,
  getAvailableFilmParams,
  HALATION_PARAMS,
  HSL_AXES,
  type LightParam,
  SPLIT_AXES,
  SPLIT_ZONES,
} from '../../../config/controls';
import { useEditorStore } from '../../../state/useEditorStore';
import { HSL_BAND_META, HSL_BAND_ORDER, type HslBandKey } from '../../../types/editor';
import { Keycap } from '../../Keycap';

const WhiteBalanceButtons: React.FC<{ variant: 'presets' | 'adjust' }> = ({ variant }) => {
  const eyedropperActive = useEditorStore((s) => s.eyedropperActive);
  const applyAutoWb = useEditorStore((s) => s.applyAutoWb);
  const toggleEyedropper = useEditorStore((s) => s.toggleEyedropper);

  const heightCls = variant === 'presets' ? 'h-12 font-semibold' : 'h-11 font-medium';
  const baseCls =
    variant === 'presets'
      ? 'border-white/25 bg-black text-white hover:border-white active:bg-white active:text-black'
      : 'border-white/20 bg-black text-white/80 hover:border-white hover:text-white';
  const idlePickCls =
    variant === 'presets'
      ? 'border-white/25 bg-black text-white hover:border-white'
      : 'border-white/20 bg-black text-white/80 hover:border-white hover:text-white';

  return (
    <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        onClick={applyAutoWb}
        className={`flex items-center justify-center gap-2 border text-[13px] transition-colors ${heightCls} ${baseCls}`}
      >
        <Wand2 className="h-4 w-4" strokeWidth={variant === 'presets' ? 1.6 : 2} />
        <span>Auto WB</span>
      </button>
      <button
        type="button"
        onClick={toggleEyedropper}
        className={`flex items-center justify-center gap-2 border text-[13px] transition-colors ${heightCls} ${
          eyedropperActive ? 'border-white bg-white text-black' : idlePickCls
        }`}
      >
        <Pipette className="h-4 w-4" strokeWidth={variant === 'presets' ? 1.6 : 2} />
        <span>WB Pick</span>
      </button>
    </div>
  );
};

const SplitToneControls: React.FC = () => {
  const editState = useEditorStore((s) => s.history.present);
  const splitZone = useEditorStore((s) => s.focus.splitZone);
  const splitAxis = useEditorStore((s) => s.focus.splitAxis);
  const setFocus = useEditorStore((s) => s.setFocus);

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2">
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
              className={`flex h-11 items-center justify-center gap-1.5 border text-[12px] font-semibold transition-colors ${
                active
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
              }`}
            >
              <span
                className="h-2.5 w-2.5 border border-current/40"
                style={{ backgroundColor: swatch }}
              />
              <span>{z.label}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {SPLIT_AXES.map((ax) => (
          <button
            key={ax}
            type="button"
            onClick={() => setFocus({ splitAxis: ax })}
            className={`h-11 border text-[13px] font-semibold capitalize transition-colors ${
              splitAxis === ax
                ? 'border-white bg-white text-black'
                : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
            }`}
          >
            {ax}
          </button>
        ))}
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
    <div className="flex flex-col gap-2.5">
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
              className={`flex h-9 items-center justify-center transition-all ${
                active
                  ? 'ring-2 ring-white ring-offset-1 ring-offset-black'
                  : 'opacity-75 hover:opacity-100'
              }`}
              style={{ backgroundColor: meta.swatch }}
            >
              {modified && <span className="h-2 w-2 bg-white" />}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {HSL_AXES.map((ax) => (
          <button
            key={ax.id}
            type="button"
            onClick={() => setFocus({ hslAxis: ax.id })}
            className={`h-11 border text-[13px] font-semibold transition-colors ${
              hslAxis === ax.id
                ? 'border-white bg-white text-black'
                : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
            }`}
          >
            {ax.label}
          </button>
        ))}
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
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            pushSnapshot();
            updateEditState((p) => ({
              ...p,
              activeLook: p.activeLook === 'original' ? 'custom' : p.activeLook,
              lightShape: { ...p.lightShape, enabled: !p.lightShape.enabled },
            }));
          }}
          className={`h-11 flex-1 border text-[13px] font-semibold transition-colors ${
            lightShape.enabled
              ? 'border-white bg-white text-black'
              : 'border-white/25 bg-black text-white hover:border-white'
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
              className="h-11 border border-white/25 bg-black px-3.5 text-[13px] font-medium text-white hover:border-white"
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
              className={`h-11 border px-3 text-[13px] font-medium ${
                lightShape.invert
                  ? 'border-white bg-white text-black'
                  : 'border-white/25 bg-black text-white/75 hover:border-white hover:text-white'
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
                    x: 0.5,
                    y: 0.5,
                    angle: -0.6,
                    radius: 0.55,
                  },
                }));
              }}
              className="flex h-11 w-11 items-center justify-center border border-white/25 bg-black text-white/75 hover:border-white hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      {lightShape.enabled && (
        <div className="flex gap-2">
          {params.map((lp) => (
            <button
              key={lp.id}
              type="button"
              onClick={() => setFocus({ lightParam: lp.id })}
              className={`h-11 flex-1 border text-[13px] font-semibold transition-colors ${
                lightParam === lp.id
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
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
    <div className="relative shrink-0 border-t border-white/15 bg-black p-4">
      {showHints && (showFilmSubControls || showAdjustSubControls) && (
        <Keycap className="absolute -top-2.5 right-4 z-20">Enter</Keycap>
      )}

      {showFilmSubControls && (
        <div className="flex gap-2">
          {filmParams.map((fp) => (
            <button
              key={fp.id}
              type="button"
              onClick={() => setFocus({ presetControl: 'film', filmParam: fp.id })}
              className={`h-11 flex-1 border px-2 text-[12px] font-semibold transition-colors ${
                activeFilmParam === fp.id
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
              }`}
            >
              {fp.label}
            </button>
          ))}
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
        <div className="grid grid-cols-3 gap-2">
          {GRAIN_PARAMS.map((gp) => (
            <button
              key={gp.id}
              type="button"
              onClick={() => setFocus({ grainParam: gp.id })}
              className={`h-11 border text-[13px] font-semibold transition-colors ${
                focus.grainParam === gp.id
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
              }`}
            >
              {gp.label}
            </button>
          ))}
        </div>
      )}

      {focus.mode === 'adjust' && focus.adjustTool === 'halation' && (
        <div className="grid grid-cols-2 gap-2">
          {HALATION_PARAMS.map((hp) => (
            <button
              key={hp.id}
              type="button"
              onClick={() => setFocus({ halationParam: hp.id })}
              className={`h-11 border text-[13px] font-semibold transition-colors ${
                focus.halationParam === hp.id
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
              }`}
            >
              {hp.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
