import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { NumberField, type NumberFieldProps } from "./NumberField";

function Harness(props: Partial<NumberFieldProps>) {
  const [value, setValue] = useState(props.value ?? "8000");
  return (
    <NumberField
      label="Port"
      min={1024}
      max={65535}
      decrementLabel="Decrease port"
      incrementLabel="Increase port"
      {...props}
      value={value}
      onChange={setValue}
    />
  );
}

describe("NumberField", () => {
  it("is a text field without native spinners, labelled and numeric", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Port");
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveValue("8000");
  });

  it("keeps only digits while typing", async () => {
    render(<Harness value="" />);
    await userEvent.type(screen.getByLabelText("Port"), "9a0-0.0");
    expect(screen.getByLabelText("Port")).toHaveValue("9000");
  });

  it("steps with the buttons and stays in range", async () => {
    render(<Harness value="65534" />);
    await userEvent.click(screen.getByRole("button", { name: "Increase port" }));
    expect(screen.getByLabelText("Port")).toHaveValue("65535");
    expect(screen.getByRole("button", { name: "Increase port" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Decrease port" }));
    expect(screen.getByLabelText("Port")).toHaveValue("65534");
  });

  it("steps with the arrow keys", async () => {
    render(<Harness value="8000" />);
    const input = screen.getByLabelText("Port");
    await userEvent.click(input);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}");
    expect(input).toHaveValue("8001");
  });

  it("starts a step from the minimum when the field is empty", async () => {
    render(<Harness value="" />);
    await userEvent.click(screen.getByRole("button", { name: "Increase port" }));
    expect(screen.getByLabelText("Port")).toHaveValue("1024");
  });

  it("links the error to the field", () => {
    render(<Harness value="80" error="Use a port from 1024 to 65535." />);
    const input = screen.getByLabelText("Port");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Use a port from 1024 to 65535.");
  });
});
