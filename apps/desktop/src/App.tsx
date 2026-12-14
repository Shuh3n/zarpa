import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { AppShell, type NavItem } from "./app/AppShell";
import { Gallery } from "./features/gallery/Gallery";
import { ReceivePanel } from "./features/receive/ReceivePanel";
import { useServerInfo } from "./features/receive/serverInfo";
import { Screen, ToastProvider } from "./ui";

type ScreenKey = "receive" | "gallery";

const NAV: NavItem<ScreenKey>[] = [
  { key: "receive", label: "Receive" },
  ...(import.meta.env.DEV ? [{ key: "gallery" as const, label: "Design" }] : []),
];

/** Container: wires Tauri data and actions into the screens. */
export default function App() {
  const [screen, setScreen] = useState<ScreenKey>("receive");
  const info = useServerInfo();

  return (
    <ToastProvider>
      <AppShell items={NAV} active={screen} onNavigate={setScreen}>
        <Screen screenKey={screen}>
          {screen === "receive" ? (
            <ReceivePanel
              info={info}
              onCopy={(url) => navigator.clipboard.writeText(url)}
              onOpenFolder={() => {
                if (info) void revealItemInDir(info.dest);
              }}
            />
          ) : (
            <Gallery />
          )}
        </Screen>
      </AppShell>
    </ToastProvider>
  );
}
