import { motion } from "motion/react";

export type ProgressStatus = "active" | "success" | "warning" | "error";

export interface ProgressBarProps {
  /** 0 to 1. Out-of-range values are clamped. */
  value: number;
  status?: ProgressStatus;
  label: string;
}

const clamp = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** The fill eases to each new value with a spring, so progress never jumps. */
export function ProgressBar({ value, status = "active", label }: ProgressBarProps) {
  const percent = Math.round(clamp(value) * 100);
  return (
    <div
      className={`progress progress--${status}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <motion.div
        className="progress__fill"
        initial={false}
        animate={{ width: `${percent}%` }}
        transition={{ type: "spring", stiffness: 140, damping: 24 }}
      />
    </div>
  );
}
