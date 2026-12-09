import { Minus, Plus, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { clamp, snapValue as snapToStep } from '../utils/math';
import { Keycap } from './Keycap';

export interface PrecisionScrubberProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  nudgeStep?: number;
  fineStep?: number;
  defaultValue?: number;
  format?: (v: number) => string;
  hueSpectrum?: boolean;
  disabled?: boolean;
  showHints?: boolean;
  onInteractionStart?: () => void;
  onChange: (value: number) => void;
}

const TICK_COUNT = 37;
const TICKS = Array.from({ length: TICK_COUNT }, (_, i) => i);

/**
 * Full-height vertical VSCO precision fader rail on pure #000000 black.
 * Dragging up (or pressing ↑) increases value; dragging down (or pressing ↓) decreases value.
 */
export const PrecisionScrubber: React.FC<PrecisionScrubberProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  nudgeStep,
  fineStep,
  defaultValue = 0,
  format,
  hueSpectrum = false,
  disabled = false,
  showHints = false,
  onInteractionStart,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const innerRailRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const lastWheelHistoryTsRef = useRef(0);
  const lastKeyHistoryTsRef = useRef(0);

  const span = max - min || 1;
  const pct = clamp(((value - min) / span) * 100, 0, 100);
  const defaultPct = clamp(((defaultValue - min) / span) * 100, 0, 100);
  const isModified = Math.abs(value - defaultValue) > step * 0.5;
  const buttonStep =
    nudgeStep ?? (span / 20 >= step ? snapToStep(min + span / 20, min, max, step) - min : step * 5);
  const resolvedFineStep = fineStep ?? step;

  const formatted = format
    ? format(value)
    : `${value > 0 && min < 0 ? '+' : ''}${Math.round(value * 100)}`;

  // Keep latest values in a ref for the non-passive native wheel listener
  const wheelStateRef = useRef({
    disabled,
    value,
    min,
    max,
    step,
    span,
    onInteractionStart,
    onChange,
  });
  wheelStateRef.current = {
    disabled,
    value,
    min,
    max,
    step,
    span,
    onInteractionStart,
    onChange,
  };

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const s = wheelStateRef.current;
      if (s.disabled) return;
      if (Math.abs(e.deltaY) < 2) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelHistoryTsRef.current > 650) {
        s.onInteractionStart?.();
      }
      lastWheelHistoryTsRef.current = now;
      const dir = e.deltaY < 0 ? 1 : -1;
      const delta = (e.shiftKey ? s.step : Math.max(s.step, s.span / 80)) * dir;
      s.onChange(snapToStep(s.value + delta, s.min, s.max, s.step));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const valueFromClientY = useCallback(
    (clientY: number) => {
      const el = innerRailRef.current ?? trackRef.current;
      if (!el) return value;
      const rect = el.getBoundingClientRect();
      // Top of inner tick rail = max, bottom of inner tick rail = min
      const ratio = clamp(1 - (clientY - rect.top) / Math.max(rect.height, 1), 0, 1);
      return snapToStep(min + ratio * span, min, max, step);
    },
    [min, max, span, step, value]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onInteractionStart?.();
    onChange(valueFromClientY(e.clientY));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    onChange(valueFromClientY(e.clientY));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleNudge = (dir: -1 | 1) => {
    if (disabled) return;
    onInteractionStart?.();
    const delta = Math.max(step, buttonStep) * dir;
    onChange(snapToStep(value + delta, min, max, step));
  };

  const handleReset = () => {
    if (disabled || !isModified) return;
    onInteractionStart?.();
    onChange(defaultValue);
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
    } else if (e.key === 'Backspace' || e.key === '0') {
      if (!isModified) return;
      e.preventDefault();
      e.stopPropagation();
      onInteractionStart?.();
      onChange(defaultValue);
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
      onChange(nextVal);
    }
  };

  const fillBottom = Math.min(pct, defaultPct);
  const fillHeight = Math.abs(pct - defaultPct);

  return (
    <aside
      className={`flex h-full w-[96px] shrink-0 flex-col items-center border-r border-white/15 bg-black px-2.5 py-4 ${
        disabled ? 'pointer-events-none opacity-25' : ''
      }`}
    >
      {/* Value + Control Label */}
      <div className="mb-3 flex w-full flex-col items-center text-center">
        <span
          className={`font-mono text-[16px] font-semibold tabular-nums ${
            isModified ? 'text-white' : 'text-white/60'
          }`}
        >
          {formatted}
        </span>
        <span className="mt-1 line-clamp-2 text-[12px] font-medium leading-tight text-white/70">
          {label}
        </span>
      </div>

      {/* Plus button (top = increase) */}
      <button
        type="button"
        disabled={disabled}
        aria-label={`Increase ${label}`}
        onClick={() => handleNudge(1)}
        className="relative flex h-11 w-full shrink-0 items-center justify-center border border-white/15 bg-black text-white/75 transition-colors hover:border-white hover:text-white active:bg-white active:text-black"
      >
        <Plus className="h-4 w-4" strokeWidth={1.8} />
        {showHints && !disabled && <Keycap className="absolute -top-2 -right-2 z-30">↑</Keycap>}
      </button>

      {/* Full-height vertical tick track */}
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
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleReset}
        onKeyDown={handleTrackKeyDown}
        className="relative my-1.5 flex w-full flex-1 cursor-ns-resize touch-none items-center justify-center overflow-hidden border border-white/15 bg-black transition-colors hover:border-white/35 focus-visible:border-white focus-visible:outline-none"
      >
        {/* Optional vertical hue spectrum strip */}
        {hueSpectrum && (
          <div
            className="pointer-events-none absolute inset-y-3 right-0 w-[3px]"
            style={{
              background:
                'linear-gradient(to top, #c84b4b, #c89b4b, #6cb85c, #4baba8, #4b74c8, #8c5cc8, #c84b92, #c84b4b)',
            }}
          />
        )}

        {/* Shared inner rail bounds (inset-y-3) so ticks, spine, zero anchor, indicator bar, and pointer mapping align 1:1 */}
        <div ref={innerRailRef} className="pointer-events-none absolute inset-x-0 inset-y-3">
          {/* Active vertical white spine between default and current value */}
          {fillHeight > 0.2 && (
            <div
              className="absolute left-1/2 w-[2px] -translate-x-1/2 bg-white"
              style={{
                bottom: `${fillBottom}%`,
                height: `${fillHeight}%`,
              }}
            />
          )}

          {/* Crisp horizontal tick marks */}
          <div className="absolute inset-0 flex flex-col items-center justify-between">
            {TICKS.map((idx) => {
              const isMajor = idx % 4 === 0;
              return (
                <span
                  key={idx}
                  className={isMajor ? 'h-px w-5 bg-white/35' : 'h-px w-2.5 bg-white/15'}
                />
              );
            })}
          </div>

          {/* Default / zero horizontal anchor */}
          <div
            className="absolute right-2.5 left-2.5 h-px translate-y-1/2 bg-white/55"
            style={{ bottom: `${defaultPct}%` }}
          />

          {/* Crisp pure-white horizontal indicator bar */}
          <div
            className="absolute right-1.5 left-1.5 h-[2px] translate-y-1/2 bg-white"
            style={{ bottom: `${pct}%` }}
          />
        </div>
      </div>

      {/* Minus button (bottom = decrease) */}
      <button
        type="button"
        disabled={disabled}
        aria-label={`Decrease ${label}`}
        onClick={() => handleNudge(-1)}
        className="relative flex h-11 w-full shrink-0 items-center justify-center border border-white/15 bg-black text-white/75 transition-colors hover:border-white hover:text-white active:bg-white active:text-black"
      >
        <Minus className="h-4 w-4" strokeWidth={1.8} />
        {showHints && !disabled && <Keycap className="absolute -top-2 -right-2 z-30">↓</Keycap>}
      </button>

      {/* Clean Reset button */}
      <button
        type="button"
        disabled={disabled || !isModified}
        onClick={handleReset}
        title="Reset (Backspace or 0)"
        className="relative mt-2 flex h-10 w-full shrink-0 items-center justify-center gap-1.5 bg-black text-[12px] font-medium text-white/65 transition-colors hover:bg-white hover:text-black disabled:pointer-events-none disabled:opacity-20"
      >
        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
        <span>Reset</span>
        {showHints && !disabled && isModified && (
          <Keycap className="absolute top-1/2 -right-2 z-30 -translate-y-1/2">⌫</Keycap>
        )}
      </button>
    </aside>
  );
};
