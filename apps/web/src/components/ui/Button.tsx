import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'orbit-accent-bg border-white/20 backdrop-blur-md',
  secondary:
    'orbit-subsurface orbit-text-primary backdrop-blur-md hover:border-[var(--border-strong)] hover:bg-[var(--accent-soft)]',
  danger: 'border-red-500/35 bg-red-500/10 text-red-600 backdrop-blur-md hover:bg-red-500/20',
  ghost:
    'bg-transparent orbit-text-secondary border-transparent hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const sizeClass = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm';
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border font-semibold transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50 ${sizeClass} ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
