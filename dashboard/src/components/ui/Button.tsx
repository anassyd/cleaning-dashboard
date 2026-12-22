import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';
import { Spinner } from './Spinner';

/** shadcn/ui button variants. `primary` and `danger` are kept as aliases of `default` and `destructive`. */
type Variant = 'default' | 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'danger';
type Size = 'sm' | 'md';

const VARIANTS: Record<Variant, string> = {
  default: 'bg-primary text-on-primary shadow-pill hover:bg-primary-hover',
  primary: 'bg-primary text-on-primary shadow-pill hover:bg-primary-hover',
  secondary: 'bg-surface-muted text-ink hover:bg-surface-muted/80',
  outline: 'border border-glass-edge bg-surface text-ink shadow-sm backdrop-blur-md hover:bg-accent-soft',
  ghost: 'text-ink hover:bg-accent-soft',
  destructive: 'bg-danger text-white shadow-sm hover:bg-danger/90',
  danger: 'bg-danger text-white shadow-sm hover:bg-danger/90',
};
const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3.5 text-xs gap-1.5',
  md: 'h-10 px-5 text-sm gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  isLoading?: boolean;
  icon?: ReactNode;
}

export function Button({ variant = 'default', size = 'md', isLoading = false, icon, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled === true || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {isLoading ? <Spinner /> : icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children: ReactNode;
}

/** A square ghost icon-only button. `label` is the accessible name and the tooltip. */
export function IconButton({ label, className, children, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-9 items-center justify-center rounded-xl text-accent transition-colors hover:bg-accent-soft hover:text-ink disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
