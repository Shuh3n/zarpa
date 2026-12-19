import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import type { Translate } from "../../i18n/I18n";

/** Default port of a Zarpa PC. */
export const DEFAULT_PORT = 8000;

/** Mirrors the desktop `peers::PeerInfo`. */
export interface Peer {
  id: string;
  name: string;
  addresses: string[];
  port: number;
}

/** Mirrors the desktop `peers::Target`. */
export interface Target {
  peerId?: string;
  address: string;
  port: number;
}

/** Mirrors `zarpa_server::OutboxItem`. */
export interface OutboxItem {
  id: string;
  name: string;
  size: number;
  /** Set on a file a phone relayed through this PC: who sent it. */
  from?: string;
  /** Set on a file a phone relayed through this PC: the device it is waiting for. */
  forName?: string;
}

/** Mirrors the desktop `send::SendFailure`. */
export type SendFailure =
  | { kind: "unpaired" }
  | { kind: "notAccepted" }
  | { kind: "diskFull" }
  | { kind: "rejected"; detail: string }
  | { kind: "badPin" }
  | { kind: "tooManyAttempts"; retryAfter: number }
  | { kind: "network"; detail: string };

export type FileState = "sending" | "done" | "skipped" | "failed";
export type JobState = "running" | "paused" | "finished" | "cancelled" | "failed";

/** Mirrors the desktop `send::Measured`: a picked file or folder, before it is sent. */
export interface Measured {
  path: string;
  name: string;
  size: number;
  files: number;
}

/** Mirrors the desktop `send::SendEvent`: per-file progress, or the end of a job (no `file`). */
export interface SendEvent {
  jobId: string;
  file?: string;
  index?: number;
  total?: number;
  sent?: number;
  size?: number;
  state: FileState | "finished" | "cancelled" | "paused";
  error?: SendFailure;
}

export interface SendJob {
  id: string;
  state: JobState;
  /** The file being sent, or the last one that was. */
  file: string;
  /** Position of `file`, 1-based. */
  position: number;
  total: number;
  sent: number;
  size: number;
  fileState: FileState;
  /** Files that failed, with why. */
  failures: { file: string; error?: SendFailure }[];
  error?: SendFailure;
}

const isFailure = (value: unknown): value is SendFailure =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { kind?: unknown }).kind === "string";

/** A job that is not over: running or paused. */
export const isActive = (state: JobState) => state === "running" || state === "paused";

/** Pure: the jobs after `event`. A job is created by its first event, wherever it arrives. */
export function applySendEvent(jobs: SendJob[], event: SendEvent): SendJob[] {
  const current: SendJob = jobs.find((j) => j.id === event.jobId) ?? {
    id: event.jobId,
    state: "running",
    file: "",
    position: 0,
    total: 0,
    sent: 0,
    size: 0,
    fileState: "sending",
    failures: [],
  };
  let next: SendJob;
  if (event.file === undefined) {
    const ended =
      event.state === "finished" ||
      event.state === "cancelled" ||
      event.state === "failed" ||
      event.state === "paused";
    next = {
      ...current,
      state: !ended
        ? current.state
        : event.state === "finished"
          ? "finished"
          : event.state === "cancelled"
            ? "cancelled"
            : event.state === "paused"
              ? "paused"
              : "failed",
      error: event.error ?? current.error,
    };
  } else {
    const fileState =
      event.state === "finished" || event.state === "cancelled" || event.state === "paused"
        ? "sending"
        : event.state;
    const sameFile = current.file === event.file && current.position === (event.index ?? 0) + 1;
    next = {
      ...current,
      // A paused job that sends again was resumed.
      state: current.state === "paused" ? "running" : current.state,
      file: event.file,
      position: (event.index ?? 0) + 1,
      total: event.total ?? current.total,
      // Progress only moves forward within a file.
      sent: sameFile ? Math.max(current.sent, event.sent ?? 0) : (event.sent ?? 0),
      size: event.size ?? 0,
      fileState,
      failures:
        fileState === "failed"
          ? [...current.failures, { file: event.file, error: event.error }]
          : current.failures,
    };
  }
  return jobs.some((j) => j.id === next.id)
    ? jobs.map((j) => (j.id === next.id ? next : j))
    : [next, ...jobs];
}

/** Computers found on the local network, refreshed whenever one appears or leaves. */
export function usePeers(): Peer[] {
  const [peers, setPeers] = useState<Peer[]>([]);
  const load = useCallback(() => {
    invoke<Peer[]>("peers_list")
      .then(setPeers)
      .catch((err: unknown) => console.warn("peers_list failed", err));
  }, []);
  useEffect(() => {
    load();
    const unlisten = listen("peers-changed", load);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [load]);
  return peers;
}

/** Files offered to phones. */
export function useOutbox() {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const load = useCallback(() => {
    invoke<OutboxItem[]>("outbox_list")
      .then(setItems)
      .catch((err: unknown) => console.warn("outbox_list failed", err));
  }, []);
  useEffect(() => {
    load();
    const unlisten = listen("outbox-changed", load);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [load]);

  const add = useCallback(async (paths: string[]) => {
    await invoke<void>("outbox_add", { paths });
  }, []);
  const remove = useCallback(async (id: string) => {
    await invoke<boolean>("outbox_remove", { id });
  }, []);
  return { items, add, remove };
}

/** Sends to other PCs and follows each job's progress. */
export function useSendJobs() {
  const [jobs, setJobs] = useState<SendJob[]>([]);
  useEffect(() => {
    const unlisten = listen<SendEvent>("send-progress", (e) =>
      setJobs((list) => applySendEvent(list, e.payload)),
    );
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  /** Rejects with a {@link SendFailure}. */
  const send = useCallback(async (target: Target, paths: string[]) => {
    await invoke<string>("send_to_peer", { target, paths });
  }, []);
  /** Rejects with a {@link SendFailure}. */
  const pair = useCallback(async (target: Target, pin: string) => {
    await invoke<void>("pair_peer", { target, pin });
  }, []);
  const control = useCallback((command: string, jobId: string) => {
    void invoke(command, { jobId }).catch((err: unknown) => console.warn(`${command} failed`, err));
  }, []);
  const cancel = useCallback((jobId: string) => control("cancel_send", jobId), [control]);
  const pause = useCallback((jobId: string) => control("pause_send", jobId), [control]);
  const resume = useCallback((jobId: string) => control("resume_send", jobId), [control]);
  /** Rejects with a {@link SendFailure}. */
  const measure = useCallback(
    (paths: string[]) => invoke<Measured[]>("measure_paths", { paths }),
    [],
  );
  const clearFinished = useCallback(
    () => setJobs((list) => list.filter((j) => isActive(j.state))),
    [],
  );
  return { jobs, send, pair, cancel, pause, resume, measure, clearFinished };
}

/** Files the user picked, or null if they cancelled. */
/** The phone page in its "files from this PC" view: downloads only, no upload controls. */
export function downloadsUrl(url: string): string {
  const u = new URL(url);
  u.searchParams.set("view", "downloads");
  return u.toString();
}

/** Files dragged from the system over the window, in CSS pixels from its top-left corner. */
export type FileDropEvent =
  | { type: "over"; x: number; y: number }
  | { type: "drop"; x: number; y: number; paths: string[] }
  | { type: "leave" };

/**
 * Listens to files dragged onto the window. The webview reports real paths (DOM drag events
 * carry none), in physical pixels, so positions are scaled back to CSS pixels.
 * Returns the function that stops listening.
 */
export function subscribeFileDrop(handler: (event: FileDropEvent) => void): () => void {
  let unlisten: (() => void) | null = null;
  let stopped = false;
  let webview: ReturnType<typeof getCurrentWebview>;
  try {
    webview = getCurrentWebview();
  } catch (err) {
    // Not inside the Tauri window (a plain browser preview): the buttons still work.
    console.warn("file drop unavailable", err);
    return () => {};
  }
  void webview
    .onDragDropEvent(({ payload }) => {
      if (payload.type === "leave") return handler({ type: "leave" });
      const scale = window.devicePixelRatio || 1;
      const x = payload.position.x / scale;
      const y = payload.position.y / scale;
      if (payload.type === "drop") handler({ type: "drop", x, y, paths: payload.paths });
      else handler({ type: "over", x, y });
    })
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    });
  return () => {
    stopped = true;
    unlisten?.();
  };
}

export async function pickFiles(): Promise<string[] | null> {
  const picked = await open({ multiple: true, directory: false });
  return Array.isArray(picked) && picked.length > 0 ? picked : null;
}

/** The folder the user picked, or null if they cancelled. */
export async function pickFolderToSend(): Promise<string | null> {
  const picked = await open({ directory: true });
  return typeof picked === "string" ? picked : null;
}

/**
 * "host" or "host:port" (IPv6 as "[::1]:8000", or bare). Null when it is empty or the port is
 * not a number from 1 to 65535.
 */
export function parseAddress(text: string): { address: string; port: number } | null {
  const value = text.trim();
  if (value === "") return null;
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(value);
  let host: string;
  let port: string | undefined;
  if (bracketed) {
    host = bracketed[1];
    port = bracketed[2];
  } else if (value.split(":").length > 2) {
    host = value; // a bare IPv6 address
  } else {
    [host, port] = value.split(":");
  }
  if (host === "" || /\s/.test(host)) return null;
  const number = port === undefined ? DEFAULT_PORT : Number(port);
  if (!Number.isInteger(number) || number < 1 || number > 65535) return null;
  return { address: host, port: number };
}

/** A failure from the desktop as a failure value; anything else counts as a network problem. */
export function toFailure(err: unknown): SendFailure {
  return isFailure(err) ? err : { kind: "network", detail: String(err) };
}

/** The user's words for `failure`. */
export function failureText(t: Translate, failure: SendFailure): string {
  switch (failure.kind) {
    case "unpaired":
      return t("sendErrUnpaired");
    case "notAccepted":
      return t("sendErrNotAccepted");
    case "diskFull":
      return t("sendErrDiskFull");
    case "rejected":
      return t("sendErrRejected", { detail: failure.detail });
    case "badPin":
      return t("sendErrBadPin");
    case "tooManyAttempts":
      return t("sendErrTooMany", { seconds: failure.retryAfter });
    case "network":
      return t("sendErrNetwork", { detail: failure.detail });
  }
}
