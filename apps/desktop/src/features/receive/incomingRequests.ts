import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";

/** Mirrors `zarpa_server::IncomingRequest`. */
export interface IncomingRequest {
  id: string;
  from: string;
  file: string;
  size: number;
  /** The paired device asking, so it can be always allowed; missing without a PIN. */
  deviceId?: string;
}

/** Questions waiting for the user, oldest first. Kept in step with the server. */
export function useIncomingRequests() {
  const [requests, setRequests] = useState<IncomingRequest[]>([]);

  useEffect(() => {
    const reload = () => {
      invoke<IncomingRequest[]>("pending_requests")
        .then(setRequests)
        .catch((err: unknown) => console.warn("pending_requests failed", err));
    };
    reload();
    // Any event (asked, answered, timed out or missed) reloads the list from the server.
    const unlisten = listen("incoming-request", reload);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  /** `always` (with `accept`) lets the device send from now on without asking. */
  const answer = useCallback((id: string, accept: boolean, always = false) => {
    setRequests((list) => list.filter((r) => r.id !== id));
    void invoke("answer_request", { id, accept, always }).catch((err: unknown) =>
      console.warn("answer_request failed", err),
    );
  }, []);

  return { requests, answer };
}
