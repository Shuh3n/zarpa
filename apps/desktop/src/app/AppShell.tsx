import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useI18n } from "../i18n/I18n";
import { Icon, type IconName } from "../ui/Icon";
import { transition } from "../ui/motion";
import "./AppShell.css";

export interface NavItem<K extends string> {
  key: K;
  label: string;
  icon?: IconName;
}

interface AppShellProps<K extends string> {
  items: NavItem<K>[];
  active: K;
  onNavigate: (key: K) => void;
  /** Shown at the right end of the navigation bar. */
  trailing?: ReactNode;
  children: ReactNode;
}

/** Top navigation with an animated active indicator, plus the current screen. */
export function AppShell<K extends string>({
  items,
  active,
  onNavigate,
  trailing,
  children,
}: AppShellProps<K>) {
  const { t } = useI18n();
  return (
    <div className="shell">
      {items.length > 1 && (
        <div className="shell__bar">
          <nav className="shell__nav" aria-label={t("navAria")}>
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                className="shell__tab"
                aria-current={item.key === active ? "page" : undefined}
                onClick={() => onNavigate(item.key)}
              >
                {item.icon && <Icon name={item.icon} size={17} />}
                {item.label}
                {item.key === active && (
                  <motion.span
                    className="shell__indicator"
                    layoutId="shell-indicator"
                    transition={transition.base}
                  />
                )}
              </button>
            ))}
          </nav>
          {trailing}
        </div>
      )}
      <div className="shell__content">{children}</div>
    </div>
  );
}
