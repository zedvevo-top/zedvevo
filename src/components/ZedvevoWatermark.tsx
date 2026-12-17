import React from 'react';

interface ZedvevoWatermarkProps {
  position?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export const ZedvevoWatermark: React.FC<ZedvevoWatermarkProps> = ({
  position = 'top-right',
  size = 'sm',
  className = '',
}) => {
  const posClass =
    position === 'top-left'
      ? 'top-2 left-2'
      : position === 'bottom-left'
      ? 'bottom-2 left-2'
      : position === 'bottom-right'
      ? 'bottom-2 right-2'
      : 'top-2 right-2';

  const sizeClass =
    size === 'xs' ? 'h-4 px-1.5 text-[8px]' : size === 'md' ? 'h-6 px-2 text-[10px]' : 'h-5 px-1.5 text-[9px]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute ${posClass} ${sizeClass} flex items-center gap-1 rounded bg-[#071B3A]/65 backdrop-blur-sm border border-white/15 shadow-sm z-10 ${className}`}
    >
      <img
        src="/assets/zedvevo-icon.svg"
        alt=""
        className={size === 'xs' ? 'w-3 h-3 rounded-xs' : size === 'md' ? 'w-4 h-4 rounded-xs' : 'w-3.5 h-3.5 rounded-xs'}
      />
      <span className="font-bold tracking-wider uppercase text-white/90 leading-none">ZEDVEVO</span>
    </div>
  );
};
