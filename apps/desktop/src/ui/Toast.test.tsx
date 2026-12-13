import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "./Toast";

function Trigger({ duration }: { duration?: number }) {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast({ title: "Saved clip.mov", tone: "success", duration })}>
        ok
      </button>
      <button onClick={() => toast({ title: "Disk full", tone: "error", duration })}>fail</button>
    </>
  );
}

const setup = (duration?: number) =>
  render(
    <ToastProvider>
      <Trigger duration={duration} />
    </ToastProvider>,
  );

describe("Toast", () => {
  // Only timeouts are faked: Motion finishes exit animations on real animation frames.
  beforeEach(() =>
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] }),
  );
  afterEach(() => vi.useRealTimers());

  it("announces a toast and dismisses it after its duration", async () => {
    setup(3000);
    await userEvent.click(screen.getByRole("button", { name: "ok" }));
    expect(screen.getByRole("status")).toHaveTextContent("Saved clip.mov");
    act(() => vi.advanceTimersByTime(2900));
    expect(screen.queryByText("Saved clip.mov")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    await waitFor(() => expect(screen.queryByText("Saved clip.mov")).not.toBeInTheDocument());
  });

  it("announces errors assertively", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "fail" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Disk full");
  });

  it("can be dismissed by hand", async () => {
    setup(60_000);
    await userEvent.click(screen.getByRole("button", { name: "ok" }));
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Saved clip.mov")).not.toBeInTheDocument();
  });

  it("stacks several toasts", async () => {
    setup(60_000);
    await userEvent.click(screen.getByRole("button", { name: "ok" }));
    await userEvent.click(screen.getByRole("button", { name: "fail" }));
    expect(screen.getByText("Saved clip.mov")).toBeInTheDocument();
    expect(screen.getByText("Disk full")).toBeInTheDocument();
  });

  it("fails loudly when used outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Trigger />)).toThrow(/ToastProvider/);
  });
});
