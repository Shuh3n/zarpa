import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HomeScreen } from "./HomeScreen";

function setup(receiving = false) {
  const props = { receiving, onReceive: vi.fn(), onSend: vi.fn() };
  render(<HomeScreen {...props} />);
  return props;
}

describe("HomeScreen", () => {
  it("offers Receive and Send as two big buttons", () => {
    setup();
    expect(screen.getByRole("button", { name: /^Receive/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Send/ })).toBeInTheDocument();
  });

  it("says receiving is off until it is turned on", () => {
    setup(false);
    expect(screen.getByRole("button", { name: /^Receive/ })).toHaveTextContent("Off");
  });

  it("shows when this PC is receiving", () => {
    setup(true);
    expect(screen.getByRole("button", { name: /^Receive/ })).toHaveTextContent("Receiving");
  });

  it("turns receiving on from the Receive card", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: /^Receive/ }));
    expect(props.onReceive).toHaveBeenCalledTimes(1);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("opens sending from the Send card", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });
});
