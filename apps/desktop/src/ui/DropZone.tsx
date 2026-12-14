import type { ReactNode, Ref } from "react";
import { Icon } from "./Icon";

export interface DropZoneProps {
  /** Big line, such as "Drop files here". */
  title: string;
  /** Smaller line under it. */
  hint?: string;
  /** Files are being dragged over this zone. */
  active?: boolean;
  /** Dropping here does nothing right now; the hint says why. */
  disabled?: boolean;
  /** The keyboard path: buttons that pick the same files. */
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Where files dragged from the system can be dropped. The drop itself is detected by the
 * screen that owns the zone (the webview reports file paths, not DOM events); this only draws
 * the target and holds the buttons that do the same from the keyboard.
 */
export function DropZone({ title, hint, active, disabled, children, ref }: DropZoneProps) {
  return (
    <div
      ref={ref}
      role="group"
      aria-label={title}
      className="drop-zone"
      data-active={active && !disabled ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
    >
      <span className="drop-zone__icon" aria-hidden="true">
        <Icon name="receive" size={26} />
      </span>
      <span className="drop-zone__title">{title}</span>
      {hint && <span className="drop-zone__hint">{hint}</span>}
      {children && <div className="drop-zone__actions">{children}</div>}
    </div>
  );
}
