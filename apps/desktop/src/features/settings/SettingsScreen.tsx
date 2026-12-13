import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button, Card } from "../../ui";
import { transition } from "../../ui/motion";
import type { Settings } from "./settings";
import "./SettingsScreen.css";

export interface SettingsScreenProps {
  settings: Settings;
  /** Resolves to the chosen folder, or null if the user cancelled. */
  onPickFolder: (current: string) => Promise<string | null>;
  /** Rejects with a message for the user if the settings cannot be applied. */
  onSave: (next: Settings) => Promise<void>;
}

const validPort = (port: number) => Number.isInteger(port) && port >= 1024 && port <= 65535;

/** Presentational form. Remount it (with a `key`) to reset it to new saved settings. */
export function SettingsScreen({ settings, onPickFolder, onSave }: SettingsScreenProps) {
  const [dest, setDest] = useState(settings.dest);
  const [portText, setPortText] = useState(String(settings.port));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const port = Number(portText);
  const portOk = validPort(port);
  const changed = dest !== settings.dest || port !== settings.port;

  const pick = async () => {
    const folder = await onPickFolder(dest);
    if (folder) setDest(folder);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({ dest, port });
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="page">
      <header className="page__header">
        <h1 className="page__title">Settings</h1>
      </header>

      <Card
        title="Save received files to"
        subtitle="New uploads go here. Files already saved stay put."
      >
        <div className="setting">
          <code className="setting__path">{dest}</code>
          <Button variant="ghost" size="sm" onClick={() => void pick()}>
            Change folder
          </Button>
        </div>
      </Card>

      <Card
        title="Port"
        subtitle="Phones open http://<this PC>:<port>. Change it if 8000 is taken."
      >
        <div className="setting">
          <input
            id="port"
            className="setting__input"
            aria-label="Port"
            type="number"
            inputMode="numeric"
            min={1024}
            max={65535}
            value={portText}
            onChange={(e) => setPortText(e.target.value)}
            aria-invalid={!portOk}
          />
          {!portOk && <span className="setting__hint">Use a port from 1024 to 65535.</span>}
        </div>
      </Card>

      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            className="setting__error"
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={transition.base}
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="setting__actions">
        <span className="setting__note">Saving restarts the receiver.</span>
        <Button disabled={!changed || !portOk || saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </main>
  );
}
