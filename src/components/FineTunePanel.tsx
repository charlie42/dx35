import React, { useState } from 'react';
import { Upload, Trash2, BookmarkPlus, Check, RotateCcw } from 'lucide-react';
import { FILM_STOCKS, FILM_STOCK_LIST } from '../engine/filmStocks';
import {
  HSL_BAND_META,
  HSL_BAND_ORDER,
  type ColorWheelValue,
  type EditState,
  type HslBandKey,
  type SavedRecipe,
} from '../types/editor';
import { Slider } from './Slider';

export type FineTuneTab = 'film' | 'tone' | 'color' | 'light' | 'recipes';

interface FineTunePanelProps {
  state: EditState;
  onChange: (updater: (prev: EditState) => EditState) => void;
  onImportLut: (file: File) => void;
  onClearLut: () => void;
  lutError: string | null;
  recipes: SavedRecipe[];
  onSaveRecipe: (name: string) => void;
  onApplyRecipe: (recipe: SavedRecipe) => void;
  onDeleteRecipe: (id: string) => void;
}

const ToneWheelRow: React.FC<{
  label: string;
  value: ColorWheelValue;
  onChange: (next: ColorWheelValue) => void;
}> = ({ label, value, onChange }) => {
  const previewColor = `hsl(${value.hue}, ${Math.round(value.amount * 85)}%, 55%)`;
  return (
    <div className="rounded-md border border-white/[0.06] bg-white/[0.02] p-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/20"
            style={{ backgroundColor: value.amount > 0.01 ? previewColor : '#3f3f46' }}
          />
          <span className="text-[11px] font-medium text-[#d4d4d8]">{label}</span>
        </div>
        {value.amount > 0.01 && (
          <button
            type="button"
            onClick={() => onChange({ ...value, amount: 0 })}
            className="text-[10px] text-[#71717a] hover:text-white"
          >
            Clear
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Slider
          label="Hue"
          value={value.hue}
          min={0}
          max={360}
          step={1}
          defaultValue={label === 'Shadows' ? 215 : 40}
          format={(v) => `${Math.round(v)}°`}
          onChange={(hue) => onChange({ ...value, hue })}
        />
        <Slider
          label="Amount"
          value={value.amount}
          min={0}
          max={0.85}
          step={0.01}
          defaultValue={0}
          format={(v) => `${Math.round(v * 100)}`}
          onChange={(amount) => onChange({ ...value, amount })}
        />
      </div>
    </div>
  );
};

export const FineTunePanel: React.FC<FineTunePanelProps> = ({
  state,
  onChange,
  onImportLut,
  onClearLut,
  lutError,
  recipes,
  onSaveRecipe,
  onApplyRecipe,
  onDeleteRecipe,
}) => {
  const [tab, setTab] = useState<FineTuneTab>('tone');
  const [activeHslBand, setActiveHslBand] = useState<HslBandKey>('green');
  const [recipeName, setRecipeName] = useState('');
  const [savedToast, setSavedToast] = useState(false);

  const tabs: { id: FineTuneTab; label: string }[] = [
    { id: 'tone', label: 'Tone' },
    { id: 'color', label: 'Color' },
    { id: 'film', label: 'Film' },
    { id: 'light', label: 'Light' },
    { id: 'recipes', label: 'Recipes' },
  ];

  const handleSaveRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = recipeName.trim();
    if (!trimmed) return;
    onSaveRecipe(trimmed);
    setRecipeName('');
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1500);
  };

  const activeBandVal = state.hsl[activeHslBand];

  return (
    <div className="flex flex-col border-t border-white/[0.07] pt-3">
      {/* Segmented sub-tabs */}
      <div className="mb-3 grid grid-cols-5 gap-1 rounded-md bg-white/[0.04] p-0.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded py-1.5 text-[10px] font-medium uppercase tracking-wider transition-colors ${
              tab === t.id
                ? 'bg-white/[0.12] text-white'
                : 'text-[#8e8e93] hover:text-[#d4d4d8]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TONE TAB */}
      {tab === 'tone' && (
        <div className="flex flex-col gap-1">
          <Slider
            label="Exposure"
            value={state.exposure}
            min={-2.5}
            max={2.5}
            step={0.02}
            defaultValue={0}
            format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
            onChange={(exposure) => onChange((p) => ({ ...p, exposure }))}
          />
          <Slider
            label="Contrast"
            value={state.contrast}
            min={-1}
            max={1}
            step={0.01}
            onChange={(contrast) => onChange((p) => ({ ...p, contrast }))}
          />
          <Slider
            label="Highlights"
            value={state.highlights}
            min={-1}
            max={1}
            step={0.01}
            onChange={(highlights) => onChange((p) => ({ ...p, highlights }))}
          />
          <Slider
            label="Shadows"
            value={state.shadows}
            min={-1}
            max={1}
            step={0.01}
            onChange={(shadows) => onChange((p) => ({ ...p, shadows }))}
          />

          <div className="my-2 border-t border-white/[0.06] pt-2">
            <div className="mb-1 text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
              Editorial Range
            </div>
            <Slider
              label="White Ceiling"
              hint="Pulls peak whites smoothly down to calm paper-white"
              value={state.whiteCeiling}
              min={0.72}
              max={1.0}
              step={0.005}
              defaultValue={1.0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(whiteCeiling) => onChange((p) => ({ ...p, whiteCeiling }))}
            />
            <Slider
              label="Matte Black Floor"
              hint="Velvety matte ink lift in deep blacks"
              value={state.blackFloor}
              min={0.0}
              max={0.14}
              step={0.002}
              defaultValue={0.0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(blackFloor) => onChange((p) => ({ ...p, blackFloor }))}
            />
            <Slider
              label="Clarity"
              hint="Local midtone micro-contrast without HDR haloing"
              value={state.clarity}
              min={-1}
              max={1}
              step={0.01}
              onChange={(clarity) => onChange((p) => ({ ...p, clarity }))}
            />
            <Slider
              label="Vignette"
              value={state.vignette}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0}
              format={(v) => `${Math.round(v * 100)}`}
              onChange={(vignette) => onChange((p) => ({ ...p, vignette }))}
            />
          </div>
        </div>
      )}

      {/* COLOR TAB */}
      {tab === 'color' && (
        <div className="flex flex-col gap-1">
          <Slider
            label="Temperature"
            value={state.temperature}
            min={-1}
            max={1}
            step={0.01}
            onChange={(temperature) => onChange((p) => ({ ...p, temperature }))}
          />
          <Slider
            label="Tint"
            value={state.tint}
            min={-1}
            max={1}
            step={0.01}
            onChange={(tint) => onChange((p) => ({ ...p, tint }))}
          />
          <Slider
            label="Subtractive Density"
            hint="Deepens chromatic hues like real film dyes instead of neon saturation"
            value={state.density}
            min={-1}
            max={1}
            step={0.01}
            onChange={(density) => onChange((p) => ({ ...p, density }))}
          />
          <Slider
            label="Saturation"
            value={state.saturation}
            min={-1}
            max={1}
            step={0.01}
            onChange={(saturation) => onChange((p) => ({ ...p, saturation }))}
          />
          <Slider
            label="Vibrance"
            value={state.vibrance}
            min={-1}
            max={1}
            step={0.01}
            onChange={(vibrance) => onChange((p) => ({ ...p, vibrance }))}
          />
          <Slider
            label="Skin Tone"
            value={state.skinTone}
            min={-1}
            max={1}
            step={0.01}
            onChange={(skinTone) => onChange((p) => ({ ...p, skinTone }))}
          />

          {/* 3-Way Split Tone */}
          <div className="my-2 flex flex-col gap-2 border-t border-white/[0.06] pt-2.5">
            <div className="text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
              3-Way Color Balance
            </div>
            <ToneWheelRow
              label="Shadows"
              value={state.shadowTone}
              onChange={(shadowTone) => onChange((p) => ({ ...p, shadowTone }))}
            />
            <ToneWheelRow
              label="Midtones"
              value={state.midtoneTone}
              onChange={(midtoneTone) => onChange((p) => ({ ...p, midtoneTone }))}
            />
            <ToneWheelRow
              label="Highlights"
              value={state.highlightTone}
              onChange={(highlightTone) => onChange((p) => ({ ...p, highlightTone }))}
            />
          </div>

          {/* 8-Band Selective HSL + Per-Hue Density */}
          <div className="my-2 flex flex-col gap-2 border-t border-white/[0.06] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
                Selective Hue & Density
              </span>
              <span className="text-[10px] text-[#a1a1aa]">
                {HSL_BAND_META[activeHslBand].label}
              </span>
            </div>

            <div className="flex items-center justify-between gap-1 py-1">
              {HSL_BAND_ORDER.map((key) => {
                const meta = HSL_BAND_META[key];
                const v = state.hsl[key];
                const modified =
                  Math.abs(v.hue) > 0.01 || Math.abs(v.sat) > 0.01 || Math.abs(v.density) > 0.01;
                return (
                  <button
                    key={key}
                    type="button"
                    title={meta.label}
                    onClick={() => setActiveHslBand(key)}
                    className={`relative flex h-6 w-6 items-center justify-center rounded-full transition-transform ${
                      activeHslBand === key
                        ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#111113]'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: meta.swatch }}
                  >
                    {modified && (
                      <span className="h-1.5 w-1.5 rounded-full bg-white shadow" />
                    )}
                  </button>
                );
              })}
            </div>

            <Slider
              label="Hue Shift"
              value={activeBandVal.hue}
              min={-1}
              max={1}
              step={0.01}
              onChange={(hue) =>
                onChange((p) => ({
                  ...p,
                  hsl: { ...p.hsl, [activeHslBand]: { ...p.hsl[activeHslBand], hue } },
                }))
              }
            />
            <Slider
              label="Saturation"
              value={activeBandVal.sat}
              min={-1}
              max={1}
              step={0.01}
              onChange={(sat) =>
                onChange((p) => ({
                  ...p,
                  hsl: { ...p.hsl, [activeHslBand]: { ...p.hsl[activeHslBand], sat } },
                }))
              }
            />
            <Slider
              label="Color Density"
              hint="Darkens & deepens this specific hue like film dye"
              value={activeBandVal.density}
              min={-1}
              max={1}
              step={0.01}
              onChange={(density) =>
                onChange((p) => ({
                  ...p,
                  hsl: { ...p.hsl, [activeHslBand]: { ...p.hsl[activeHslBand], density } },
                }))
              }
            />
          </div>
        </div>
      )}

      {/* FILM TAB */}
      {tab === 'film' && (
        <div className="flex flex-col gap-2">
          <div className="text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
            Emulsion Stock (H&D Curves)
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {FILM_STOCK_LIST.map((stock) => {
              const active = state.filmStock === stock.id;
              return (
                <button
                  key={stock.id}
                  type="button"
                  onClick={() =>
                    onChange((p) => ({
                      ...p,
                      filmStock: stock.id,
                      filmStrength: stock.id === 'none' ? 0 : Math.max(p.filmStrength, 0.75),
                    }))
                  }
                  className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                    active
                      ? 'border-white/40 bg-white/[0.10] text-white'
                      : 'border-white/[0.06] bg-white/[0.02] text-[#a1a1aa] hover:border-white/20 hover:text-white'
                  }`}
                >
                  <span
                    className="flex h-6 w-7 shrink-0 items-center justify-center rounded font-mono text-[9px] font-semibold text-black"
                    style={{ backgroundColor: stock.accent }}
                  >
                    {stock.code}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium leading-tight">{stock.name}</div>
                    <div className="truncate text-[9px] text-[#71717a]">{stock.category}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {state.filmStock !== 'none' && (
            <div className="mt-1 flex flex-col gap-1 border-t border-white/[0.06] pt-2">
              <div className="rounded border border-white/[0.06] bg-white/[0.02] px-2 py-1.5 text-[10px] text-[#a1a1aa]">
                <span className="font-mono text-[9px] uppercase text-[#71717a]">Source · </span>
                {FILM_STOCKS[state.filmStock].dataSource}
              </div>
              <div className="mt-1 text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
                Film X Dynamics
              </div>
              <Slider
                label="Emulsion Strength"
                value={state.filmStrength}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.85}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(filmStrength) => onChange((p) => ({ ...p, filmStrength }))}
              />
              <Slider
                label="Character (Push / Pull)"
                hint="Non-linear exposure response & shadow/highlight crossover"
                value={state.filmCharacter}
                min={-1}
                max={1}
                step={0.01}
                onChange={(filmCharacter) => onChange((p) => ({ ...p, filmCharacter }))}
              />
              <Slider
                label="Scanner Warmth"
                hint="Frontier / Noritsu scanner lamp balance"
                value={state.filmWarmth}
                min={-1}
                max={1}
                step={0.01}
                onChange={(filmWarmth) => onChange((p) => ({ ...p, filmWarmth }))}
              />
            </div>
          )}

          <div className="mt-1 flex flex-col gap-1 border-t border-white/[0.06] pt-2">
            <div className="text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
              Optics & Texture
            </div>
            <Slider
              label="Halation"
              hint="Red-orange scatter glow around bright highlights"
              value={state.halation}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0}
              format={(v) => `${Math.round(v * 100)}`}
              onChange={(halation) => onChange((p) => ({ ...p, halation }))}
            />
            {state.halation > 0.01 && (
              <Slider
                label="Halation Threshold"
                value={state.halationThreshold}
                min={0.55}
                max={0.95}
                step={0.01}
                defaultValue={0.78}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(halationThreshold) => onChange((p) => ({ ...p, halationThreshold }))}
              />
            )}
            <Slider
              label="Film Grain"
              hint="Luminance-aware silver halide grain"
              value={state.grain}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0}
              format={(v) => `${Math.round(v * 100)}`}
              onChange={(grain) => onChange((p) => ({ ...p, grain }))}
            />
            {state.grain > 0.01 && (
              <Slider
                label="Grain Size"
                value={state.grainSize}
                min={0.6}
                max={4.0}
                step={0.05}
                defaultValue={1.15}
                format={(v) => `${v.toFixed(2)}x`}
                onChange={(grainSize) => onChange((p) => ({ ...p, grainSize }))}
              />
            )}
          </div>

          {/* 3D .cube or RawTherapee HaldCLUT .png loader */}
          <div className="mt-1 flex flex-col gap-2 border-t border-white/[0.06] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium uppercase tracking-widest text-[#71717a]">
                3D .CUBE / HaldCLUT
              </span>
              {state.lutName && (
                <button
                  type="button"
                  onClick={onClearLut}
                  className="text-[10px] text-red-400/80 hover:text-red-300"
                >
                  Remove
                </button>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-white/15 bg-white/[0.02] px-3 py-2 text-[11px] text-[#a1a1aa] transition-colors hover:border-white/30 hover:text-white">
              <Upload className="h-3.5 w-3.5" />
              <span className="truncate">
                {state.lutName ? `Loaded: ${state.lutName}` : 'Import .cube or HaldCLUT .png'}
              </span>
              <input
                type="file"
                accept=".cube,.png"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportLut(file);
                  e.target.value = '';
                }}
              />
            </label>

            {lutError && <p className="text-[10px] text-red-400">{lutError}</p>}

            {state.lutName && (
              <Slider
                label="LUT Strength"
                value={state.lutStrength}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.85}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(lutStrength) => onChange((p) => ({ ...p, lutStrength }))}
              />
            )}
          </div>
        </div>
      )}

      {/* LIGHT SHAPING TAB */}
      {tab === 'light' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium text-[#e4e4e7]">Directional Light Shaping</div>
              <div className="text-[10px] text-[#71717a]">
                Carve shadow slashes or soft sunbeams directly on canvas
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onChange((p) => ({
                  ...p,
                  lightShape: { ...p.lightShape, enabled: !p.lightShape.enabled },
                }))
              }
              className={`rounded-full px-3 py-1 text-[10px] font-medium uppercase tracking-wider transition-colors ${
                state.lightShape.enabled
                  ? 'bg-white text-black'
                  : 'bg-white/[0.08] text-[#a1a1aa] hover:text-white'
              }`}
            >
              {state.lightShape.enabled ? 'On' : 'Off'}
            </button>
          </div>

          {state.lightShape.enabled && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                {(['linear', 'radial'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      onChange((p) => ({
                        ...p,
                        lightShape: { ...p.lightShape, type: mode },
                      }))
                    }
                    className={`rounded border py-1.5 text-[11px] capitalize transition-colors ${
                      state.lightShape.type === mode
                        ? 'border-white/40 bg-white/[0.10] text-white'
                        : 'border-white/[0.06] bg-white/[0.02] text-[#8e8e93]'
                    }`}
                  >
                    {mode === 'linear' ? 'Linear Slash' : 'Radial Beam'}
                  </button>
                ))}
              </div>

              <Slider
                label="Light Exposure"
                value={state.lightShape.exposure}
                min={-2.0}
                max={2.0}
                step={0.02}
                defaultValue={-0.65}
                format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
                onChange={(exposure) =>
                  onChange((p) => ({ ...p, lightShape: { ...p.lightShape, exposure } }))
                }
              />
              <Slider
                label={state.lightShape.type === 'linear' ? 'Feather Softness' : 'Beam Radius'}
                value={state.lightShape.radius}
                min={0.12}
                max={1.1}
                step={0.01}
                defaultValue={0.55}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(radius) =>
                  onChange((p) => ({ ...p, lightShape: { ...p.lightShape, radius } }))
                }
              />
              {state.lightShape.type === 'linear' && (
                <Slider
                  label="Angle"
                  value={(state.lightShape.angle * 180) / Math.PI}
                  min={-180}
                  max={180}
                  step={1}
                  defaultValue={-34}
                  format={(v) => `${Math.round(v)}°`}
                  onChange={(deg) =>
                    onChange((p) => ({
                      ...p,
                      lightShape: { ...p.lightShape, angle: (deg * Math.PI) / 180 },
                    }))
                  }
                />
              )}
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onChange((p) => ({
                      ...p,
                      lightShape: { ...p.lightShape, invert: !p.lightShape.invert },
                    }))
                  }
                  className={`rounded border px-2.5 py-1 text-[10px] uppercase tracking-wider ${
                    state.lightShape.invert
                      ? 'border-white/40 bg-white/10 text-white'
                      : 'border-white/10 text-[#8e8e93] hover:text-white'
                  }`}
                >
                  Invert Mask
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChange((p) => ({
                      ...p,
                      lightShape: { ...p.lightShape, x: 0.5, y: 0.5, angle: -0.6, radius: 0.55 },
                    }))
                  }
                  className="flex items-center gap-1 text-[10px] text-[#71717a] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" /> Center
                </button>
              </div>
              <p className="text-[10px] leading-relaxed text-[#71717a]">
                Tip: Drag the white pin directly on the photo to reposition the light/shadow boundary.
              </p>
            </>
          )}
        </div>
      )}

      {/* RECIPES TAB */}
      {tab === 'recipes' && (
        <div className="flex flex-col gap-3">
          <form onSubmit={handleSaveRecipe} className="flex gap-1.5">
            <input
              type="text"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder="Recipe name (e.g. Sunday Cereal)"
              className="min-w-0 flex-1 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-white placeholder-[#636366] focus:border-white/30 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!recipeName.trim()}
              className="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[11px] font-medium text-black transition-opacity disabled:opacity-30"
            >
              {savedToast ? <Check className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
              Save
            </button>
          </form>

          {recipes.length === 0 ? (
            <div className="rounded-md border border-white/[0.06] bg-white/[0.02] p-4 text-center text-[11px] text-[#71717a]">
              No saved recipes yet. Dial in a look you love and save it here for 1-click reuse.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {recipes.map((recipe) => (
                <div
                  key={recipe.id}
                  className="flex items-center justify-between rounded-md border border-white/[0.07] bg-white/[0.02] px-2.5 py-2 hover:border-white/20"
                >
                  <button
                    type="button"
                    onClick={() => onApplyRecipe(recipe)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-[11px] font-medium text-[#ecece8]">
                      {recipe.name}
                    </div>
                    <div className="text-[9px] text-[#71717a]">
                      {recipe.state.filmStock !== 'none' ? recipe.state.filmStock.toUpperCase() : 'Custom'} ·{' '}
                      Ceiling {Math.round(recipe.state.whiteCeiling * 100)}% · Density{' '}
                      {Math.round(recipe.state.density * 100)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecipe(recipe.id)}
                    className="ml-2 p-1 text-[#636366] hover:text-red-400"
                    title="Delete recipe"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
