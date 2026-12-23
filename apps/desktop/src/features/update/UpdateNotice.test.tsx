import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/I18n";
import { UpdateNotice, type UpdateNoticeProps } from "./UpdateNotice";

const offered = { version: "1.1.0" };
const title = "Zarpa 1.1.0 is available";

function setup(overrides: Partial<UpdateNoticeProps> = {}) {
  const props: UpdateNoticeProps = {
    offered,
    state: { kind: "available", ...offered },
    onInstall: vi.fn(),
    ...overrides,
  };
  const view = render(<UpdateNotice {...props} />);
  return { props, ...view };
}

const card = () => screen.queryByRole("region", { name: "App update" });
const bubble = () => screen.getByRole("button", { name: "Update to Zarpa 1.1.0" });

describe("UpdateNotice", () => {
  afterEach(() => localStorage.clear());

  it("shows nothing without an offered update", () => {
    setup({ offered: null, state: { kind: "upToDate" } });
    expect(card()).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens a card that installs directly, without taking focus", async () => {
    const { props } = setup();
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(card()).toHaveTextContent("Zarpa will close and reopen to update.");
    expect(document.body).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Update now" }));
    expect(props.onInstall).toHaveBeenCalledTimes(1);
  });

  it("announces an update that is found later", () => {
    const { container, rerender, props } = setup({ offered: null, state: { kind: "checking" } });
    const live = container.querySelector("[aria-live='polite']");
    expect(live).toBeEmptyDOMElement();
    rerender(<UpdateNotice {...props} offered={offered} />);
    expect(live).toHaveTextContent(title);
  });

  it("collapses into a bubble with Later and reopens from it", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(card()).not.toBeInTheDocument());
    expect(bubble()).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(bubble());
    expect(card()).toBeInTheDocument();
  });

  it("collapses with Escape and moves focus to the bubble", async () => {
    setup();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(card()).not.toBeInTheDocument());
    expect(bubble()).toHaveFocus();
  });

  it("moves focus to the bubble when Later is pressed with the keyboard", async () => {
    setup();
    screen.getByRole("button", { name: "Later" }).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(card()).not.toBeInTheDocument());
    expect(bubble()).toHaveFocus();
  });

  it("shows progress and offers no second install while downloading", async () => {
    setup({ state: { kind: "downloading", percent: 40 } });
    expect(screen.getByRole("progressbar", { name: "Downloading update" })).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    expect(screen.queryByRole("button", { name: "Update now" })).not.toBeInTheDocument();
    expect(bubble()).toHaveTextContent("40%");
  });

  it("explains a failed install and retries", async () => {
    const { props } = setup({ state: { kind: "error", step: "install", message: "disk full" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not install the update: disk full");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onInstall).toHaveBeenCalled();
  });

  it("keeps the normal offer after a failed check", () => {
    setup({ state: { kind: "error", step: "check", message: "offline" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update now" })).toBeInTheDocument();
  });

  it("renders in Spanish", () => {
    localStorage.setItem("zarpa.language", "es");
    render(
      <I18nProvider>
        <UpdateNotice offered={offered} state={{ kind: "idle" }} onInstall={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByRole("button", { name: "Actualizar ahora" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Más tarde" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actualizar a Zarpa 1.1.0" })).toBeInTheDocument();
  });
});
