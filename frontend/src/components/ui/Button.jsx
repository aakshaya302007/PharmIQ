import React from 'react';
import { cn } from '../../utils/cn';

const VARIANTS = {
  primary: 'bg-[#0F766E] text-white hover:bg-[#115E59] border border-transparent',
  secondary: 'bg-white text-[#0F172A] border border-[#E2E8F0] hover:bg-slate-50',
  danger: 'bg-[#DC2626] text-white hover:bg-red-700 border border-transparent',
  ghost:
    'bg-transparent text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 border border-transparent',
};

const SIZES = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-4 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  disabled = false,
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none',
        VARIANTS[variant] || VARIANTS.primary,
        SIZES[size] || SIZES.md,
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
