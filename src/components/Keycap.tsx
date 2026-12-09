import type React from 'react';

interface KeycapProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * High-contrast pure-white square keycap badge shown next to UI elements
 * when the user holds Alt/Option or toggles shortcuts with `?`.
 */
export const Keycap: React.FC<KeycapProps> = ({ children, className = '' }) => (
  <kbd
    className={`pointer-events-none inline-flex h-5 min-w-[20px] items-center justify-center border border-black bg-white px-1.5 font-mono text-[11px] font-bold leading-none text-black shadow-[0_2px_10px_rgba(0,0,0,0.9)] ${className}`}
  >
    {children}
  </kbd>
);
