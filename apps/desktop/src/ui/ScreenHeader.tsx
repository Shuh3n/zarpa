import type { ReactNode } from "react";
import { useI18n } from "../i18n/I18n";
import { Icon, type IconName } from "./Icon";

export interface ScreenHeaderProps {
  /** Hue of the badge: cyan receives, orange sends, red when something is wrong. */
  tone: "receive" | "send" | "danger";
  icon: IconName;
  title: string;
  subtitle?: string;
  /** A ring breathes out of the badge, for a screen that is live (receiving). */
  live?: boolean;
  onBack?: () => void;
  /** Shown on the right (for example "Stop receiving"). */
  actions?: ReactNode;
}

/** Back button, then the screen's badge, title and one line of context. */
export function ScreenHeader({
  tone,
  icon,
  title,
  subtitle,
  live = false,
  onBack,
  actions,
}: ScreenHeaderProps) {
  const { t } = useI18n();
  return (
    <div className="screen-head">
      {onBack && (
        <button type="button" className="screen-head__back" onClick={onBack}>
          <Icon name="back" size={16} />
          {t("back")}
        </button>
      )}
      <header className="screen-head__row">
        <span
          className={`screen-head__badge screen-head__badge--${tone}${live ? " screen-head__badge--live" : ""}`}
          aria-hidden="true"
        >
          <Icon name={icon} size={22} />
        </span>
        <div className="screen-head__text">
          <h1 className="screen-head__title">{title}</h1>
          {subtitle && <p className="screen-head__subtitle">{subtitle}</p>}
        </div>
        {actions}
      </header>
    </div>
  );
}
