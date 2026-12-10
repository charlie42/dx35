import type React from 'react';

interface EmptyStateProps {
  onChoosePhoto: () => void;
  onLoadSample: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ onChoosePhoto, onLoadSample }) => (
  <div className="absolute inset-0 flex items-center justify-center bg-black p-8">
    <div className="flex w-full max-w-[340px] flex-col items-center text-center">
      {/* Quiet 3:2 35mm frame aperture mark */}
      <div
        aria-hidden="true"
        className="mb-7 flex h-10 w-[60px] items-center justify-center rounded-[2px] border border-white/[0.18]"
      >
        <div className="h-6 w-[44px] border border-white/[0.08]" />
      </div>

      <h1 className="text-[19px] font-medium tracking-[-0.02em] text-[#f5f5f5]">Open a photo</h1>
      <p className="mt-2 max-w-[260px] text-[13px] leading-[1.55] text-white/40">
        Real-time 35mm film emulation and darkroom grading, 100% local.
      </p>

      <div className="mt-7 flex w-full flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onChoosePhoto}
          className="flex h-10 flex-1 items-center justify-center rounded-[2px] bg-[#f5f5f5] px-4 text-[13px] font-medium text-black transition-all duration-150 hover:bg-white active:scale-[0.985]"
        >
          Choose Photo
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="flex h-10 flex-1 items-center justify-center rounded-[2px] border border-white/[0.14] bg-black px-4 text-[13px] font-medium text-white/75 transition-all duration-150 hover:border-white/35 hover:bg-white/[0.04] hover:text-white active:scale-[0.985]"
        >
          Try Sample
        </button>
      </div>

      <div className="mt-7 flex items-center gap-2.5 font-mono text-[10.5px] tracking-[0.04em] text-white/25">
        <span>Drop image</span>
        <span className="text-white/15">·</span>
        <span>Paste ⌘V</span>
        <span className="text-white/15">·</span>
        <span>.CUBE</span>
      </div>
    </div>
  </div>
);
