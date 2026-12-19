import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { IncomingRequestModal } from "./IncomingRequestModal";

const request = { id: "1", from: "iPhone", file: "DCIM/photo.jpg", size: 2_621_440 };

describe("IncomingRequestModal", () => {
  it("asks about the device and the first file", () => {
    render(<IncomingRequestModal request={request} onAnswer={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "iPhone wants to send files" })).toBeInTheDocument();
    expect(screen.getByText("Starting with DCIM/photo.jpg (2.5 MB).")).toBeInTheDocument();
  });

  it("asks about a device that wants to connect before picking files", () => {
    render(<IncomingRequestModal request={{ ...request, file: "", size: 0 }} onAnswer={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "iPhone wants to connect" })).toBeInTheDocument();
    expect(
      screen.getByText("Once you accept, it can pick files and send them to this PC."),
    ).toBeInTheDocument();
  });

  it("accepts", async () => {
    const onAnswer = vi.fn();
    render(<IncomingRequestModal request={request} onAnswer={onAnswer} />);
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onAnswer).toHaveBeenCalledWith("1", true, false);
  });

  it("accepts and always allows a paired device when ticked", async () => {
    const onAnswer = vi.fn();
    render(<IncomingRequestModal request={{ ...request, deviceId: "d1" }} onAnswer={onAnswer} />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Always allow iPhone without asking" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onAnswer).toHaveBeenCalledWith("1", true, true);
  });

  it("does not always allow a declined device, nor offer it without a PIN", async () => {
    const onAnswer = vi.fn();
    const { rerender } = render(
      <IncomingRequestModal request={{ ...request, deviceId: "d1" }} onAnswer={onAnswer} />,
    );
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(onAnswer).toHaveBeenCalledWith("1", false, false);
    rerender(<IncomingRequestModal request={request} onAnswer={onAnswer} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("declines, also when closed", async () => {
    const onAnswer = vi.fn();
    render(<IncomingRequestModal request={request} onAnswer={onAnswer} />);
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(onAnswer).toHaveBeenCalledWith("1", false, false);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onAnswer).toHaveBeenLastCalledWith("1", false, false);
  });

  it("shows nothing without a request", () => {
    render(<IncomingRequestModal request={null} onAnswer={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
