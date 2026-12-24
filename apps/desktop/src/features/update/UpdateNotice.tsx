import { AnimatePresence, motion } from "motion/react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../../i18n/I18n";
import { Button, Icon, ProgressBar, Tooltip } from "../../ui";
import { transition } from "../../ui/motion";
import type { OfferedUpdate, UpdateState } from "./useUpdater";
import "./UpdateNotice.css";

export interface UpdateNoticeProps {
  /** The update to offer, or null to show nothing. */
  offered: OfferedUpdate | null;
  state: UpdateState;
  onInstall: () => void;
}

/**
 * The offered update: a card that waits for the user, and the bubble it collapses into.
 * It opens on every start and never takes focus on its own.
 */
export function UpdateNotice({ offered, state, onInstall }: UpdateNoticeProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  const bubble = useRef<HTMLButtonElement>(null);
  const cardId = useId();

  const title = offered ? t("updateNoticeTitle", { version: offered.version }) : "";
  const percent = state.kind === "downloading" ? state.percent : null;
  const failure = state.kind === "error" && state.step === "install" ? state.message : null;

  const collapseToBubble = () => {
    setOpen(false);
    bubble.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    collapseToBubble();
  };

  return (
    <div className="update-notice" onKeyDown={onKeyDown}>
      {/* Always mounted, so the text that appears later is announced. */}
      <p className="update-notice__live" aria-live="polite">
        {title}
      </p>
      {offered && (
        <>
          <Tooltip text={t("updateBubble", { version: offered.version })}>
            <button
              ref={bubble}
              type="button"
              className="update-notice__bubble"
              aria-label={t("updateBubble", { version: offered.version })}
              aria-expanded={open}
              aria-controls={open ? cardId : undefined}
              onClick={() => setOpen((o) => !o)}
            >
              <Icon name="update" size={17} />
              {percent !== null && <span className="update-notice__percent">{percent}%</span>}
              <span className="update-notice__dot" aria-hidden="true" />
            </button>
          </Tooltip>
          <AnimatePresence>
            {open && (
              <motion.div
                id={cardId}
                key="card"
                className="update-notice__card"
                role="region"
                aria-label={t("updateRegion")}
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={transition.base}
              >
                <h2 className="update-notice__title">{title}</h2>
                <p className="update-notice__text">{t("updateNoticeText")}</p>
                {percent !== null && (
                  <ProgressBar value={percent / 100} label={t("updatesDownloading")} />
                )}
                {failure !== null && (
                  <p className="update-notice__error" role="alert">
                    {t("updatesInstallError", { message: failure })}
                  </p>
                )}
                <div className="update-notice__actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    // A click from the keyboard has no click count.
                    onClick={(e) => (e.detail === 0 ? collapseToBubble() : setOpen(false))}
                  >
                    {t("updateLater")}
                  </Button>
                  {percent === null && (
                    <Button size="sm" onClick={onInstall}>
                      {failure === null ? t("updateNow") : t("updateRetry")}
                    </Button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}
