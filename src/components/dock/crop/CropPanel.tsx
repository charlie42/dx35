import {
  ArrowLeftRight,
  Cpu,
  FlipHorizontal2,
  FlipVertical2,
  Focus,
  Grid2x2,
  Loader2,
  MoveHorizontal,
  MoveVertical,
  PenLine,
  RotateCcw,
  RotateCw,
  Scan,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type React from 'react';
import { CROP_PARAMS, type CropParamId } from '../../../config/controls';
import { useEditorStore } from '../../../state/useEditorStore';
import {
  type AutoPerspectiveMode,
  CROP_ASPECT_OPTIONS,
  isCropModified,
  isGeometryModified,
  isPerspectiveModified,
  type PerspectiveEngineId,
} from '../../../types/geometry';
import { Keycap } from '../../Keycap';

interface CropPanelProps {
  onAutoPerspective: (mode: AutoPerspectiveMode) => void;
  onClearAiCache: () => void;
}

const AUTO_MODES: { id: AutoPerspectiveMode; label: string; title: string }[] = [
  { id: 'auto', label: 'Auto', title: 'Balanced level + vertical (+ subtle horizontal)' },
  { id: 'level', label: 'Level', title: 'Level horizon only' },
  { id: 'vertical', label: 'Vertical', title: 'Level horizon + straighten vertical lines' },
  { id: 'full', label: 'Full', title: 'Full vertical + horizontal perspective rectification' },
];

const ENGINE_MODES: { id: PerspectiveEngineId; label: string; title: string }[] = [
  {
    id: 'hybrid',
    label: 'Hybrid',
    title: 'GeoCalib AI gravity + focal length + Fast CV horizontal facade refinement',
  },
  {
    id: 'classical',
    label: 'Fast',
    title: 'Instant pure-TS line detection & vanishing points (0 MB)',
  },
  { id: 'ai', label: 'AI', title: 'Local GeoCalib ONNX neural calibration (WebGPU / WASM)' },
];

function getCropParamIcon(id: CropParamId): React.ReactNode {
  const cls = 'h-[17px] w-[17px]';
  const sw = 1.45;
  switch (id) {
    case 'rotate':
      return <RotateCw className={cls} strokeWidth={sw} />;
    case 'vertical':
      return <MoveVertical className={cls} strokeWidth={sw} />;
    case 'horizontal':
      return <MoveHorizontal className={cls} strokeWidth={sw} />;
    case 'lensDistortion':
      return <Scan className={cls} strokeWidth={sw} />;
    case 'aspect':
      return <ArrowLeftRight className={cls} strokeWidth={sw} />;
    case 'focalNorm':
      return <Focus className={cls} strokeWidth={sw} />;
  }
}

export const CropPanel: React.FC<CropPanelProps> = ({ onAutoPerspective, onClearAiCache }) => {
  const geometry = useEditorStore((s) => s.history.present.geometry);
  const imageStats = useEditorStore((s) => s.imageStats);
  const cropParam = useEditorStore((s) => s.focus.cropParam);
  const guidedMode = useEditorStore((s) => s.guidedMode);
  const perspectiveEngine = useEditorStore((s) => s.perspectiveEngine);
  const aiModelStatus = useEditorStore((s) => s.aiModelStatus);
  const autoPerspectiveMode = useEditorStore((s) => s.autoPerspectiveMode);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const autoBusy = autoPerspectiveMode !== null;

  const setFocus = useEditorStore((s) => s.setFocus);
  const toggleGuidedMode = useEditorStore((s) => s.toggleGuidedMode);
  const setPerspectiveEngine = useEditorStore((s) => s.setPerspectiveEngine);
  const updateGeometry = useEditorStore((s) => s.updateGeometry);
  const applyCropAspect = useEditorStore((s) => s.applyCropAspect);
  const rotateQuarterTurn = useEditorStore((s) => s.rotateQuarterTurn);
  const toggleFlip = useEditorStore((s) => s.toggleFlip);
  const toggleConstrainCrop = useEditorStore((s) => s.toggleConstrainCrop);
  const clearGuidedLines = useEditorStore((s) => s.clearGuidedLines);
  const resetPerspective = useEditorStore((s) => s.resetPerspective);
  const resetCrop = useEditorStore((s) => s.resetCrop);
  const resetGeometry = useEditorStore((s) => s.resetGeometry);

  const perspMod = isPerspectiveModified(geometry);
  const cropMod = isCropModified(geometry);
  const anyMod = isGeometryModified(geometry);

  const isSquareOriginal = imageStats ? imageStats.width === imageStats.height : false;
  const canSwapAspect =
    geometry.cropAspect !== 'free' &&
    geometry.cropAspect !== '1:1' &&
    !(geometry.cropAspect === 'original' && isSquareOriginal);
  const downloadPct =
    aiModelStatus.state === 'downloading' && aiModelStatus.totalBytes > 0
      ? Math.round((aiModelStatus.loadedBytes / aiModelStatus.totalBytes) * 100)
      : null;

  return (
    <div className="flex flex-col gap-5">
      {/* 1. AUTO PERSPECTIVE (HYBRID AI + CLASSICAL CV) */}
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
            Perspective
          </span>

          <div className="flex overflow-hidden rounded-[2px] border border-white/[0.12] divide-x divide-white/[0.1] bg-black">
            {ENGINE_MODES.map((eng) => {
              const active = perspectiveEngine === eng.id;
              return (
                <button
                  key={eng.id}
                  type="button"
                  title={eng.title}
                  onClick={() => setPerspectiveEngine(eng.id)}
                  className={`flex h-6 items-center gap-1 px-2 text-[10.5px] font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-[#f5f5f5] text-black'
                      : 'bg-black text-white/45 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {eng.id !== 'classical' ? (
                    <Sparkles className="h-2.5 w-2.5" strokeWidth={1.8} />
                  ) : (
                    <Cpu className="h-2.5 w-2.5" strokeWidth={1.8} />
                  )}
                  <span>{eng.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Click Auto Modes */}
        <div className="grid grid-cols-4 overflow-hidden rounded-[2px] border border-white/[0.12] divide-x divide-white/[0.1] bg-black">
          {AUTO_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={autoBusy}
              title={m.title}
              onClick={() => onAutoPerspective(m.id)}
              className="flex h-8 items-center justify-center gap-1 bg-white/[0.02] text-[11.5px] font-medium text-white/75 transition-colors duration-150 hover:bg-white/[0.08] hover:text-white active:bg-[#f5f5f5] active:text-black disabled:pointer-events-none disabled:opacity-45"
            >
              {autoPerspectiveMode === m.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : m.id === 'auto' ? (
                <Wand2 className="h-3 w-3" strokeWidth={1.6} />
              ) : null}
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        {/* AI Download / Init Progress */}
        {aiModelStatus.state === 'downloading' && (
          <div className="mt-2 rounded-[2px] border border-white/[0.1] bg-white/[0.025] px-2.5 py-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-white/70">Downloading GeoCalib AI…</span>
              <span className="font-mono text-white/55 tabular-nums">{downloadPct ?? 0}%</span>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-[#f5f5f5] transition-all duration-150"
                style={{ width: `${downloadPct ?? 0}%` }}
              />
            </div>
          </div>
        )}

        {aiModelStatus.state === 'initializing' && (
          <div className="mt-2 flex items-center gap-2 rounded-[2px] border border-white/[0.1] bg-white/[0.025] px-2.5 py-1.5 text-[11px] text-white/65">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Initializing local WebGPU / WASM runtime…</span>
          </div>
        )}

        {/* Guided Upright Toggle */}
        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleGuidedMode}
            title="Draw 2–4 lines along vertical or horizontal edges (G)"
            className={`relative flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[2px] border text-[12px] font-medium transition-colors duration-150 ${
              guidedMode
                ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                : 'border-white/[0.12] bg-white/[0.02] text-white/80 hover:border-white/35 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <PenLine className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>{guidedMode ? 'Drawing Guides…' : 'Guided Lines'}</span>
            {geometry.guidedLines.length > 0 && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  guidedMode ? 'text-black/65' : 'text-white/50'
                }`}
              >
                {geometry.guidedLines.length}/4
              </span>
            )}
            {showHints && <Keycap className="absolute top-1.5 right-1.5">G</Keycap>}
          </button>

          {geometry.guidedLines.length > 0 && (
            <button
              type="button"
              onClick={clearGuidedLines}
              title="Clear guided lines"
              aria-label="Clear guided lines"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-white/[0.12] bg-black text-white/55 transition-colors hover:border-white/35 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          )}
        </div>
      </div>

      {/* 2. PRECISION GEOMETRY TILE GRID (drives left optical scrubber) */}
      <div className="border-t border-white/[0.07] pt-4">
        <div className="mb-2.5 flex items-baseline justify-between">
          <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
            Geometry
          </span>
          {perspMod ? (
            <button
              type="button"
              onClick={resetPerspective}
              title="Reset geometry adjustments"
              className="text-[10.5px] font-medium text-white/40 transition-colors hover:text-white"
            >
              Reset
            </button>
          ) : (
            <span className="text-[10.5px] text-white/25">Double-click resets</span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {CROP_PARAMS.map((param) => {
            const active = cropParam === param.id;
            const value = geometry[param.id];
            const modified = Math.abs(value - param.defaultValue) > param.threshold;
            const badge = modified ? param.badgeFormat(value) : null;

            return (
              <button
                key={param.id}
                type="button"
                data-active={active}
                title={
                  modified ? `${param.controlLabel} · Double-click to reset` : param.controlLabel
                }
                onClick={() => setFocus({ cropParam: param.id })}
                onDoubleClick={() => {
                  if (!modified) return;
                  updateGeometry(
                    (g) => ({
                      ...g,
                      [param.id]: param.defaultValue,
                    }),
                    { commit: true }
                  );
                }}
                className={`relative flex h-[66px] flex-col items-center justify-center gap-1.5 rounded-[2px] border transition-colors duration-150 focus-visible:outline-none ${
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
                {showHints && active && <Keycap className="absolute top-1 left-1 z-20">← →</Keycap>}
                {badge && (
                  <span
                    className={`absolute top-1.5 right-1.5 font-mono text-[9.5px] font-medium tabular-nums ${
                      active ? 'text-black/65' : 'text-white/60'
                    }`}
                  >
                    {badge}
                  </span>
                )}
                {getCropParamIcon(param.id)}
                <span className="text-[11.5px] font-medium tracking-[0.005em]">{param.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. CROP & ORIENTATION */}
      <div className="border-t border-white/[0.07] pt-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
            Crop & Frame
          </span>
          {cropMod && (
            <button
              type="button"
              onClick={resetCrop}
              className="text-[10.5px] text-white/35 transition-colors hover:text-white"
            >
              Reset Crop
            </button>
          )}
        </div>

        {/* Aspect Ratio Pills */}
        <div className="grid grid-cols-4 gap-1">
          {CROP_ASPECT_OPTIONS.map((opt) => {
            const active = geometry.cropAspect === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyCropAspect(opt.id)}
                className={`h-7 rounded-[2px] border text-[11px] font-medium transition-colors duration-150 ${
                  active
                    ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                    : 'border-white/[0.09] bg-white/[0.02] text-white/55 hover:border-white/30 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          <button
            type="button"
            disabled={!canSwapAspect}
            onClick={() => applyCropAspect(geometry.cropAspect, !geometry.cropAspectInverted)}
            title="Swap portrait / landscape aspect"
            className={`flex h-7 items-center justify-center gap-1 rounded-[2px] border text-[10.5px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-25 ${
              geometry.cropAspectInverted && canSwapAspect
                ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                : 'border-white/[0.09] bg-white/[0.02] text-white/55 hover:border-white/30 hover:text-white'
            }`}
          >
            <Grid2x2 className="h-3 w-3" strokeWidth={1.6} />
            <span>Swap</span>
          </button>
        </div>

        {/* Quarter-turn Rotation & Flip */}
        <div className="mt-2 grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => rotateQuarterTurn(-1)}
            title="Rotate 90° counter-clockwise"
            className="flex h-8 items-center justify-center gap-1 rounded-[2px] border border-white/[0.1] bg-white/[0.02] text-[11px] text-white/70 transition-colors hover:border-white/30 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>-90°</span>
          </button>
          <button
            type="button"
            onClick={() => rotateQuarterTurn(1)}
            title="Rotate 90° clockwise"
            className="flex h-8 items-center justify-center gap-1 rounded-[2px] border border-white/[0.1] bg-white/[0.02] text-[11px] text-white/70 transition-colors hover:border-white/30 hover:text-white"
          >
            <RotateCw className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>+90°</span>
          </button>
          <button
            type="button"
            onClick={() => toggleFlip('h')}
            title="Flip horizontal"
            className={`flex h-8 items-center justify-center rounded-[2px] border transition-colors ${
              geometry.flipH
                ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                : 'border-white/[0.1] bg-white/[0.02] text-white/70 hover:border-white/30 hover:text-white'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => toggleFlip('v')}
            title="Flip vertical"
            className={`flex h-8 items-center justify-center rounded-[2px] border transition-colors ${
              geometry.flipV
                ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                : 'border-white/[0.1] bg-white/[0.02] text-white/70 hover:border-white/30 hover:text-white'
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
        </div>

        {/* Constrain Crop Toggle + Full Geometry Reset */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleConstrainCrop}
            className="flex items-center gap-2 text-[11.5px] text-white/70 transition-colors hover:text-white"
          >
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded-[2px] border transition-colors ${
                geometry.constrainCrop
                  ? 'border-[#f5f5f5] bg-[#f5f5f5] text-black'
                  : 'border-white/30 bg-black'
              }`}
            >
              {geometry.constrainCrop && <span className="h-1.5 w-1.5 bg-black" />}
            </span>
            <span>Constrain Crop</span>
          </button>

          {anyMod && (
            <button
              type="button"
              onClick={resetGeometry}
              className="text-[11px] font-medium text-white/45 transition-colors hover:text-white"
            >
              Reset All
            </button>
          )}
        </div>
      </div>

      {/* 4. Subtle Local AI Model Status Footer */}
      {perspectiveEngine !== 'classical' && (
        <div className="flex items-center justify-between border-t border-white/[0.06] pt-3 text-[10.5px] text-white/35">
          {aiModelStatus.state === 'ready' ? (
            <>
              <span>GeoCalib AI ready ({aiModelStatus.provider.toUpperCase()})</span>
              <button
                type="button"
                disabled={autoBusy}
                onClick={onClearAiCache}
                className="text-white/45 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-30"
              >
                Clear cache
              </button>
            </>
          ) : aiModelStatus.state === 'idle' && aiModelStatus.cached ? (
            <>
              <span>GeoCalib AI cached locally</span>
              <button
                type="button"
                disabled={autoBusy}
                onClick={onClearAiCache}
                className="text-white/45 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-30"
              >
                Clear cache
              </button>
            </>
          ) : aiModelStatus.state === 'error' ? (
            <span className="truncate text-amber-300/75" title={aiModelStatus.message}>
              {perspectiveEngine === 'hybrid'
                ? 'AI offline · Fast CV fallback active'
                : 'AI unavailable · Switch to Fast or Hybrid'}
            </span>
          ) : (
            <span>AI downloads once (~118 MB), cached locally</span>
          )}
        </div>
      )}
    </div>
  );
};
