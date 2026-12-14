import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useState } from "react";
import { AppShell, type NavItem } from "./app/AppShell";
import { Gallery } from "./features/gallery/Gallery";
import { useHistory } from "./features/history/history";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { IncomingRequestModal } from "./features/receive/IncomingRequestModal";
import { useIncomingRequests } from "./features/receive/incomingRequests";
import { ReceivePanel } from "./features/receive/ReceivePanel";
import {
  pickFiles,
  pickFolderToSend,
  useOutbox,
  usePeers,
  useSendJobs,
} from "./features/send/send";
import { SendScreen } from "./features/send/SendScreen";
import { useServerInfo } from "./features/receive/serverInfo";
import { useTransfers, type TransferEvent } from "./features/receive/transfers";
import { pickFolder, useAccess, useSettings, type Settings } from "./features/settings/settings";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { useUpdater } from "./features/update/useUpdater";
import { I18nProvider, useI18n } from "./i18n/I18n";
import { formatBytes } from "./lib/format";
import { Screen, ToastProvider, useToast } from "./ui";

type ScreenKey = "receive" | "send" | "history" | "settings" | "gallery";

const qrSvg = (text: string) => invoke<string>("qr_svg", { text });
const showFile = (path: string) => void revealItemInDir(path);

export default function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <Screens />
      </ToastProvider>
    </I18nProvider>
  );
}

/** Container: wires Tauri data and actions into the screens. */
function Screens() {
  const [screen, setScreen] = useState<ScreenKey>("receive");
  const toast = useToast();
  const { t } = useI18n();
  const nav: NavItem<ScreenKey>[] = [
    { key: "receive", label: t("navReceive") },
    { key: "send", label: t("navSend") },
    { key: "history", label: t("navHistory") },
    { key: "settings", label: t("navSettings") },
    ...(import.meta.env.DEV ? [{ key: "gallery" as const, label: t("navDesign") }] : []),
  ];
  const { info, refresh } = useServerInfo();
  const { entries, clear } = useHistory();
  const { settings, save } = useSettings();
  const { access, renewPin, revoke } = useAccess();
  const { requests, answer } = useIncomingRequests();
  const peers = usePeers();
  const outbox = useOutbox();
  const sendJobs = useSendJobs();
  const updater = useUpdater();
  const { state: updateState, check: checkUpdate } = updater;

  // Silent check once at start: only an available update shows anything.
  useEffect(() => {
    void checkUpdate({ silent: true });
  }, [checkUpdate]);

  const offeredVersion = updateState.kind === "available" ? updateState.version : null;
  useEffect(() => {
    if (offeredVersion) {
      toast({
        title: t("toastUpdateAvailable", { version: offeredVersion }),
        description: t("toastUpdateHint"),
        tone: "info",
      });
    }
  }, [offeredVersion, toast, t]);

  const addToOutbox = async () => {
    const paths = await pickFiles();
    if (!paths) return;
    try {
      await outbox.add(paths);
    } catch (err) {
      console.warn("outbox_add failed", err);
    }
  };

  const onTransfer = useCallback(
    (event: TransferEvent) => {
      if (event.type === "completed") {
        toast({
          title: t("toastReceived", { name: event.name }),
          description: formatBytes(event.size),
          tone: "success",
        });
      }
    },
    [toast, t],
  );
  const { transfers, clearFinished } = useTransfers(onTransfer);

  const saveSettings = async (next: Settings) => {
    const restarts = settings?.dest !== next.dest || settings?.port !== next.port;
    await save(next);
    refresh();
    toast({
      title: t("toastSettingsSaved"),
      description: restarts ? t("toastReceiverRestarted") : undefined,
      tone: "success",
    });
  };

  return (
    <AppShell items={nav} active={screen} onNavigate={setScreen}>
      <Screen screenKey={screen}>
        {screen === "receive" && (
          <ReceivePanel
            info={info}
            transfers={transfers}
            onCopy={(url) => navigator.clipboard.writeText(url)}
            onOpenFolder={() => {
              if (info) showFile(info.dest);
            }}
            onShowFile={showFile}
            onClearFinished={clearFinished}
            pin={access?.requirePin ? access.pin : null}
            onRenewPin={renewPin}
            qrSvg={qrSvg}
          />
        )}
        {screen === "send" && (
          <SendScreen
            peers={peers}
            jobs={sendJobs.jobs}
            outbox={outbox.items}
            onPickFiles={pickFiles}
            onPickFolder={pickFolderToSend}
            onSend={sendJobs.send}
            onPair={sendJobs.pair}
            onCancel={sendJobs.cancel}
            onClearFinished={sendJobs.clearFinished}
            onOutboxAdd={() => void addToOutbox()}
            onOutboxRemove={(id) => void outbox.remove(id)}
          />
        )}
        {screen === "history" && (
          <HistoryScreen entries={entries} onShow={showFile} onClear={clear} />
        )}
        {screen === "settings" && settings && (
          <SettingsScreen
            key={`${settings.dest}:${settings.port}`}
            settings={settings}
            onPickFolder={pickFolder}
            onSave={saveSettings}
            devices={access?.devices ?? []}
            onRevoke={revoke}
            updates={{
              currentVersion: updater.version,
              state: updater.state,
              onCheck: () => void updater.check(),
              onInstall: () => void updater.install(),
            }}
          />
        )}
        {screen === "gallery" && <Gallery />}
      </Screen>
      <IncomingRequestModal request={requests[0] ?? null} onAnswer={answer} />
    </AppShell>
  );
}
