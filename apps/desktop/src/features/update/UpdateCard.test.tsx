import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/I18n";
import { UpdateCard, type UpdateCardProps } from "./UpdateCard";

function setup(overrides: Partial<UpdateCardProps> = {}) {
  const props: UpdateCardProps = {
    currentVersion: "1.0.0",
    state: { kind: "idle" },
    onCheck: vi.fn(),
    onInstall: vi.fn(),
    ...overrides,
  };
  render(<UpdateCard {...props} />);
  return props;
}

describe("UpdateCard", () => {
  it("shows the current version and checks on demand", async () => {
    const props = setup();
    expect(screen.getByText("Version 1.0.0")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(props.onCheck).toHaveBeenCalled();
  });

  it("disables the check while checking", () => {
    setup({ state: { kind: "checking" } });
    expect(screen.getByRole("button", { name: "Checking..." })).toBeDisabled();
  });

  it("says when Zarpa is up to date", () => {
    setup({ state: { kind: "upToDate" } });
    expect(screen.getByText("Zarpa is up to date.")).toBeInTheDocument();
  });

  it("offers to install an available version", async () => {
    const props = setup({ state: { kind: "available", version: "1.1.0", notes: "Fixes" } });
    expect(screen.getByText("Zarpa 1.1.0 is available.")).toBeInTheDocument();
    expect(screen.getByText("Fixes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    expect(props.onInstall).toHaveBeenCalled();
  });

  it("shows download progress", () => {
    setup({ state: { kind: "downloading", percent: 40 } });
    expect(screen.getByRole("progressbar", { name: "Downloading update" })).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    expect(screen.queryByRole("button", { name: "Install and restart" })).not.toBeInTheDocument();
  });

  it("shows why the check failed", () => {
    setup({ state: { kind: "error", step: "check", message: "offline" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not check for updates: offline");
  });

  it("says when it was the install that failed", () => {
    setup({ state: { kind: "error", step: "install", message: "disk full" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not install the update: disk full",
    );
  });

  it("renders in Spanish", () => {
    localStorage.setItem("zarpa.language", "es");
    render(
      <I18nProvider>
        <UpdateCard
          currentVersion="1.0.0"
          state={{ kind: "upToDate" }}
          onCheck={vi.fn()}
          onInstall={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("Zarpa está actualizado.")).toBeInTheDocument();
    localStorage.clear();
  });
});
