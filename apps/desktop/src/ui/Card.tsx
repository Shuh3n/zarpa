import { AnimatePresence, motion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { transition } from "./motion";

export interface CardProps {
  title: ReactNode;
  /** Decorative icon before the title. */
  icon?: IconName;
  subtitle?: ReactNode;
  /** Shown on the right of the header (buttons, badges). */
  actions?: ReactNode;
  /** When true the header toggles the body open and closed. */
  expandable?: boolean;
  defaultExpanded?: boolean;
  children?: ReactNode;
}

export function Card({
  title,
  icon,
  subtitle,
  actions,
  expandable = false,
  defaultExpanded = false,
  children,
}: CardProps) {
  const [expanded, setExpanded] = useState(!expandable || defaultExpanded);
  const bodyId = useId();

  const heading = (
    <span className="card__heading">
      <span className="card__title">{title}</span>
      {subtitle && <span className="card__subtitle">{subtitle}</span>}
    </span>
  );

  return (
    <motion.section layout="position" className="card">
      <div className="card__header">
        {icon && (
          <span className="card__icon" aria-hidden="true">
            <Icon name={icon} size={18} />
          </span>
        )}
        {expandable ? (
          <button
            type="button"
            className="card__toggle"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((open) => !open)}
          >
            {heading}
            <motion.svg
              className="card__chevron"
              viewBox="0 0 16 16"
              aria-hidden="true"
              animate={{ rotate: expanded ? 180 : 0 }}
              transition={transition.base}
            >
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" />
            </motion.svg>
          </button>
        ) : (
          heading
        )}
        {actions && <div className="card__actions">{actions}</div>}
      </div>

      <AnimatePresence initial={false}>
        {expanded && children && (
          <motion.div
            id={bodyId}
            key="body"
            className="card__body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={transition.slow}
          >
            <div className="card__content">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
