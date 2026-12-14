import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Checkbox } from "./Checkbox";

describe("Checkbox", () => {
  it("is a labelled checkbox that reports changes", async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Require PIN" checked={false} onChange={onChange} />);
    const box = screen.getByRole("checkbox", { name: "Require PIN" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("shows the checked state", () => {
    render(<Checkbox label="Require PIN" checked onChange={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: "Require PIN" })).toBeChecked();
  });
});
