import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { formatBytes, formatDateTime } from "../../lib/format";
import { Button, Modal } from "../../ui";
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
  const [confirming, setConfirming] = useState(false);

  const clear = async () => {
    await onClear();
    setConfirming(false);
  };

  return (
    <main className="page">
      <header className="page__header">
        <h1 className="page__title">History</h1>
        <Button variant="ghost" disabled={entries.length === 0} onClick={() => setConfirming(true)}>
          Clear history
        </Button>
      </header>

      {entries.length === 0 ? (
        <p className="page__empty">No files received yet.</p>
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
                <div className="history__text">
                  <span className="history__name">{entry.name}</span>
                  <span className="history__meta">
                    <span>{formatBytes(entry.size)}</span>
                    <span>{formatDateTime(entry.receivedAt)}</span>
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onShow(entry.path)}
                  aria-label={`Show ${entry.name} in folder`}
                >
                  Show
                </Button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Clear history?"
        description="The list is emptied. The files stay on disk."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void clear()}>
              Clear
            </Button>
          </>
        }
      />
    </main>
  );
}
