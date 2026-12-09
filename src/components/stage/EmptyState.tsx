import { ImagePlus, Sparkles } from 'lucide-react';
import type React from 'react';

interface EmptyStateProps {
  onChoosePhoto: () => void;
  onLoadSample: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ onChoosePhoto, onLoadSample }) => (
  <div className="absolute inset-0 flex items-center justify-center bg-black p-8">
    <div className="flex w-full max-w-[400px] flex-col items-center text-center">
      <div className="mb-6 flex h-16 w-16 items-center justify-center border border-white/25 bg-black">
        <ImagePlus className="h-7 w-7 text-white" strokeWidth={1.5} />
      </div>

      <h1 className="text-[22px] font-medium text-white">Open a photo</h1>
      <p className="mt-2.5 max-w-[300px] text-[14px] leading-relaxed text-white/50">
        Real-time film emulation and darkroom grading, 100% local.
      </p>

      <div className="mt-8 flex w-full flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={onChoosePhoto}
          className="flex h-13 flex-1 items-center justify-center gap-2 bg-white px-5 text-[14px] font-semibold text-black transition-opacity hover:opacity-90"
        >
          <span>Choose Photo</span>
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="flex h-13 flex-1 items-center justify-center gap-2 border border-white/30 bg-black px-5 text-[14px] font-semibold text-white transition-colors hover:border-white"
        >
          <Sparkles className="h-4 w-4" strokeWidth={1.7} />
          <span>Try Sample</span>
        </button>
      </div>

      <div className="mt-7 flex items-center gap-3 text-[12px] text-white/35">
        <span>Drop image</span>
        <span>·</span>
        <span>Paste ⌘V</span>
        <span>·</span>
        <span>.CUBE</span>
      </div>
    </div>
  </div>
);
