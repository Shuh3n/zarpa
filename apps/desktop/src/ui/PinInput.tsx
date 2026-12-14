import { useId, useState } from "react";

export interface PinInputProps {
  label: string;
  /** Digits typed so far. */
  value: string;
  onChange: (value: string) => void;
  /** Called once all digits are in, typed or pasted. */
  onComplete?: (value: string) => void;
  length?: number;
  /** Shown under the boxes and announced with the field; marks it invalid. */
  error?: string;
  autoFocus?: boolean;
  id?: string;
}

/**
 * A PIN drawn as one box per digit. Underneath it is a single real input, so the label, paste,
 * one-time-code autofill and screen readers work as on any text field. Typing fills the next
 * box, Backspace empties the last one, and a pasted PIN with spaces or dashes fills them all.
 */
export function PinInput({
  label,
  value,
  onChange,
  onComplete,
  length = 6,
  error,
  autoFocus,
  id,
}: PinInputProps) {
  const autoId = useId();
  const inputId = id ?? `pin-${autoId}`;
  const errorId = `${inputId}-error`;
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, length - 1);

  return (
    <div className="pin-input">
      <div className="pin-input__boxes" data-invalid={error ? "true" : undefined}>
        <input
          id={inputId}
          className="pin-input__field"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          spellCheck={false}
          maxLength={length * 2}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          // Keep the caret at the end: the boxes only grow or shrink from there.
          onSelect={(e) => {
            const end = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(end, end);
          }}
          autoFocus={autoFocus}
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, length);
            onChange(digits);
            if (digits.length === length && digits !== value) onComplete?.(digits);
          }}
        />
        {Array.from({ length }, (_, i) => (
          <span
            key={i}
            className="pin-input__cell"
            aria-hidden="true"
            data-active={focused && i === active ? "true" : undefined}
            data-filled={i < value.length ? "true" : undefined}
          >
            {value[i] ?? ""}
          </span>
        ))}
      </div>
      {error && (
        <span id={errorId} role="alert" className="pin-input__error">
          {error}
        </span>
      )}
    </div>
  );
}
