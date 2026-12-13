import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HistoryScreen } from "./HistoryScreen";
import type { HistoryEntry } from "./history";

const entries: HistoryEntry[] = [
  {
    name: "clips/a.mov",
    path: "C:\\Zarpa\\clips\\a.mov",
    size: 2048,
    receivedAt: 1_700_000_000_000,
  },
  { name: "b.jpg", path: "C:\\Zarpa\\b.jpg", size: 512, receivedAt: 1_699_000_000_000 },
];

describe("HistoryScreen", () => {
  it("lists received files with their size", () => {
    render(<HistoryScreen entries={entries} onShow={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByText("clips/a.mov")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    expect(screen.getByText("b.jpg")).toBeInTheDocument();
  });

  it("shows a file in its folder", async () => {
    const onShow = vi.fn();
    render(<HistoryScreen entries={entries} onShow={onShow} onClear={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Show b.jpg in folder" }));
    expect(onShow).toHaveBeenCalledWith("C:\\Zarpa\\b.jpg");
  });

  it("clears only after confirming", async () => {
    const onClear = vi.fn().mockResolvedValue(undefined);
    render(<HistoryScreen entries={entries} onShow={vi.fn()} onClear={onClear} />);
    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    const dialog = screen.getByRole("dialog", { name: "Clear history?" });
    expect(dialog).toHaveTextContent("The files stay on disk");
    expect(onClear).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("has an empty state", () => {
    render(<HistoryScreen entries={[]} onShow={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByText("No files received yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear history" })).toBeDisabled();
  });
});
