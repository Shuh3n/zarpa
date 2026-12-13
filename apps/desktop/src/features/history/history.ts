import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";

/** Mirrors the desktop `history::Entry`. */
export interface HistoryEntry {
  name: string;
  path: string;
  size: number;
  /** Unix milliseconds. */
  receivedAt: number;
}

/** The history, reloaded whenever the app reports a change. */
export function useHistory(): { entries: HistoryEntry[]; clear: () => Promise<void> } {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);

  const load = useCallback(() => {
    invoke<HistoryEntry[]>("history_list")
      .then(setEntries)
      .catch((err: unknown) => console.warn("history_list failed", err));
  }, []);

  useEffect(() => {
    load();
    const unlisten = listen("history-changed", load);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [load]);

  const clear = useCallback(() => invoke<void>("clear_history"), []);
  return { entries, clear };
}
