import { Minus, Plus, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScrubberSpectrum } from '../config/controls';
import { clamp, snapValue as snapToStep } from '../utils/math';
import { computeWheelScrub } from '../utils/scrubGesture';
import { Keycap } from './Keycap';

export interface PrecisionScrubberProps {
  label: string;
  contextLabel?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  nudgeStep?: number;
  fineStep?: number;
  defaultValue?: number;
  format?: (v: number) => string;
  spectrum?: ScrubberSpectrum;
  disabled?: boolean;
  showHints?: boolean;
  onInteractionStart?: () => void;
  onChange: (value: number) => void;
  onScrubFeedback?: (label: string, formatted: string, pct?: number, defaultPct?: number) => void;
}

const TICK_COUNT = 37;
const TICKS = Array.from({ length: TICK_COUNT }, (_, i) => i);
const DETENT_PX = 6;

const SPECTRUM_GRADIENTS: Record<ScrubberSpectrum, string> = {
  hue: 'linear-gradient(to top, #c84b4b, #c89b4b, #6cb85c, #4baba8, #4b74c8, #8c5cc8, #c84b92, #c84b4b)',
  temp: 'linear-gradient(to top, #4b7dc4 0%, #3d4854 45%, #242424 50%, #5c4b3a 55%, #d69445 100%)',
  tint: 'linear-gradient(to top, #4ea36b 0%, #344a3c 45%, #242424 50%, #54374a 55%, #c75c9d 100%)',
};

/**
 * Full-height vertical precision fader rail on pure #000000 black.
 * Dragging up (or pressing ↑) increases value; dragging down (or pressing ↓) decreases value.
 * Features magnetic zero detent, Shift-drag fine precision, and spectrum guides.
 */
export const PrecisionScrubber: React.FC<PrecisionScrubberProps> = ({
  label,
  contextLabel,
  value,
  min,
  max,
  step = 0.01,
  nudgeStep,
  fineStep,
  defaultValue = 0,
  format,
  spectrum,
  disabled = false,
  showHints = false,
  onInteractionStart,
  onChange,
  onScrubFeedback,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const innerRailRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const lastDragYRef = useRef(0);
  const dragValueRef = useRef(value);
  const wheelFloatRef = useRef({ floatVal: value, ts: 0 });
  const lastKeyHistoryTsRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const [fineMode, setFineMode] = useState(false);

  const span = max - min || 1;
  const pct = clamp(((value - min) / span) * 100, 0, 100);
  const defaultPct = clamp(((defaultValue - min) / span) * 100, 0, 100);
  const isModified = Math.abs(value - defaultValue) > step * 0.5;
  const buttonStep =
    nudgeStep ?? (span / 20 >= step ? snapToStep(min + span / 20, min, max, step) - min : step * 5);
  const resolvedFineStep = fineStep ?? step;

  const formatValue = useCallback(
    (v: number) => (format ? format(v) : `${v > 0 && min < 0 ? '+' : ''}${Math.round(v * 100)}`),
    [format, min]
  );

  const formatted = formatValue(value);

  const emitChange = useCallback(
    (next: number, showHud = true) => {
      onChange(next);
      if (showHud) {
        const displayLabel = contextLabel ? `${contextLabel} · ${label}` : label;
        const nextPct = clamp(((next - min) / span) * 100, 0, 100);
        onScrubFeedback?.(displayLabel, formatValue(next), nextPct, defaultPct);
      }
    },
    [contextLabel, defaultPct, formatValue, label, min, onChange, onScrubFeedback, span]
  );

  // Keep latest values in a ref for the non-passive native wheel listener
  const wheelStateRef = useRef({
    disabled,
    value,
    min,
    max,
    step,
    fineStep: resolvedFineStep,
    defaultValue,
    onInteractionStart,
    emitChange,
  });
  wheelStateRef.current = {
    disabled,
    value,
    min,
    max,
    step,
    fineStep: resolvedFineStep,
    defaultValue,
    onInteractionStart,
    emitChange,
  };

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const s = wheelStateRef.current;
      if (s.disabled) return;
      const now = Date.now();
      const isFresh = now - wheelFloatRef.current.ts > 650;
      const baseFloat = isFresh ? s.value : wheelFloatRef.current.floatVal;
      const res = computeWheelScrub(baseFloat, e.deltaY, e.deltaX, e.deltaMode, e.shiftKey, {
        min: s.min,
        max: s.max,
        step: s.step,
        fineStep: s.fineStep,
        defaultValue: s.defaultValue,
      });
      if (!res) return;
      e.preventDefault();
      if (isFresh) {
        s.onInteractionStart?.();
      }
      wheelFloatRef.current = { floatVal: res.nextFloat, ts: now };
      s.emitChange(res.snapped);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const valueFromClientY = useCallback(
    (clientY: number, allowDetent: boolean) => {
      const el = innerRailRef.current ?? trackRef.current;
      if (!el) return value;
      const rect = el.getBoundingClientRect();
      const height = Math.max(rect.height, 1);
      // Top of inner tick rail = max, bottom of inner tick rail = min
      const ratio = clamp(1 - (clientY - rect.top) / height, 0, 1);
      if (allowDetent && defaultValue > min + step && defaultValue < max - step) {
        const defaultRatio = (defaultValue - min) / span;
        const defaultClientY = rect.top + (1 - defaultRatio) * height;
        if (Math.abs(clientY - defaultClientY) <= DETENT_PX) {
          return defaultValue;
        }
      }
      return snapToStep(min + ratio * span, min, max, step);
    },
    [defaultValue, min, max, span, step, value]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    draggingRef.current = true;
    setIsDragging(true);
    setFineMode(e.shiftKey);
    lastDragYRef.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    onInteractionStart?.();
    const initial = e.shiftKey ? value : valueFromClientY(e.clientY, true);
    dragValueRef.current = initial;
    if (!e.shiftKey) {
      emitChange(initial);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    setFineMode(e.shiftKey);
    const el = innerRailRef.current ?? trackRef.current;
    const height = Math.max(el?.getBoundingClientRect().height ?? 200, 1);

    let next: number;
    if (e.shiftKey) {
      // Fine relative drag: 4x precision while holding Shift
      const dy = lastDragYRef.current - e.clientY;
      const deltaVal = (dy / height) * span * 0.25;
      dragValueRef.current = clamp(dragValueRef.current + deltaVal, min, max);
      next = snapToStep(dragValueRef.current, min, max, step);
    } else {
      next = valueFromClientY(e.clientY, true);
      dragValueRef.current = next;
    }
    lastDragYRef.current = e.clientY;
    emitChange(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    setFineMode(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleNudge = (dir: -1 | 1, fine = false) => {
    if (disabled) return;
    onInteractionStart?.();
    const delta = (fine ? resolvedFineStep : Math.max(step, buttonStep)) * dir;
    emitChange(snapToStep(value + delta, min, max, step));
  };

  const handleReset = () => {
    if (disabled || !isModified) return;
    onInteractionStart?.();
    emitChange(defaultValue);
  };

  const handleTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || e.metaKey || e.ctrlKey || e.altKey) return;
    const stepDelta = e.shiftKey ? resolvedFineStep : Math.max(step, buttonStep);
    let nextVal: number | null = null;
    if (e.key === 'ArrowUp' || e.key === '+' || e.key === '=') {
      nextVal = snapToStep(value + stepDelta, min, max, step);
    } else if (e.key === 'ArrowDown' || e.key === '-') {
      nextVal = snapToStep(value - stepDelta, min, max, step);
    } else if (e.key === 'PageUp') {
      nextVal = snapToStep(value + stepDelta * 3, min, max, step);
    } else if (e.key === 'PageDown') {
      nextVal = snapToStep(value - stepDelta * 3, min, max, step);
    } else if (e.key === 'Home') {
      nextVal = min;
    } else if (e.key === 'End') {
      nextVal = max;
    } else if (e.key.toLowerCase() === 'r' || e.key === 'Backspace' || e.key === '0') {
      if (!isModified) return;
      e.preventDefault();
      e.stopPropagation();
      onInteractionStart?.();
      emitChange(defaultValue);
      return;
    }
    if (nextVal !== null) {
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lastKeyHistoryTsRef.current > 650) {
        onInteractionStart?.();
      }
      lastKeyHistoryTsRef.current = now;
      emitChange(nextVal);
    }
  };

  const fillBottom = Math.min(pct, defaultPct);
  const fillHeight = Math.abs(pct - defaultPct);

  return (
    <aside
      className={`flex h-full w-[78px] shrink-0 flex-col items-center border-r border-white/[0.08] bg-black px-2 py-3.5 ${
        disabled ? 'pointer-events-none opacity-25' : ''
      }`}
    >
      {/* Context + Value + Control Label */}
      <div className="mb-2.5 flex w-full flex-col items-center text-center">
        {contextLabel && (
          <span className="mb-1 max-w-full truncate font-mono text-[9.5px] font-medium tracking-[0.14em] text-white/35 uppercase">
            {contextLabel}
          </span>
        )}
        <span
          className={`font-mono text-[15px] font-medium tracking-[-0.02em] tabular-nums transition-colors duration-150 ${
            isDragging ? 'text-white' : isModified ? 'text-[#f5f5f5]' : 'text-white/45'
          }`}
        >
          {formatted}
        </span>
        <span className="mt-1 line-clamp-2 text-[11px] font-normal leading-tight text-white/45">
          {fineMode ? 'Fine (⇧)' : label}
        </span>
      </div>

      {/* Plus nudge (top = increase) */}
      <button
        type="button"
        disabled={disabled}
        aria-label={`Increase ${label}`}
        onClick={(e) => handleNudge(1, e.shiftKey)}
        className="relative flex h-7 w-full shrink-0 items-center justify-center rounded-[2px] text-white/40 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white active:bg-white/[0.14]"
      >
        <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
        {showHints && !disabled && <Keycap className="absolute -top-1.5 -right-1.5 z-30">↑</Keycap>}
      </button>

      {/* Frameless full-height optical vernier tick scale */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatted}
        aria-disabled={disabled}
        title="Drag to adjust · Hold Shift for fine precision · Double-click to reset"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleReset}
        onKeyDown={handleTrackKeyDown}
        className={`group relative my-1 flex w-full flex-1 cursor-ns-resize touch-none items-center justify-center rounded-[2px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/35 ${
          isDragging ? 'bg-white/[0.025]' : 'hover:bg-white/[0.015]'
        }`}
      >
        {/* Optional hairline vertical spectrum strip (hue, temperature, or tint) */}
        {spectrum && (
          <div
            className="pointer-events-none absolute inset-y-3 right-0.5 w-[2px] opacity-75"
            style={{ background: SPECTRUM_GRADIENTS[spectrum] }}
          />
        )}

        {/* Shared inner rail bounds (inset-y-3) so ticks, spine, zero anchor, indicator bar, and pointer mapping align 1:1 */}
        <div ref={innerRailRef} className="pointer-events-none absolute inset-x-0 inset-y-3">
          {/* Active vertical white spine between default and current value */}
          {fillHeight > 0.2 && (
            <div
              className="absolute left-1/2 w-[1.5px] -translate-x-1/2 bg-white/90"
              style={{
                bottom: `${fillBottom}%`,
                height: `${fillHeight}%`,
              }}
            />
          )}

          {/* Graduated hairline vernier tick marks with subtle proximity highlight */}
          <div className="absolute inset-0 flex flex-col items-center justify-between">
            {TICKS.map((idx) => {
              const tickPct = ((TICK_COUNT - 1 - idx) / (TICK_COUNT - 1)) * 100;
              const dist = Math.abs(tickPct - pct);
              const isMajor = idx % 4 === 0;
              const isMid = idx % 2 === 0 && !isMajor;
              const nearThumb = dist < 6.5;
              const inFill =
                fillHeight > 0.2 &&
                tickPct >= fillBottom - 0.5 &&
                tickPct <= fillBottom + fillHeight + 0.5;
              return (
                <span
                  key={idx}
                  className={`h-px transition-colors duration-75 ${
                    isMajor ? 'w-4' : isMid ? 'w-2.5' : 'w-1.5'
                  } ${
                    nearThumb
                      ? 'bg-white/70'
                      : inFill
                        ? 'bg-white/38'
                        : isMajor
                          ? 'bg-white/22'
                          : 'bg-white/[0.09]'
                  }`}
                />
              );
            })}
          </div>

          {/* Default / zero hairline anchor */}
          <div
            className="absolute right-2.5 left-2.5 h-px translate-y-1/2 bg-white/35"
            style={{ bottom: `${defaultPct}%` }}
          />

          {/* Razor-sharp pure-white horizontal indicator bar */}
          <div
            className={`absolute right-1.5 left-1.5 translate-y-1/2 bg-white transition-[height] duration-100 ${
              isDragging ? 'h-[2.5px]' : 'h-[1.5px]'
            }`}
            style={{ bottom: `${pct}%` }}
          />
        </div>
      </div>

      {/* Minus nudge (bottom = decrease) */}
      <button
        type="button"
        disabled={disabled}
        aria-label={`Decrease ${label}`}
        onClick={(e) => handleNudge(-1, e.shiftKey)}
        className="relative flex h-7 w-full shrink-0 items-center justify-center rounded-[2px] text-white/40 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white active:bg-white/[0.14]"
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={1.6} />
        {showHints && !disabled && <Keycap className="absolute -top-1.5 -right-1.5 z-30">↓</Keycap>}
      </button>

      {/* Quiet Reset button */}
      <button
        type="button"
        disabled={disabled || !isModified}
        onClick={handleReset}
        title="Reset (R)"
        className="relative mt-1.5 flex h-7 w-full shrink-0 items-center justify-center gap-1 rounded-[2px] text-[11px] font-medium text-white/40 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white disabled:pointer-events-none disabled:opacity-15"
      >
        <RotateCcw className="h-3 w-3" strokeWidth={1.6} />
        <span>Reset</span>
        {showHints && !disabled && isModified && (
          <Keycap className="absolute top-1/2 -right-1.5 z-30 -translate-y-1/2">R</Keycap>
        )}
      </button>
    </aside>
  );
};
