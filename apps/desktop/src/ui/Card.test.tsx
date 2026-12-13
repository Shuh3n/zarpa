import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Card } from "./Card";

describe("Card", () => {
  it("shows its body when not expandable", () => {
    render(<Card title="Wi-Fi">body text</Card>);
    expect(screen.getByText("body text")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("starts collapsed and expands and collapses from its header", async () => {
    render(
      <Card title="Details" expandable>
        hidden body
      </Card>,
    );
    const header = screen.getByRole("button", { name: /details/i });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("hidden body")).not.toBeInTheDocument();

    await userEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("hidden body")).toBeInTheDocument();
    expect(document.getElementById(header.getAttribute("aria-controls")!)).toContainElement(
      screen.getByText("hidden body"),
    );

    await userEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("hidden body")).not.toBeInTheDocument();
  });

  it("can start expanded", () => {
    render(
      <Card title="Open" expandable defaultExpanded>
        visible
      </Card>,
    );
    expect(screen.getByText("visible")).toBeInTheDocument();
  });
});
