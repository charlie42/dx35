import React from 'react';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  format?: (v: number) => string;
  onChange: (value: number) => void;
  hint?: string;
}

export const Slider: React.FC<SliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = 0,
  format,
  onChange,
  hint,
}) => {
  const isModified = Math.abs(value - defaultValue) > step * 0.5;
  const formatted = format
    ? format(value)
    : (value > 0 && min < 0 ? '+' : '') + Math.round(value * 100);

  return (
    <div className="group flex flex-col gap-0.5 py-1">
      <div className="flex items-center justify-between text-[11px] tracking-wide">
        <button
          type="button"
          title={hint ? `${hint} (double-click to reset)` : 'Double-click to reset'}
          onDoubleClick={() => onChange(defaultValue)}
          className={`text-left transition-colors ${
            isModified ? 'text-[#f2f2ee]' : 'text-[#8e8e93] group-hover:text-[#c7c7cc]'
          }`}
        >
          {label}
        </button>
        <span
          className={`font-mono text-[10px] tabular-nums ${
            isModified ? 'text-[#e5e5e0]' : 'text-[#636366]'
          }`}
        >
          {formatted}
        </span>
      </div>
      <input
        type="range"
        className="vsco-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onDoubleClick={() => onChange(defaultValue)}
      />
    </div>
  );
};
