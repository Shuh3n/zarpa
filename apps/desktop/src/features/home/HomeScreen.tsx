import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18n";
import logo from "../../logo-mark.svg";
import { Icon, type IconName } from "../../ui/Icon";
import { transition } from "../../ui/motion";
import "./HomeScreen.css";

export interface HomeScreenProps {
  /** Whether this PC accepts files right now. */
  receiving: boolean;
  /** Turns receiving on and opens the receive screen. */
  onReceive: () => void;
  onSend: () => void;
}

/** Presentational: the two things Zarpa does, as two big choices. */
export function HomeScreen({ receiving, onReceive, onSend }: HomeScreenProps) {
  const { t } = useI18n();
  return (
    <main className="home">
      <header className="home__header">
        <img className="home__logo" src={logo} alt="" />
        <div>
          <h1 className="home__title">Zarpa</h1>
          <p className="home__tagline">{t("homeTagline")}</p>
        </div>
      </header>

      <div className="home__choices">
        <Choice
          tone="receive"
          icon="receive"
          title={t("homeReceive")}
          hint={t("homeReceiveHint")}
          onClick={onReceive}
          status={
            <span className={`home__status${receiving ? " home__status--on" : ""}`}>
              <span className="home__status-dot" aria-hidden="true" />
              {receiving ? t("homeReceiveOn") : t("homeReceiveOff")}
            </span>
          }
        />
        <Choice
          tone="send"
          icon="send"
          title={t("homeSend")}
          hint={t("homeSendHint")}
          onClick={onSend}
        />
      </div>
    </main>
  );
}

function Choice({
  tone,
  icon,
  title,
  hint,
  status,
  onClick,
}: {
  tone: "receive" | "send";
  icon: IconName;
  title: string;
  hint: string;
  status?: ReactNode;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      className={`choice choice--${tone}`}
      onClick={onClick}
      initial="rest"
      animate="rest"
      whileHover="hover"
      whileTap="press"
      variants={{
        rest: { y: 0, scale: 1 },
        hover: { y: -4, scale: 1 },
        press: { y: 0, scale: 0.98 },
      }}
      transition={transition.base}
    >
      <motion.span
        className="choice__icon"
        aria-hidden="true"
        variants={{
          rest: { x: 0, y: 0 },
          hover: tone === "receive" ? { x: 0, y: 3 } : { x: 3, y: -3 },
          press: { x: 0, y: 0 },
        }}
        transition={transition.base}
      >
        <Icon name={icon} size={30} />
      </motion.span>
      <span className="choice__title">{title}</span>
      <span className="choice__hint">{hint}</span>
      {status && <span className="choice__foot">{status}</span>}
    </motion.button>
  );
}
