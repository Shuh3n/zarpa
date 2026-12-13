import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Screen } from "./Screen";

describe("Screen", () => {
  it("replaces the old screen with the new one", async () => {
    const { rerender } = render(<Screen screenKey="a">first</Screen>);
    expect(screen.getByText("first")).toBeInTheDocument();
    rerender(<Screen screenKey="b">second</Screen>);
    await waitFor(() => expect(screen.getByText("second")).toBeInTheDocument());
    expect(screen.queryByText("first")).not.toBeInTheDocument();
  });
});
