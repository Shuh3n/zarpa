import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { ReceivePanel } from "./features/receive/ReceivePanel";
import { useServerInfo } from "./features/receive/serverInfo";

/** Container: wires Tauri data and actions into the Receive panel. */
export default function App() {
  const info = useServerInfo();

  return (
    <ReceivePanel
      info={info}
      onCopy={(url) => navigator.clipboard.writeText(url)}
      onOpenFolder={() => {
        if (info) void revealItemInDir(info.dest);
      }}
    />
  );
}
