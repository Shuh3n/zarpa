import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useI18n } from "../../i18n/I18n";
import { formatBytes, formatDateTime } from "../../lib/format";
import { Button, Icon, Modal, fileIcon } from "../../ui";
import { transition } from "../../ui/motion";
import type { HistoryEntry } from "./history";
import "./HistoryScreen.css";

export interface HistoryScreenProps {
  entries: HistoryEntry[];
  onShow: (path: string) => void;
  onClear: () => Promise<void>;
}

/** Presentational: received files, newest first. */
export function HistoryScreen({ entries, onShow, onClear }: HistoryScreenProps) {
  const { t, lang } = useI18n();
  const [confirming, setConfirming] = useState(false);

  const clear = async () => {
    await onClear();
    setConfirming(false);
  };

  return (
    <main className="page">
      <header className="page__header">
        <h1 className="page__title">{t("historyTitle")}</h1>
        <Button variant="ghost" disabled={entries.length === 0} onClick={() => setConfirming(true)}>
          <Icon name="trash" size={16} />
          {t("historyClear")}
        </Button>
      </header>

      {entries.length === 0 ? (
        <div className="page__empty history__empty">
          <span className="history__empty-icon" aria-hidden="true">
            <Icon name="history" size={28} />
          </span>
          <p>{t("historyEmpty")}</p>
        </div>
      ) : (
        <ul className="history">
          <AnimatePresence initial={false}>
            {entries.map((entry) => (
              <motion.li
                key={`${entry.path}:${entry.receivedAt}`}
                layout
                className="history__item"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={transition.base}
              >
                <span className="history__icon" data-kind={fileIcon(entry.name)} aria-hidden="true">
                  <Icon name={fileIcon(entry.name)} size={20} />
                </span>
                <div className="history__text">
                  <span className="history__name">{entry.name}</span>
                  <span className="history__meta">
                    <span>{formatBytes(entry.size)}</span>
                    <span className="history__when">
                      <Icon name="history" size={13} />
                      {formatDateTime(entry.receivedAt, lang)}
                    </span>
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onShow(entry.path)}
                  aria-label={t("showInFolder", { name: entry.name })}
                >
                  <Icon name="folder" size={15} />
                  {t("show")}
                </Button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("historyConfirmTitle")}
        description={t("historyConfirmBody")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t("cancel")}
            </Button>
            <Button variant="danger" onClick={() => void clear()}>
              {t("historyConfirm")}
            </Button>
          </>
        }
      />
    </main>
  );
}
