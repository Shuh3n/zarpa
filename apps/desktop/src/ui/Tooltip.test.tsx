import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { placeTooltip, Tooltip } from "./Tooltip";

const shown = () => screen.queryByText("Show the QR");

function IconOnly() {
  return (
    <Tooltip text="Show the QR">
      <button aria-label="Show the QR">x</button>
    </Tooltip>
  );
}

describe("Tooltip", () => {
  afterEach(() => vi.useRealTimers());

  it("shows on hover after a short delay and hides on leave", async () => {
    render(<IconOnly />);
    const button = screen.getByRole("button");
    await userEvent.hover(button);
    expect(shown()).not.toBeInTheDocument();
    expect(await screen.findByText("Show the QR")).toBeInTheDocument();
    await userEvent.unhover(button);
    await waitFor(() => expect(shown()).not.toBeInTheDocument());
  });

  it("shows at once on keyboard focus and hides on Escape and blur", async () => {
    render(
      <>
        <IconOnly />
        <button>Next</button>
      </>,
    );
    await userEvent.tab();
    expect(shown()).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(shown()).not.toBeInTheDocument());

    await userEvent.tab();
    await userEvent.tab({ shift: true });
    expect(shown()).toBeInTheDocument();
    await userEvent.tab();
    await waitFor(() => expect(shown()).not.toBeInTheDocument());
  });

  it("hides on click and on scroll", async () => {
    render(<IconOnly />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(shown()).not.toBeInTheDocument());

    await userEvent.tab();
    await userEvent.tab({ shift: true });
    expect(shown()).toBeInTheDocument();
    window.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(shown()).not.toBeInTheDocument());
  });

  it("is rendered outside the parent and adds no wrapper", async () => {
    const { container } = render(<IconOnly />);
    await userEvent.tab();
    expect(container.firstChild).toBe(screen.getByRole("button"));
    expect(container.childNodes).toHaveLength(1);
    expect(container).not.toContainElement(shown());
  });

  it("does not repeat a name that is already announced", async () => {
    render(<IconOnly />);
    await userEvent.tab();
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("describes the element when the text adds something", async () => {
    render(
      <Tooltip text="Opens the folder">
        <button>Show</button>
      </Tooltip>,
    );
    const button = screen.getByRole("button");
    await userEvent.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Opens the folder");
    expect(button).toHaveAccessibleDescription("Opens the folder");
  });

  it("works on a disabled button", async () => {
    render(
      <Tooltip text="Show the QR">
        <button aria-label="Show the QR" disabled>
          x
        </button>
      </Tooltip>,
    );
    await userEvent.hover(screen.getByRole("button"));
    expect(await screen.findByText("Show the QR")).toBeInTheDocument();
  });

  it("keeps the element's own ref and handlers", async () => {
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();
    render(
      <Tooltip text="Hint">
        <button ref={ref} onClick={onClick}>
          Go
        </button>
      </Tooltip>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(ref.current).toBe(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("sits above, flips below without room and stays inside the window", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(400);
    const rect = (left: number, top: number) =>
      ({ left, top, width: 32, height: 32, bottom: top + 32 }) as DOMRect;
    expect(placeTooltip(rect(100, 200), 80, 24)).toEqual({
      left: 76,
      top: 168,
      arrow: 40,
      side: "top",
    });
    expect(placeTooltip(rect(100, 10), 80, 24)).toMatchObject({ top: 50, side: "bottom" });
    expect(placeTooltip(rect(0, 200), 80, 24)).toMatchObject({ left: 8, arrow: 10 });
    expect(placeTooltip(rect(368, 200), 80, 24)).toMatchObject({ left: 312, arrow: 70 });
    vi.restoreAllMocks();
  });
});
