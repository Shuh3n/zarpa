import { useId, type KeyboardEvent } from "react";

export interface NumberFieldProps {
  label: string;
  /** The text in the field: digits only, possibly empty while the user edits it. */
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  step?: number;
  /** Accessible names of the − and + buttons. */
  decrementLabel: string;
  incrementLabel: string;
  /** Shown under the field and announced with it; marks the field invalid. */
  error?: string;
  id?: string;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * A whole-number field with − and + buttons instead of the browser's spinners. Typing keeps
 * only digits; the buttons and ArrowUp/ArrowDown step and stay within `min`–`max`.
 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  decrementLabel,
  incrementLabel,
  error,
  id,
}: NumberFieldProps) {
  const autoId = useId();
  const inputId = id ?? `number-${autoId}`;
  const errorId = `${inputId}-error`;
  const current = value === "" ? null : Number(value);

  const stepBy = (delta: number) => {
    const next = current === null ? min : clamp(current + delta, min, max);
    onChange(String(next));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      stepBy(e.key === "ArrowUp" ? step : -step);
    }
  };

  return (
    <div className="number-field">
      <div className="number-field__control" data-invalid={error ? "true" : undefined}>
        <button
          type="button"
          className="number-field__step"
          aria-label={decrementLabel}
          disabled={current !== null && current <= min}
          onClick={() => stepBy(-step)}
        >
          <span aria-hidden="true">−</span>
        </button>
        <input
          id={inputId}
          className="number-field__input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 9))}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="number-field__step"
          aria-label={incrementLabel}
          disabled={current !== null && current >= max}
          onClick={() => stepBy(step)}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      {error && (
        <span id={errorId} className="number-field__error">
          {error}
        </span>
      )}
    </div>
  );
}
