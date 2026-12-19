import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button, Card, Checkbox, Icon, Modal, NumberField, Select } from "../../ui";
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
  onSetTrusted: (id: string, trusted: boolean) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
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
  onSetTrusted,
  onRename,
  updates,
}: SettingsScreenProps) {
  const { t, lang, pref, setPref } = useI18n();
  const [requirePin, setRequirePin] = useState(settings.requirePin);
  const [ask, setAsk] = useState(settings.askBeforeReceiving);
  const [removing, setRemoving] = useState<PairedDevice | null>(null);
  const [renaming, setRenaming] = useState<PairedDevice | null>(null);
  const [newName, setNewName] = useState("");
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

      <Card icon="folder" title={t("settingsFolder")} subtitle={t("settingsFolderHint")}>
        <div className="setting">
          <code className="setting__path">{dest}</code>
          <Button variant="ghost" size="sm" onClick={() => void pick()}>
            {t("settingsChangeFolder")}
          </Button>
        </div>
      </Card>

      <Card icon="plug" title={t("settingsPort")} subtitle={t("settingsPortHint")}>
        <div className="setting">
          <NumberField
            id="port"
            label={t("settingsPort")}
            value={portText}
            onChange={setPortText}
            min={1024}
            max={65535}
            decrementLabel={t("settingsPortDecrease")}
            incrementLabel={t("settingsPortIncrease")}
            error={portOk ? undefined : t("settingsPortInvalid")}
          />
        </div>
      </Card>

      <Card icon="lock" title={t("settingsRequirePin")} subtitle={t("settingsRequirePinHint")}>
        <Checkbox label={t("settingsRequirePin")} checked={requirePin} onChange={setRequirePin} />
      </Card>

      <Card icon="hand" title={t("settingsAsk")} subtitle={t("settingsAskHint")}>
        <Checkbox label={t("settingsAsk")} checked={ask} onChange={setAsk} />
      </Card>

      <Card icon="devices" title={t("devicesTitle")} subtitle={t("devicesHint")}>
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
                  <Icon name="devices" size={18} className="devices__icon" />
                  <div className="devices__text">
                    <span className="devices__name">{device.name}</span>
                    <span className="setting__note">
                      {t("devicePairedOn", { date: formatDateTime(device.pairedAt, lang) })}
                    </span>
                    <Checkbox
                      label={t("alwaysAllowDevice")}
                      checked={device.trusted}
                      onChange={(on) => void onSetTrusted(device.id, on)}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("renameDeviceAria", { name: device.name })}
                    onClick={() => {
                      setNewName(device.name);
                      setRenaming(device);
                    }}
                  >
                    {t("rename")}
                  </Button>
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

      <Card icon="language" title={t("settingsLanguage")} subtitle={t("settingsLanguageHint")}>
        <div className="setting">
          <Select<LangPref>
            label={t("settingsLanguage")}
            value={pref}
            onChange={setPref}
            options={[
              { value: "system", label: t("languageSystem") },
              { value: "en", label: "English" },
              { value: "es", label: "Español" },
            ]}
          />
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
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title={renaming ? t("renameDeviceTitle", { name: renaming.name }) : ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              {t("cancel")}
            </Button>
            <Button
              disabled={newName.trim() === ""}
              onClick={() => {
                if (renaming) void onRename(renaming.id, newName.trim());
                setRenaming(null);
              }}
            >
              {t("settingsSave")}
            </Button>
          </>
        }
      >
        <label className="rename">
          <span className="rename__label">{t("deviceName")}</span>
          <input
            className="setting__input rename__input"
            value={newName}
            maxLength={40}
            onChange={(e) => setNewName(e.target.value)}
          />
        </label>
      </Modal>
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
