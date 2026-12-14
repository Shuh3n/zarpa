import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const check = vi.fn();
const relaunch = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({ check: (...a: unknown[]) => check(...a) }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: () => relaunch() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("1.0.0") }));

import { useUpdater } from "./useUpdater";

beforeEach(() => {
  check.mockReset();
  relaunch.mockReset();
});

describe("useUpdater", () => {
  it("reads the app version", async () => {
    const { result } = renderHook(() => useUpdater());
    await waitFor(() => expect(result.current.version).toBe("1.0.0"));
    expect(result.current.state).toEqual({ kind: "idle" });
  });

  it("reports up to date when there is no update", async () => {
    check.mockResolvedValue(null);
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check());
    expect(result.current.state).toEqual({ kind: "upToDate" });
  });

  it("downloads, installs and relaunches an available update", async () => {
    const downloadAndInstall = vi.fn(async (onEvent: (e: unknown) => void) => {
      onEvent({ event: "Started", data: { contentLength: 200 } });
      onEvent({ event: "Progress", data: { chunkLength: 50 } });
      onEvent({ event: "Finished" });
    });
    check.mockResolvedValue({ version: "1.1.0", body: "Notes", downloadAndInstall });
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check());
    expect(result.current.state).toEqual({ kind: "available", version: "1.1.0", notes: "Notes" });
    await act(() => result.current.install());
    expect(downloadAndInstall).toHaveBeenCalled();
    expect(relaunch).toHaveBeenCalled();
  });

  it("shows an error when the check fails", async () => {
    check.mockRejectedValue(new Error("no config"));
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check());
    expect(result.current.state).toEqual({ kind: "error", message: "no config" });
  });

  it("stays quiet when a silent check fails", async () => {
    check.mockRejectedValue("offline");
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check({ silent: true }));
    expect(result.current.state).toEqual({ kind: "idle" });
  });

  it("shows an error when the install fails and does not relaunch", async () => {
    const downloadAndInstall = vi.fn().mockRejectedValue(new Error("bad signature"));
    check.mockResolvedValue({ version: "1.1.0", body: undefined, downloadAndInstall });
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check());
    await act(() => result.current.install());
    expect(result.current.state).toEqual({ kind: "error", message: "bad signature" });
    expect(relaunch).not.toHaveBeenCalled();
  });
});
