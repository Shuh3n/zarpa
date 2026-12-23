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
    expect(result.current.state).toEqual({ kind: "error", step: "check", message: "no config" });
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
    expect(result.current.state).toEqual({
      kind: "error",
      step: "install",
      message: "bad signature",
    });
    expect(relaunch).not.toHaveBeenCalled();
  });

  it("offers a found update until a check says up to date", async () => {
    check.mockResolvedValue({ version: "1.1.0", body: "Notes" });
    const { result } = renderHook(() => useUpdater());
    expect(result.current.offered).toBeNull();
    await act(() => result.current.check());
    const offered = { version: "1.1.0", notes: "Notes" };
    expect(result.current.offered).toEqual(offered);

    check.mockRejectedValue(new Error("offline"));
    await act(() => result.current.check());
    expect(result.current.offered).toEqual(offered);

    let answer: (update: null) => void = () => {};
    check.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    act(() => void result.current.check());
    expect(result.current.state).toEqual({ kind: "checking" });
    expect(result.current.offered).toEqual(offered);

    await act(async () => answer(null));
    expect(result.current.offered).toBeNull();
  });

  it("keeps the offer after a failed install and can retry", async () => {
    const downloadAndInstall = vi.fn().mockRejectedValueOnce(new Error("disk full"));
    check.mockResolvedValue({ version: "1.1.0", downloadAndInstall });
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check());
    await act(() => result.current.install());
    expect(result.current.offered).toEqual({ version: "1.1.0" });
    await act(() => result.current.install());
    expect(downloadAndInstall).toHaveBeenCalledTimes(2);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });

  it("installs only once at a time and ignores checks meanwhile", async () => {
    const downloadAndInstall = vi.fn(() => new Promise<void>(() => {}));
    check.mockResolvedValue({ version: "1.1.0", downloadAndInstall });
    const { result } = renderHook(() => useUpdater());
    await act(() => result.current.check());
    act(() => void result.current.install());
    act(() => void result.current.install());
    await act(() => result.current.check());
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ kind: "downloading", percent: 0 });
    expect(result.current.offered).toEqual({ version: "1.1.0" });
  });
});
