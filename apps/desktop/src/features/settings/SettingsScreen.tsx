import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button, Card, Modal } from "../../ui";
import { formatDateTime } from "../../lib/format";
import { transition } from "../../ui/motion";
import { describeError } from "../../i18n/errors";
import { useI18n, type LangPref } from "../../i18n/I18n";
import { UpdateCard, type UpdateCardProps } from "../update/UpdateCard";
import type { PairedDevice, Settings } from "./settings";
import "./SettingsScreen.css";

export interface SettingsScreenProps {
  settings: Settings;
  /** Resolves to the chosen folder, or null if the user cancelled. */
  onPickFolder: (current: string) => Promise<string | null>;
  /** Rejects with a message for the user if the settings cannot be applied. */
  onSave: (next: Settings) => Promise<void>;
  devices: PairedDevice[];
  onRevoke: (id: string) => Promise<void>;
  /** Props for the Updates card. The card is hidden when absent. */
  updates?: UpdateCardProps;
}

const validPort = (port: number) => Number.isInteger(port) && port >= 1024 && port <= 65535;

/** Presentational form. Remount it (with a `key`) to reset it to new saved settings. */
export function SettingsScreen({
  settings,
  onPickFolder,
  onSave,
  devices,
  onRevoke,
  updates,
}: SettingsScreenProps) {
  const { t, lang, pref, setPref } = useI18n();
  const [requirePin, setRequirePin] = useState(settings.requirePin);
  const [ask, setAsk] = useState(settings.askBeforeReceiving);
  const [removing, setRemoving] = useState<PairedDevice | null>(null);
  const [dest, setDest] = useState(settings.dest);
  const [portText, setPortText] = useState(String(settings.port));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const port = Number(portText);
  const portOk = validPort(port);
  const changed =
    dest !== settings.dest ||
    port !== settings.port ||
    requirePin !== settings.requirePin ||
    ask !== settings.askBeforeReceiving;

  const pick = async () => {
    const folder = await onPickFolder(dest);
    if (folder) setDest(folder);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({ dest, port, requirePin, askBeforeReceiving: ask });
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="page">
      <header className="page__header">
        <h1 className="page__title">{t("settingsTitle")}</h1>
      </header>

      <Card title={t("settingsFolder")} subtitle={t("settingsFolderHint")}>
        <div className="setting">
          <code className="setting__path">{dest}</code>
          <Button variant="ghost" size="sm" onClick={() => void pick()}>
            {t("settingsChangeFolder")}
          </Button>
        </div>
      </Card>

      <Card title={t("settingsPort")} subtitle={t("settingsPortHint")}>
        <div className="setting">
          <input
            id="port"
            className="setting__input"
            aria-label={t("settingsPort")}
            type="number"
            inputMode="numeric"
            min={1024}
            max={65535}
            value={portText}
            onChange={(e) => setPortText(e.target.value)}
            aria-invalid={!portOk}
          />
          {!portOk && <span className="setting__hint">{t("settingsPortInvalid")}</span>}
        </div>
      </Card>

      <Card title={t("settingsRequirePin")} subtitle={t("settingsRequirePinHint")}>
        <label className="setting setting__toggle">
          <input
            type="checkbox"
            checked={requirePin}
            onChange={(e) => setRequirePin(e.target.checked)}
          />
          <span>{t("settingsRequirePin")}</span>
        </label>
      </Card>

      <Card title={t("settingsAsk")} subtitle={t("settingsAskHint")}>
        <label className="setting setting__toggle">
          <input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
          <span>{t("settingsAsk")}</span>
        </label>
      </Card>

      <Card title={t("devicesTitle")} subtitle={t("devicesHint")}>
        {devices.length === 0 ? (
          <p className="setting__note">{t("devicesEmpty")}</p>
        ) : (
          <ul className="devices">
            <AnimatePresence initial={false}>
              {devices.map((device) => (
                <motion.li
                  key={device.id}
                  className="devices__item"
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={transition.base}
                >
                  <div>
                    <span className="devices__name">{device.name}</span>
                    <span className="setting__note">
                      {t("devicePairedOn", { date: formatDateTime(device.pairedAt, lang) })}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("removeDeviceAria", { name: device.name })}
                    onClick={() => setRemoving(device)}
                  >
                    {t("remove")}
                  </Button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Card>

      <Card title={t("settingsLanguage")} subtitle={t("settingsLanguageHint")}>
        <div className="setting">
          <select
            className="setting__input setting__select"
            aria-label={t("settingsLanguage")}
            value={pref}
            onChange={(e) => setPref(e.target.value as LangPref)}
          >
            <option value="system">{t("languageSystem")}</option>
            <option value="en">English</option>
            <option value="es">Español</option>
          </select>
        </div>
      </Card>

      {updates && <UpdateCard {...updates} />}

      <AnimatePresence initial={false}>
        {error !== null && (
          <motion.p
            className="setting__error"
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={transition.base}
          >
            {describeError(t, error)}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="setting__actions">
        <span className="setting__note">{t("settingsRestartNote")}</span>
        <Button disabled={!changed || !portOk || saving} onClick={() => void save()}>
          {saving ? t("settingsSaving") : t("settingsSave")}
        </Button>
      </div>

      <Modal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={removing ? t("removeDeviceTitle", { name: removing.name }) : ""}
        description={t("removeDeviceBody")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {t("cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (removing) void onRevoke(removing.id);
                setRemoving(null);
              }}
            >
              {t("remove")}
            </Button>
          </>
        }
      />
    </main>
  );
}
