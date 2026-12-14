import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Select } from "./Select";

const options = [
  { value: "system", label: "System" },
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
];

function Harness({ onChange = vi.fn() }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState("system");
  return (
    <Select
      label="Language"
      value={value}
      options={options}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe("Select", () => {
  it("shows the chosen option and opens a listbox on click", async () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox", { name: "Language" });
    expect(trigger).toHaveTextContent("System");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("listbox", { name: "Language" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "System" })).toHaveAttribute("aria-selected", "true");
  });

  it("picks an option with the mouse and closes", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    await userEvent.click(screen.getByRole("option", { name: "Español" }));
    expect(onChange).toHaveBeenCalledWith("es");
    expect(screen.getByRole("combobox", { name: "Language" })).toHaveTextContent("Español");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("works from the keyboard", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    screen.getByRole("combobox", { name: "Language" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith("es");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("draws its list outside any clipping parent", async () => {
    render(
      <div style={{ overflow: "hidden" }} data-testid="clip">
        <Harness />
      </div>,
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    expect(screen.getByTestId("clip")).not.toContainElement(screen.getByRole("listbox"));
  });

  it("closes without changing on Escape", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    await userEvent.keyboard("{ArrowDown}{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
