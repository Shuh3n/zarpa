import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PinInput } from "./PinInput";

function Harness({ onComplete, error }: { onComplete?: (pin: string) => void; error?: string }) {
  const [value, setValue] = useState("");
  return (
    <PinInput label="PIN" value={value} onChange={setValue} onComplete={onComplete} error={error} />
  );
}

const cells = (container: HTMLElement) =>
  Array.from(container.querySelectorAll(".pin-input__cell")).map((c) => c.textContent);

describe("PinInput", () => {
  it("is one labelled numeric field shown as six boxes", () => {
    const { container } = render(<Harness />);
    const input = screen.getByLabelText("PIN");
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveAttribute("autocomplete", "one-time-code");
    expect(container.querySelectorAll(".pin-input__cell")).toHaveLength(6);
  });

  it("fills one box per digit, ignores other characters and stops at six", async () => {
    const { container } = render(<Harness />);
    await userEvent.type(screen.getByLabelText("PIN"), "12a 3-4567");
    expect(screen.getByLabelText("PIN")).toHaveValue("123456");
    expect(cells(container)).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("accepts a pasted PIN with spaces and reports it complete", () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "482 913" } });
    expect(screen.getByLabelText("PIN")).toHaveValue("482913");
    expect(onComplete).toHaveBeenCalledWith("482913");
  });

  it("removes the last digit with Backspace", async () => {
    const { container } = render(<Harness />);
    const input = screen.getByLabelText("PIN");
    await userEvent.type(input, "123{Backspace}");
    expect(cells(container)).toEqual(["1", "2", "", "", "", ""]);
  });

  it("announces the error with the field", () => {
    render(<Harness error="That PIN is wrong." />);
    const input = screen.getByLabelText("PIN");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("That PIN is wrong.");
  });
});
