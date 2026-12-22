import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { Listbox, type ListboxChange } from './Listbox';
import { cn } from './cn';

const CONTROL =
  'h-10 w-full rounded-xl border bg-white/60 px-3 py-1 text-sm text-ink shadow-sm placeholder:text-ink-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/5';

interface FieldShellProps {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  children: ReactNode;
  className?: string | undefined;
}

function FieldShell({ id, label, error, hint, children, className }: FieldShellProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium leading-none text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  containerClassName?: string;
}

export function TextField({ label, error, hint, id, className, containerClassName, ...rest }: TextFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint} className={containerClassName}>
      <input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={cn(CONTROL, error ? 'border-danger' : 'border-line', className)}
        {...rest}
      />
    </FieldShell>
  );
}

export interface SelectFieldProps {
  label: string;
  value: string;
  onChange: (event: ListboxChange) => void;
  /** Plain `<option value>` elements, as with a native select. */
  children: ReactNode;
  error?: string | undefined;
  hint?: string | undefined;
  id?: string;
  disabled?: boolean | undefined;
  className?: string;
  containerClassName?: string;
}

export function SelectField({ label, error, hint, id, className, containerClassName, children, value, onChange, disabled }: SelectFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint} className={containerClassName}>
      <Listbox
        id={fieldId}
        value={value}
        onChange={onChange}
        disabled={disabled}
        isInvalid={Boolean(error)}
        ariaDescribedBy={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={className}
      >
        {children}
      </Listbox>
    </FieldShell>
  );
}

/** An unlabelled-looking control for toolbars; still has an accessible label. */
export function ToolbarSelect({ label, className, children, value, onChange, disabled }: Omit<SelectFieldProps, 'error' | 'hint' | 'id' | 'containerClassName'>) {
  return (
    <div className="w-full sm:w-auto">
      <Listbox ariaLabel={label} value={value} onChange={onChange} disabled={disabled} className={cn('h-9 min-w-36', className)}>
        {children}
      </Listbox>
    </div>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  /** Visually hide the label text (it stays the accessible name). */
  isLabelHidden?: boolean;
}

export function Switch({ checked, onChange, label, disabled = false, isLabelHidden = false }: SwitchProps) {
  return (
    <label className={cn('inline-flex items-center gap-2 text-sm text-ink', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={isLabelHidden ? label : undefined}
        disabled={disabled}
        onClick={() => {
          onChange(!checked);
        }}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-line',
        )}
      >
        <span className={cn('inline-block size-4 rounded-full bg-surface shadow-sm ring-0 transition-transform', checked ? 'translate-x-4.5 rtl:-translate-x-4.5' : 'translate-x-0.5 rtl:-translate-x-0.5')} />
      </button>
      {isLabelHidden ? null : <span>{label}</span>}
    </label>
  );
}
