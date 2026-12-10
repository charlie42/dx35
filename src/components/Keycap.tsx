import type React from 'react';

interface KeycapProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * High-contrast monochrome keycap badge shown next to UI elements
 * when the user holds Alt/Option or toggles shortcuts with `?`.
 */
export const Keycap: React.FC<KeycapProps> = ({ children, className = '' }) => (
  <kbd
    className={`pointer-events-none inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[2px] border border-white/25 bg-[#121212] px-1 font-mono text-[10px] font-medium leading-none text-[#f5f5f5] shadow-[0_2px_8px_rgba(0,0,0,0.9)] ${className}`}
  >
    {children}
  </kbd>
);
