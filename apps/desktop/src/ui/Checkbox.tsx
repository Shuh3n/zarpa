import { motion } from "motion/react";
import { duration, ease } from "./motion";

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/**
 * A native checkbox (keyboard, form and screen-reader behavior intact) drawn as an animated box:
 * the fill pops in and the tick draws itself on; both run backwards when unchecked.
 */
export function Checkbox({ label, checked, onChange, disabled }: CheckboxProps) {
  return (
    <label className="checkbox">
      <input
        className="checkbox__input"
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <motion.span
        className="checkbox__box"
        aria-hidden="true"
        initial={false}
        animate={checked ? "on" : "off"}
        variants={{
          off: { scale: 1 },
          on: { scale: [1, 0.86, 1.06, 1] },
        }}
        transition={{ duration: duration.slow, ease: ease.out }}
      >
        <svg viewBox="0 0 24 24">
          <motion.path
            d="m5 12.5 4.5 4.5L19 7"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
            transition={{ duration: duration.base, ease: ease.out, delay: checked ? 0.06 : 0 }}
          />
        </svg>
      </motion.span>
      <span className="checkbox__label">{label}</span>
    </label>
  );
}
