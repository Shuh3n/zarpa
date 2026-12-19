import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useState } from "react";
import { AppShell, type NavItem } from "./app/AppShell";
import { useHistory } from "./features/history/history";
import { HomeScreen } from "./features/home/HomeScreen";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { IncomingRequestModal } from "./features/receive/IncomingRequestModal";
import { useIncomingRequests } from "./features/receive/incomingRequests";
import { usePinRotation } from "./features/receive/pinRotation";
import { ReceivePanel } from "./features/receive/ReceivePanel";
import {
  pickFiles,
  pickFolderToSend,
  subscribeFileDrop,
  useOutbox,
  usePeers,
  useSendJobs,
} from "./features/send/send";
import { SendScreen } from "./features/send/SendScreen";
import { useServerInfo } from "./features/receive/serverInfo";
import {
  useNow,
  useOnlineDevices,
  useTransfers,
  type TransferEvent,
} from "./features/receive/transfers";
import { pickFolder, useAccess, useSettings, type Settings } from "./features/settings/settings";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { useUpdater } from "./features/update/useUpdater";
import { I18nProvider, useI18n } from "./i18n/I18n";
import { formatBytes } from "./lib/format";
import { Screen, ToastProvider, useToast } from "./ui";

type ScreenKey = "home" | "receive" | "send" | "history" | "settings";
type NavKey = "home" | "history" | "settings";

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
  const [screen, setScreen] = useState<ScreenKey>("home");
  const toast = useToast();
  const { t } = useI18n();
  // Receive and Send open from the home screen, so they live under its tab.
  const nav: NavItem<NavKey>[] = [
    { key: "home", label: t("navHome"), icon: "home" },
    { key: "history", label: t("navHistory"), icon: "history" },
    { key: "settings", label: t("navSettings"), icon: "settings" },
  ];
  const activeNav: NavKey = screen === "receive" || screen === "send" ? "home" : screen;
  const { info, refresh } = useServerInfo();
  const { entries, clear } = useHistory();
  const { settings, save } = useSettings();
  const { access, pinIssuedAt, renewPin, revoke, setTrusted, rename, setReceiving } = useAccess();
  const receiving = access?.receiving ?? false;
  const pin = access?.requirePin ? access.pin : null;
  // The PIN rotates while it can be on screen: receiving, or the Send screen (its QR for phones).
  const pinShown = pin !== null && (receiving || screen === "send");
  usePinRotation(pinIssuedAt, pinShown, renewPin);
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

  const dropToOutbox = async (paths: string[]) => {
    try {
      await outbox.add(paths);
    } catch (err) {
      console.warn("outbox_add failed", err);
      toast({ title: t("sendPhonesDropFailed"), tone: "warning" });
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
  const { transfers, clearFinished, cancel, disconnect } = useTransfers(onTransfer);
  const online = useOnlineDevices();
  // Ticks only while something is arriving, to tell a stalled upload.
  const now = useNow(screen === "receive" && transfers.some((t) => t.status === "active"));

  const startReceiving = async () => {
    try {
      await setReceiving(true);
      setScreen("receive");
    } catch (err) {
      console.warn("set_receiving failed", err);
    }
  };

  const stopReceiving = async () => {
    try {
      await setReceiving(false);
      setScreen("home");
    } catch (err) {
      console.warn("set_receiving failed", err);
    }
  };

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
    <AppShell items={nav} active={activeNav} onNavigate={setScreen}>
      <Screen screenKey={screen}>
        {screen === "home" && (
          <HomeScreen
            receiving={receiving}
            onReceive={() => void startReceiving()}
            onSend={() => setScreen("send")}
          />
        )}
        {screen === "receive" && (
          <ReceivePanel
            info={info}
            transfers={transfers}
            requests={requests}
            online={online}
            now={now}
            onCancel={cancel}
            onDisconnect={disconnect}
            onDecline={(id) => answer(id, false)}
            onCopy={(url) => navigator.clipboard.writeText(url)}
            onOpenFolder={() => {
              if (info) showFile(info.dest);
            }}
            onShowFile={showFile}
            onClearFinished={clearFinished}
            pin={pin}
            pinIssuedAt={receiving ? pinIssuedAt : null}
            onRenewPin={renewPin}
            onStop={() => void stopReceiving()}
            onBack={() => setScreen("home")}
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
            onPause={sendJobs.pause}
            onResume={sendJobs.resume}
            onMeasure={sendJobs.measure}
            onClearFinished={sendJobs.clearFinished}
            onOutboxAdd={() => void addToOutbox()}
            onOutboxRemove={(id) => void outbox.remove(id)}
            onOutboxDrop={(paths) => void dropToOutbox(paths)}
            devices={access?.devices ?? []}
            requirePin={access?.requirePin ?? true}
            onOpenSettings={() => setScreen("settings")}
            subscribeFileDrop={subscribeFileDrop}
            connectUrl={info?.addresses[0]?.url ?? null}
            pin={pin}
            pinIssuedAt={pinShown ? pinIssuedAt : null}
            onRenewPin={renewPin}
            qrSvg={qrSvg}
            onBack={() => setScreen("home")}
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
            onSetTrusted={setTrusted}
            onRename={rename}
            updates={{
              currentVersion: updater.version,
              state: updater.state,
              onCheck: () => void updater.check(),
              onInstall: () => void updater.install(),
            }}
          />
        )}
      </Screen>
      <IncomingRequestModal request={requests[0] ?? null} onAnswer={answer} />
    </AppShell>
  );
}
