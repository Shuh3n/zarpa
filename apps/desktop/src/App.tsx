import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useCallback, useState } from "react";
import { AppShell, type NavItem } from "./app/AppShell";
import { Gallery } from "./features/gallery/Gallery";
import { useHistory } from "./features/history/history";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { ReceivePanel } from "./features/receive/ReceivePanel";
import { useServerInfo } from "./features/receive/serverInfo";
import { useTransfers, type TransferEvent } from "./features/receive/transfers";
import { pickFolder, useSettings, type Settings } from "./features/settings/settings";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { formatBytes } from "./lib/format";
import { Screen, ToastProvider, useToast } from "./ui";

type ScreenKey = "receive" | "history" | "settings" | "gallery";

const NAV: NavItem<ScreenKey>[] = [
  { key: "receive", label: "Receive" },
  { key: "history", label: "History" },
  { key: "settings", label: "Settings" },
  ...(import.meta.env.DEV ? [{ key: "gallery" as const, label: "Design" }] : []),
];

const qrSvg = (text: string) => invoke<string>("qr_svg", { text });
const showFile = (path: string) => void revealItemInDir(path);

export default function App() {
  return (
    <ToastProvider>
      <Screens />
    </ToastProvider>
  );
}

/** Container: wires Tauri data and actions into the screens. */
function Screens() {
  const [screen, setScreen] = useState<ScreenKey>("receive");
  const toast = useToast();
  const { info, refresh } = useServerInfo();
  const { entries, clear } = useHistory();
  const { settings, save } = useSettings();

  const onTransfer = useCallback(
    (event: TransferEvent) => {
      if (event.type === "completed") {
        toast({
          title: `Received ${event.name}`,
          description: formatBytes(event.size),
          tone: "success",
        });
      }
    },
    [toast],
  );
  const { transfers, clearFinished } = useTransfers(onTransfer);

  const saveSettings = async (next: Settings) => {
    await save(next);
    refresh();
    toast({ title: "Settings saved", description: "The receiver restarted.", tone: "success" });
  };

  return (
    <AppShell items={NAV} active={screen} onNavigate={setScreen}>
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
            qrSvg={qrSvg}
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
          />
        )}
        {screen === "gallery" && <Gallery />}
      </Screen>
    </AppShell>
  );
}
