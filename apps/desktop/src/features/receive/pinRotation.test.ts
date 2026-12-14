import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PIN_PERIOD_MS, usePinRotation } from "./pinRotation";

describe("usePinRotation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it("renews the PIN 30 seconds after it was issued, and again after each new one", () => {
    const renew = vi.fn();
    const { rerender } = renderHook(({ at }) => usePinRotation(at, true, renew), {
      initialProps: { at: Date.now() },
    });
    expect(PIN_PERIOD_MS).toBe(30_000);
    act(() => vi.advanceTimersByTime(29_999));
    expect(renew).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(renew).toHaveBeenCalledTimes(1);

    // The new PIN restarts the 30 seconds.
    rerender({ at: Date.now() });
    act(() => vi.advanceTimersByTime(29_000));
    expect(renew).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1_000));
    expect(renew).toHaveBeenCalledTimes(2);
  });

  it("counts from when the PIN was issued, not from when it is shown", () => {
    const renew = vi.fn();
    renderHook(() => usePinRotation(Date.now() - 20_000, true, renew));
    act(() => vi.advanceTimersByTime(10_000));
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it("does nothing while inactive or without a PIN", () => {
    const renew = vi.fn();
    const { rerender } = renderHook(({ at, active }) => usePinRotation(at, active, renew), {
      initialProps: { at: Date.now() as number | null, active: false },
    });
    act(() => vi.advanceTimersByTime(90_000));
    rerender({ at: null, active: true });
    act(() => vi.advanceTimersByTime(90_000));
    expect(renew).not.toHaveBeenCalled();
  });
});
