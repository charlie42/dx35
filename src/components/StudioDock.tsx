import React, { useEffect, useRef, useState } from 'react';
import {
  Aperture,
  ArrowDownToLine,
  BookmarkPlus,
  Check,
  CircleDot,
  Contrast,
  Droplet,
  ImagePlus,
  Layers,
  Moon,
  Palette,
  Pipette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  SunDim,
  SunMedium,
  Thermometer,
  Trash2,
  Triangle,
  Upload,
  User,
  Wand2,
  X,
} from 'lucide-react';
import { SMART_LOOKS } from '../engine/adaptiveLooks';
import { FILM_STOCKS, FILM_STOCK_LIST } from '../engine/filmStocks';
import {
  HSL_BAND_META,
  HSL_BAND_ORDER,
  type EditState,
  type FilmStockId,
  type HslBandKey,
  type ImageStats,
  type SavedRecipe,
  type SmartLookId,
} from '../types/editor';
import {
  ADJUST_TOOLS,
  getAvailableFilmParams,
  STUDIO_MODES,
  type AdjustToolId,
  type FilmParamId,
  type HslAxis,
  type LightParam,
  type SplitAxis,
  type SplitZone,
  type StudioFocusState,
  type WbParam,
} from './studioConfig';

interface StudioDockProps {
  state: EditState;
  focus: StudioFocusState;
  onFocusChange: (patch: Partial<StudioFocusState>) => void;
  onStateChange: (updater: (prev: EditState) => EditState) => void;
  onScrubberStart: () => void;
  onSelectLook: (lookId: SmartLookId) => void;
  onSelectFilmStock: (stockId: FilmStockId) => void;
  onAutoWb: () => void;
  eyedropperActive: boolean;
  onToggleEyedropper: () => void;
  onImportLut: (file: File) => void;
  onClearLut: () => void;
  lutError: string | null;
  refThumbUrl: string | null;
  refName: string | null;
  refStats: ImageStats | null;
  onPickReference: () => void;
  onDropReference: (file: File) => void;
  onReapplyReference: () => void;
  onClearReference: () => void;
  recipes: SavedRecipe[];
  selectedRecipeIdx: number;
  onSelectRecipeIdx: (idx: number) => void;
  onSaveRecipe: (name: string) => void;
  onApplyRecipe: (recipe: SavedRecipe) => void;
  onDeleteRecipe: (id: string) => void;
}

const LOOK_TILE_STYLE: Record<
  SmartLookId,
  { bg: string; isBW?: boolean; isOriginal?: boolean }
> = {
  original: { bg: '#000000', isOriginal: true },
  restore_dim: { bg: '#5a5248' },
  dense_natural: { bg: '#2c5c3e' },
  soft_editorial: { bg: '#7d6e5a' },
  cereal_pop: { bg: '#9e3329' },
  kodachrome_slide: { bg: '#914b22' },
  matte_lowkey: { bg: '#223142' },
  portra_warm: { bg: '#9c6b42' },
  fuji_crisp: { bg: '#236146' },
  cinestill_night: { bg: '#8c2c2b' },
  fomapan_400: { bg: '#000000', isBW: true },
  mono_editorial: { bg: '#000000', isBW: true },
  pushed_3200: { bg: '#000000', isBW: true },
};

const FILM_TILE_STYLE: Record<
  FilmStockId,
  { bg: string; isBW?: boolean; isRaw?: boolean }
> = {
  none: { bg: '#000000', isRaw: true },
  portra400: { bg: '#9c6b42' },
  portra160: { bg: '#8f6f54' },
  gold200: { bg: '#9c7822' },
  kodachrome64: { bg: '#993326' },
  superia400: { bg: '#266944' },
  pro400h: { bg: '#326e5e' },
  provia100f: { bg: '#27548a' },
  cinestill800t: { bg: '#8c2c2b' },
  fomapan400: { bg: '#000000', isBW: true },
  trix400: { bg: '#000000', isBW: true },
  hp5: { bg: '#000000', isBW: true },
  delta3200: { bg: '#000000', isBW: true },
};

function getAdjustIcon(id: AdjustToolId): React.ReactNode {
  const cls = 'h-6 w-6';
  switch (id) {
    case 'exposure':
      return <Sun className={cls} strokeWidth={1.6} />;
    case 'density':
      return <Droplet className={cls} strokeWidth={1.6} />;
    case 'contrast':
      return <Contrast className={cls} strokeWidth={1.6} />;
    case 'highlights':
      return <SunDim className={cls} strokeWidth={1.6} />;
    case 'shadows':
      return <Moon className={cls} strokeWidth={1.6} />;
    case 'wb':
      return <Thermometer className={cls} strokeWidth={1.6} />;
    case 'whiteCeiling':
      return <ArrowDownToLine className={cls} strokeWidth={1.6} />;
    case 'blackFloor':
      return <Layers className={cls} strokeWidth={1.6} />;
    case 'clarity':
      return <Triangle className={cls} strokeWidth={1.6} />;
    case 'saturation':
      return <CircleDot className={cls} strokeWidth={1.6} />;
    case 'vibrance':
      return <Sparkles className={cls} strokeWidth={1.6} />;
    case 'skinTone':
      return <User className={cls} strokeWidth={1.6} />;
    case 'splitTone':
      return <Palette className={cls} strokeWidth={1.6} />;
    case 'hsl':
      return <SlidersHorizontal className={cls} strokeWidth={1.6} />;
    case 'light':
      return <SunMedium className={cls} strokeWidth={1.6} />;
    case 'vignette':
      return <Aperture className={cls} strokeWidth={1.6} />;
  }
}

export const StudioDock: React.FC<StudioDockProps> = ({
  state,
  focus,
  onFocusChange,
  onStateChange,
  onScrubberStart,
  onSelectLook,
  onSelectFilmStock,
  onAutoWb,
  eyedropperActive,
  onToggleEyedropper,
  onImportLut,
  onClearLut,
  lutError,
  refThumbUrl,
  refName,
  refStats,
  onPickReference,
  onDropReference,
  onReapplyReference,
  onClearReference,
  recipes,
  selectedRecipeIdx,
  onSelectRecipeIdx,
  onSaveRecipe,
  onApplyRecipe,
  onDeleteRecipe,
}) => {
  const [recipeName, setRecipeName] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);
  const [isDraggingRef, setIsDraggingRef] = useState(false);
  const lutInputRef = useRef<HTMLInputElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  const filmParams = getAvailableFilmParams(state);
  const activeFilmParam: FilmParamId = filmParams.some((p) => p.id === focus.filmParam)
    ? focus.filmParam
    : filmParams[0]?.id ?? 'grain';

  const activeScrollKey =
    focus.mode === 'looks'
      ? `look-${state.activeLook}`
      : focus.mode === 'adjust'
        ? `adj-${focus.adjustTool}`
        : focus.mode === 'film'
          ? `film-${state.filmStock}`
          : `rec-${selectedRecipeIdx}`;

  useEffect(() => {
    const container = gridContainerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>('[data-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeScrollKey]);

  const handleSaveRecipeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = recipeName.trim();
    if (!trimmed) return;
    onSaveRecipe(trimmed);
    setRecipeName('');
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1400);
  };

  const showBottomSubPanel =
    focus.mode === 'looks' ||
    focus.mode === 'film' ||
    (focus.mode === 'adjust' &&
      (focus.adjustTool === 'wb' ||
        focus.adjustTool === 'splitTone' ||
        focus.adjustTool === 'hsl' ||
        focus.adjustTool === 'light'));

  return (
    <aside className="flex max-h-[46vh] w-full shrink-0 flex-col border-t border-white/15 bg-black md:max-h-none md:w-[356px] md:border-t-0 md:border-l lg:w-[388px]">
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

      {/* TOP: 4 Large Pure-Black Mode Tabs */}
      <nav
        aria-label="Editor sections"
        className="grid h-14 shrink-0 grid-cols-4 border-b border-white/15 bg-black"
      >
        {STUDIO_MODES.map((m) => {
          const active = focus.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              tabIndex={-1}
              onClick={() => onFocusChange({ mode: m.id })}
              className={`relative flex items-center justify-center bg-black text-[13px] font-semibold tracking-[0.04em] transition-colors ${
                active ? 'text-white' : 'text-white/40 hover:text-white/80'
              }`}
            >
              <span>{m.label}</span>
              {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-white" />}
            </button>
          );
        })}
      </nav>

      {/* MIDDLE: Full-Height Vertical Grid (large squares, legible typography) */}
      <div
        ref={gridContainerRef}
        className="min-h-0 flex-1 overflow-y-auto bg-black px-4 py-4"
      >
        {/* LOOKS GRID */}
        {focus.mode === 'looks' && (
          <div className="grid grid-cols-3 gap-3">
            {SMART_LOOKS.map((look) => {
              const active = state.activeLook === look.id;
              const style = LOOK_TILE_STYLE[look.id];
              return (
                <button
                  key={look.id}
                  type="button"
                  tabIndex={-1}
                  data-active={active}
                  title={look.subtitle}
                  onClick={() => onSelectLook(look.id)}
                  className="group flex flex-col text-left"
                >
                  <div
                    className={`relative flex aspect-square w-full items-center justify-center transition-all ${
                      active
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-black'
                        : style.isOriginal || style.isBW
                          ? 'border border-white/25 group-hover:border-white/75'
                          : 'opacity-90 group-hover:opacity-100'
                    }`}
                    style={{ backgroundColor: style.bg }}
                  >
                    {style.isBW && (
                      <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white" />
                    )}
                    <span className="font-mono text-[20px] font-semibold tracking-[0.04em] text-white">
                      {look.code}
                    </span>
                  </div>
                  <span
                    className={`mt-2 truncate text-[13px] font-medium ${
                      active ? 'text-white' : 'text-white/55 group-hover:text-white/90'
                    }`}
                  >
                    {look.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* ADJUST TOOL GRID */}
        {focus.mode === 'adjust' && (
          <div className="grid grid-cols-3 gap-2.5">
            {ADJUST_TOOLS.map((tool) => {
              const active = focus.adjustTool === tool.id;
              const modified = tool.isModified(state);
              const badge = tool.badgeText?.(state);
              return (
                <button
                  key={tool.id}
                  type="button"
                  tabIndex={-1}
                  data-active={active}
                  onClick={() => onFocusChange({ adjustTool: tool.id })}
                  className={`relative flex h-[92px] flex-col items-center justify-center gap-2.5 border transition-colors ${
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
        )}

        {/* FILM STOCK GRID */}
        {focus.mode === 'film' && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-3">
              {FILM_STOCK_LIST.map((stock) => {
                const active = state.filmStock === stock.id;
                const style = FILM_TILE_STYLE[stock.id];
                return (
                  <button
                    key={stock.id}
                    type="button"
                    tabIndex={-1}
                    data-active={active}
                    title={stock.description}
                    onClick={() => onSelectFilmStock(stock.id)}
                    className="group flex flex-col text-left"
                  >
                    <div
                      className={`relative flex aspect-square w-full items-center justify-center transition-all ${
                        active
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-black'
                          : style.isRaw || style.isBW
                            ? 'border border-white/25 group-hover:border-white/75'
                            : 'opacity-90 group-hover:opacity-100'
                      }`}
                      style={{ backgroundColor: style.bg }}
                    >
                      {style.isBW && (
                        <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white" />
                      )}
                      <span className="font-mono text-[20px] font-semibold tracking-[0.04em] text-white">
                        {stock.code}
                      </span>
                    </div>
                    <span
                      className={`mt-2 truncate text-[13px] font-medium ${
                        active ? 'text-white' : 'text-white/55 group-hover:text-white/90'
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
                  tabIndex={-1}
                  onClick={() => lutInputRef.current?.click()}
                  className={`relative flex aspect-square w-full flex-col items-center justify-center gap-2 border border-dashed bg-black transition-colors ${
                    state.lutName
                      ? 'border-white text-white'
                      : 'border-white/30 text-white/60 hover:border-white hover:text-white'
                  }`}
                >
                  <Upload className="h-6 w-6" strokeWidth={1.6} />
                  <span className="font-mono text-[13px] font-semibold">LUT</span>
                </button>
                {state.lutName && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={onClearLut}
                    title="Remove custom LUT"
                    className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center bg-black text-white/75 hover:bg-white hover:text-black"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <span className="mt-2 truncate text-[13px] font-medium text-white/55">
                  {state.lutName ? state.lutName : 'Import'}
                </span>
              </div>
            </div>

            {lutError && <div className="text-[13px] text-[#e57373]">{lutError}</div>}
          </div>
        )}

        {/* RECIPES & MATCH REFERENCE */}
        {focus.mode === 'recipes' && (
          <div className="flex flex-col gap-4">
            <form onSubmit={handleSaveRecipeSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={recipeName}
                onChange={(e) => setRecipeName(e.target.value)}
                placeholder="New recipe name…"
                className="h-12 min-w-0 flex-1 border border-white/25 bg-black px-3.5 text-[14px] text-white placeholder-white/40 focus:border-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={!recipeName.trim()}
                className="flex h-12 shrink-0 items-center gap-2 border border-white bg-white px-4 text-[13px] font-semibold text-black transition-opacity disabled:border-white/15 disabled:bg-black disabled:text-white/25"
              >
                {savedFlash ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <BookmarkPlus className="h-4 w-4" />
                )}
                <span>Save</span>
              </button>
            </form>

            <div className="grid grid-cols-2 gap-3">
              {/* Tile 0: Match Reference Photo */}
              <div
                role="button"
                tabIndex={-1}
                data-active={selectedRecipeIdx === 0}
                onClick={() => {
                  onSelectRecipeIdx(0);
                  onPickReference();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingRef(true);
                }}
                onDragLeave={() => setIsDraggingRef(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingRef(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith('image/')) {
                    onDropReference(file);
                  }
                }}
                className={`group relative flex aspect-square cursor-pointer flex-col border transition-colors ${
                  isDraggingRef || selectedRecipeIdx === 0 || state.activeLook === 'reference'
                    ? 'border-white ring-1 ring-white'
                    : 'border-dashed border-white/30 hover:border-white'
                }`}
              >
                {refThumbUrl ? (
                  <>
                    <div className="relative flex-1 overflow-hidden bg-black">
                      <img
                        src={refThumbUrl}
                        alt="Reference"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div
                      className={`flex h-9 items-center px-2.5 text-[12px] font-semibold ${
                        state.activeLook === 'reference'
                          ? 'bg-white text-black'
                          : 'border-t border-white/15 bg-black text-white'
                      }`}
                    >
                      <span className="truncate">{refName || 'Match'}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2.5 bg-black px-3 text-center text-white/60 group-hover:text-white">
                    <ImagePlus className="h-7 w-7" strokeWidth={1.5} />
                    <span className="text-[13px] font-semibold">Match Photo</span>
                  </div>
                )}
              </div>

              {/* Saved Recipes */}
              {recipes.map((recipe, idx) => {
                const tileIndex = idx + 1;
                const active = selectedRecipeIdx === tileIndex;
                const stockCode =
                  recipe.state.filmStock !== 'none'
                    ? FILM_STOCKS[recipe.state.filmStock].code
                    : 'CST';
                return (
                  <div
                    key={recipe.id}
                    data-active={active}
                    className={`group relative flex aspect-square flex-col border transition-colors ${
                      active
                        ? 'border-white bg-white text-black'
                        : 'border-white/25 bg-black text-white hover:border-white'
                    }`}
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        onSelectRecipeIdx(tileIndex);
                        onApplyRecipe(recipe);
                      }}
                      className="flex flex-1 flex-col items-start justify-between p-3.5 text-left"
                    >
                      <span
                        className={`font-mono text-[13px] font-semibold ${
                          active ? 'text-black/70' : 'text-white/60'
                        }`}
                      >
                        {stockCode}
                      </span>
                      <div className="w-full min-w-0 truncate text-[15px] font-semibold">
                        {recipe.name}
                      </div>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteRecipe(recipe.id);
                      }}
                      title="Delete recipe"
                      className={`absolute top-2 right-2 flex h-8 w-8 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 ${
                        active ? 'text-black/60 hover:text-black' : 'text-white/50 hover:text-white'
                      }`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            {refStats && (
              <div className="flex items-center justify-between gap-2 border border-white/20 bg-black px-3.5 py-2.5">
                <span className="min-w-0 truncate text-[13px] font-medium text-white">
                  {refName}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={onReapplyReference}
                    className="h-9 border border-white/30 bg-black px-3 text-[12px] font-semibold text-white hover:bg-white hover:text-black"
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={onClearReference}
                    title="Clear reference"
                    className="flex h-9 w-9 items-center justify-center text-white/60 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM: Clean Pinned Sub-Controls (only when active mode/tool has sub-options) */}
      {showBottomSubPanel && (
        <div className="shrink-0 border-t border-white/15 bg-black p-4">
          {focus.mode === 'looks' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                tabIndex={-1}
                onClick={onAutoWb}
                className="flex h-12 items-center justify-center gap-2 border border-white/25 bg-black text-[13px] font-semibold text-white transition-colors hover:border-white active:bg-white active:text-black"
              >
                <Wand2 className="h-4 w-4" strokeWidth={1.6} />
                <span>Auto WB</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={onToggleEyedropper}
                className={`flex h-12 items-center justify-center gap-2 border text-[13px] font-semibold transition-colors ${
                  eyedropperActive
                    ? 'border-white bg-white text-black'
                    : 'border-white/25 bg-black text-white hover:border-white'
                }`}
              >
                <Pipette className="h-4 w-4" strokeWidth={1.6} />
                <span>WB Pick</span>
              </button>
            </div>
          )}

          {focus.mode === 'adjust' && focus.adjustTool === 'wb' && (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                {(['temperature', 'tint'] as WbParam[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    tabIndex={-1}
                    onClick={() => onFocusChange({ wbParam: p })}
                    className={`h-11 border text-[13px] font-semibold transition-colors ${
                      focus.wbParam === p
                        ? 'border-white bg-white text-black'
                        : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
                    }`}
                  >
                    {p === 'temperature' ? 'Temperature' : 'Tint'}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={onAutoWb}
                  className="flex h-11 items-center justify-center gap-2 border border-white/20 bg-black text-[13px] font-medium text-white/80 hover:border-white hover:text-white"
                >
                  <Wand2 className="h-4 w-4" />
                  <span>Auto WB</span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={onToggleEyedropper}
                  className={`flex h-11 items-center justify-center gap-2 border text-[13px] font-medium transition-colors ${
                    eyedropperActive
                      ? 'border-white bg-white text-black'
                      : 'border-white/20 bg-black text-white/80 hover:border-white hover:text-white'
                  }`}
                >
                  <Pipette className="h-4 w-4" />
                  <span>WB Pick</span>
                </button>
              </div>
            </div>
          )}

          {focus.mode === 'adjust' && focus.adjustTool === 'splitTone' && (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'shadowTone', label: 'Shadows' },
                    { id: 'midtoneTone', label: 'Midtones' },
                    { id: 'highlightTone', label: 'Highlights' },
                  ] as { id: SplitZone; label: string }[]
                ).map((z) => {
                  const val = state[z.id];
                  const active = focus.splitZone === z.id;
                  const swatch =
                    val.amount > 0.01
                      ? `hsl(${val.hue}, ${Math.round(val.amount * 85)}%, 55%)`
                      : 'transparent';
                  return (
                    <button
                      key={z.id}
                      type="button"
                      tabIndex={-1}
                      onClick={() => onFocusChange({ splitZone: z.id })}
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
                {(['amount', 'hue'] as SplitAxis[]).map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    tabIndex={-1}
                    onClick={() => onFocusChange({ splitAxis: ax })}
                    className={`h-11 border text-[13px] font-semibold capitalize transition-colors ${
                      focus.splitAxis === ax
                        ? 'border-white bg-white text-black'
                        : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
                    }`}
                  >
                    {ax}
                  </button>
                ))}
              </div>
            </div>
          )}

          {focus.mode === 'adjust' && focus.adjustTool === 'hsl' && (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-8 gap-1.5">
                {HSL_BAND_ORDER.map((band: HslBandKey) => {
                  const meta = HSL_BAND_META[band];
                  const bVal = state.hsl[band];
                  const modified =
                    Math.abs(bVal.hue) > 0.01 ||
                    Math.abs(bVal.sat) > 0.01 ||
                    Math.abs(bVal.density) > 0.01;
                  const active = focus.hslBand === band;
                  return (
                    <button
                      key={band}
                      type="button"
                      tabIndex={-1}
                      title={meta.label}
                      onClick={() => onFocusChange({ hslBand: band })}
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
                {(
                  [
                    { id: 'hue', label: 'Hue' },
                    { id: 'sat', label: 'Saturation' },
                    { id: 'density', label: 'Density' },
                  ] as { id: HslAxis; label: string }[]
                ).map((ax) => (
                  <button
                    key={ax.id}
                    type="button"
                    tabIndex={-1}
                    onClick={() => onFocusChange({ hslAxis: ax.id })}
                    className={`h-11 border text-[13px] font-semibold transition-colors ${
                      focus.hslAxis === ax.id
                        ? 'border-white bg-white text-black'
                        : 'border-white/20 bg-black text-white/60 hover:border-white hover:text-white'
                    }`}
                  >
                    {ax.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {focus.mode === 'adjust' && focus.adjustTool === 'light' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    onScrubberStart();
                    onStateChange((p) => ({
                      ...p,
                      activeLook: p.activeLook === 'original' ? 'custom' : p.activeLook,
                      lightShape: { ...p.lightShape, enabled: !p.lightShape.enabled },
                    }));
                  }}
                  className={`h-11 flex-1 border text-[13px] font-semibold transition-colors ${
                    state.lightShape.enabled
                      ? 'border-white bg-white text-black'
                      : 'border-white/25 bg-black text-white hover:border-white'
                  }`}
                >
                  {state.lightShape.enabled ? 'Light On' : 'Enable Light'}
                </button>
                {state.lightShape.enabled && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        onScrubberStart();
                        onStateChange((p) => ({
                          ...p,
                          lightShape: {
                            ...p.lightShape,
                            type: p.lightShape.type === 'linear' ? 'radial' : 'linear',
                          },
                        }));
                      }}
                      className="h-11 border border-white/25 bg-black px-3.5 text-[13px] font-medium text-white hover:border-white"
                    >
                      {state.lightShape.type === 'linear' ? 'Linear' : 'Radial'}
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        onScrubberStart();
                        onStateChange((p) => ({
                          ...p,
                          lightShape: { ...p.lightShape, invert: !p.lightShape.invert },
                        }));
                      }}
                      className={`h-11 border px-3 text-[13px] font-medium ${
                        state.lightShape.invert
                          ? 'border-white bg-white text-black'
                          : 'border-white/25 bg-black text-white/75 hover:border-white hover:text-white'
                      }`}
                    >
                      Invert
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      title="Center light pin"
                      onClick={() => {
                        onScrubberStart();
                        onStateChange((p) => ({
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

              {state.lightShape.enabled && (
                <div className="flex gap-2">
                  {(
                    [
                      { id: 'exposure', label: 'Exposure' },
                      {
                        id: 'radius',
                        label: state.lightShape.type === 'linear' ? 'Feather' : 'Radius',
                      },
                      ...(state.lightShape.type === 'linear'
                        ? [{ id: 'angle' as LightParam, label: 'Angle' }]
                        : []),
                    ] as { id: LightParam; label: string }[]
                  ).map((lp) => (
                    <button
                      key={lp.id}
                      type="button"
                      tabIndex={-1}
                      onClick={() => onFocusChange({ lightParam: lp.id })}
                      className={`h-11 flex-1 border text-[13px] font-semibold transition-colors ${
                        focus.lightParam === lp.id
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
          )}

          {focus.mode === 'film' && (
            <div className="grid grid-cols-3 gap-2">
              {filmParams.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  tabIndex={-1}
                  onClick={() => onFocusChange({ filmParam: fp.id })}
                  className={`h-11 border px-2 text-[12px] font-semibold transition-colors ${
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
        </div>
      )}
    </aside>
  );
};
