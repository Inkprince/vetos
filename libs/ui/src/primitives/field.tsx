'use client';
import { ChevronDown, CircleAlert } from 'lucide-react';
import {
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from 'react';
import { cn } from '../cn';

const CONTROL =
  'w-full rounded-control border bg-surface px-3 text-base text-ink placeholder:text-ink-2 disabled:bg-surface-2 disabled:opacity-70';
const border = (error?: string) => (error ? 'border-bad' : 'border-line-strong');

interface FieldChrome {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  /** Keeps the label for screen readers only, when the surroundings already name the control. */
  hideLabel?: boolean;
  className?: string;
}

interface FieldFrameProps extends FieldChrome {
  id: string;
  required?: boolean | undefined;
  children: ReactNode;
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  hideLabel,
  required,
  className,
  children,
}: FieldFrameProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={cn('text-sm font-semibold text-ink', hideLabel && 'sr-only')}>
        {label}
        {required === false && (
          <>
            {' '}
            <span className="font-normal text-ink-2">(optional)</span>
          </>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-ink-2">
          {hint}
        </p>
      )}
      {/* Always mounted, so a screen reader announces the message when it appears. */}
      <p
        id={`${id}-error`}
        aria-live="polite"
        className={cn('text-sm text-bad', !error && 'sr-only')}
      >
        {error && (
          <span className="flex items-start gap-1.5">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {error}
          </span>
        )}
      </p>
    </div>
  );
}

const describedBy = (id: string, hint?: string, error?: string): string | undefined => {
  if (error) return `${id}-error`;
  return hint ? `${id}-hint` : undefined;
};

/** `optional` marks the exceptions; fields are required unless they say so. */
type WithOptional<T> = Omit<T, 'className'> & FieldChrome & { optional?: boolean };

export function Input({
  label,
  hint,
  error,
  hideLabel,
  className,
  optional,
  id,
  ref,
  ...rest
}: WithOptional<InputHTMLAttributes<HTMLInputElement>> & { ref?: Ref<HTMLInputElement> }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <FieldFrame
      {...{
        id: fieldId,
        label,
        hint,
        error,
        hideLabel: hideLabel ?? false,
        required: optional ? false : undefined,
        ...(className ? { className } : {}),
      }}
    >
      <input
        ref={ref}
        id={fieldId}
        className={cn(CONTROL, border(error), 'min-h-11')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        {...rest}
      />
    </FieldFrame>
  );
}

export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  className,
  optional,
  id,
  ref,
  rows = 4,
  ...rest
}: WithOptional<TextareaHTMLAttributes<HTMLTextAreaElement>> & { ref?: Ref<HTMLTextAreaElement> }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <FieldFrame
      {...{
        id: fieldId,
        label,
        hint,
        error,
        hideLabel: hideLabel ?? false,
        required: optional ? false : undefined,
        ...(className ? { className } : {}),
      }}
    >
      <textarea
        ref={ref}
        id={fieldId}
        rows={rows}
        className={cn(CONTROL, border(error), 'py-2.5')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        {...rest}
      />
    </FieldFrame>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  label,
  hint,
  error,
  hideLabel,
  className,
  optional,
  id,
  ref,
  options,
  placeholder,
  ...rest
}: WithOptional<SelectHTMLAttributes<HTMLSelectElement>> & {
  options: readonly SelectOption[];
  placeholder?: string;
  ref?: Ref<HTMLSelectElement>;
}) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <FieldFrame
      {...{
        id: fieldId,
        label,
        hint,
        error,
        hideLabel: hideLabel ?? false,
        required: optional ? false : undefined,
        ...(className ? { className } : {}),
      }}
    >
      <span className="relative">
        <select
          ref={ref}
          id={fieldId}
          className={cn(CONTROL, border(error), 'min-h-11 appearance-none pr-10')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fieldId, hint, error)}
          {...rest}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-2"
        />
      </span>
    </FieldFrame>
  );
}

type ToggleProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode;
  hint?: string;
  ref?: Ref<HTMLInputElement>;
};

function Toggle({
  kind,
  label,
  hint,
  className,
  id,
  ref,
  ...rest
}: ToggleProps & { kind: 'checkbox' | 'radio' }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <input
        ref={ref}
        id={fieldId}
        type={kind}
        className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]"
        aria-describedby={hint ? `${fieldId}-hint` : undefined}
        {...rest}
      />
      <span>
        <label htmlFor={fieldId} className="text-base text-ink">
          {label}
        </label>
        {hint && (
          <span id={`${fieldId}-hint`} className="block text-sm text-ink-2">
            {hint}
          </span>
        )}
      </span>
    </div>
  );
}

export const Checkbox = (props: ToggleProps) => <Toggle kind="checkbox" {...props} />;
export const Radio = (props: ToggleProps) => <Toggle kind="radio" {...props} />;

export function RadioGroup({
  legend,
  name,
  value,
  onChange,
  options,
  className,
}: {
  legend: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly (SelectOption & { hint?: string })[];
  className?: string;
}) {
  return (
    <fieldset className={cn('flex flex-col gap-3', className)}>
      <legend className="mb-2 text-sm font-semibold text-ink">{legend}</legend>
      {options.map((o) => (
        <Radio
          key={o.value}
          name={name}
          value={o.value}
          label={o.label}
          {...(o.hint ? { hint: o.hint } : {})}
          checked={value === o.value}
          onChange={() => onChange(o.value)}
        />
      ))}
    </fieldset>
  );
}
