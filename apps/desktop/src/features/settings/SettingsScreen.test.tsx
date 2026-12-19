import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsScreen, type SettingsScreenProps } from "./SettingsScreen";

const settings = {
  dest: "C:\\Users\\me\\Downloads\\Zarpa",
  port: 8000,
  requirePin: true,
  askBeforeReceiving: false,
};
const devices = [{ id: "d1", name: "iPhone de Ana", pairedAt: 1_700_000_000_000, trusted: false }];

function setup(overrides: Partial<SettingsScreenProps> = {}) {
  const props: SettingsScreenProps = {
    settings,
    onPickFolder: vi.fn().mockResolvedValue("D:\\Inbox"),
    onSave: vi.fn().mockResolvedValue(undefined),
    devices,
    onRevoke: vi.fn().mockResolvedValue(undefined),
    onSetTrusted: vi.fn().mockResolvedValue(undefined),
    onRename: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  render(<SettingsScreen {...props} />);
  return props;
}

describe("SettingsScreen", () => {
  it("shows the current settings and nothing to save yet", () => {
    setup();
    expect(screen.getByText(settings.dest)).toBeInTheDocument();
    expect(screen.getByLabelText("Port")).toHaveValue("8000");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("saves a new folder and port", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Change folder" }));
    expect(await screen.findByText("D:\\Inbox")).toBeInTheDocument();
    const port = screen.getByLabelText("Port");
    await userEvent.clear(port);
    await userEvent.type(port, "9000");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(props.onSave).toHaveBeenCalledWith({
      dest: "D:\\Inbox",
      port: 9000,
      requirePin: true,
      askBeforeReceiving: false,
    });
  });

  it("keeps the folder when the picker is cancelled", async () => {
    setup({ onPickFolder: vi.fn().mockResolvedValue(null) });
    await userEvent.click(screen.getByRole("button", { name: "Change folder" }));
    expect(screen.getByText(settings.dest)).toBeInTheDocument();
  });

  it("shows why saving failed", async () => {
    setup({ onSave: vi.fn().mockRejectedValue("Port 9000 is not available: in use") });
    const port = screen.getByLabelText("Port");
    await userEvent.clear(port);
    await userEvent.type(port, "9000");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Port 9000 is not available");
  });

  it("does not offer to save an invalid port", async () => {
    setup();
    const port = screen.getByLabelText("Port");
    await userEvent.clear(port);
    await userEvent.type(port, "80");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Use a port from 1024 to 65535.")).toBeInTheDocument();
  });
});

describe("SettingsScreen language", () => {
  it("changes the language at once", async () => {
    const { I18nProvider } = await import("../../i18n/I18n");
    localStorage.clear();
    render(
      <I18nProvider>
        <SettingsScreen
          settings={settings}
          onPickFolder={vi.fn()}
          onSave={vi.fn()}
          devices={[]}
          onRevoke={vi.fn()}
          onSetTrusted={vi.fn()}
          onRename={vi.fn()}
        />
      </I18nProvider>,
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
    await userEvent.click(screen.getByRole("option", { name: "Español" }));
    expect(screen.getByRole("heading", { name: "Ajustes" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Idioma" })).toHaveTextContent("Español");
  });
});

describe("SettingsScreen security", () => {
  it("turns the PIN requirement off on save", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("checkbox", { name: "Require PIN" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(props.onSave).toHaveBeenCalledWith({ ...settings, requirePin: false });
  });

  it("turns asking before receiving on", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("checkbox", { name: "Ask before receiving" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(props.onSave).toHaveBeenCalledWith({ ...settings, askBeforeReceiving: true });
  });

  it("lists paired devices and removes one after confirming", async () => {
    const props = setup();
    expect(screen.getByText("iPhone de Ana")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove iPhone de Ana" }));
    expect(screen.getByRole("dialog", { name: "Remove iPhone de Ana?" })).toBeInTheDocument();
    expect(props.onRevoke).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(props.onRevoke).toHaveBeenCalledWith("d1");
  });

  it("always allows a device, or asks about it again", async () => {
    const props = setup({ devices: [{ ...devices[0], trusted: true }] });
    const box = screen.getByRole("checkbox", { name: "Always allow without asking" });
    expect(box).toBeChecked();
    await userEvent.click(box);
    expect(props.onSetTrusted).toHaveBeenCalledWith("d1", false);
  });

  it("renames a device, but not to a blank name", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Rename iPhone de Ana" }));
    const dialog = screen.getByRole("dialog", { name: "Rename iPhone de Ana" });
    const field = within(dialog).getByLabelText("Name");
    expect(field).toHaveValue("iPhone de Ana");
    await userEvent.clear(field);
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.type(field, "  Phone in the kitchen ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(props.onRename).toHaveBeenCalledWith("d1", "Phone in the kitchen");
  });

  it("says when no device is paired", () => {
    setup({ devices: [] });
    expect(screen.getByText("No paired devices.")).toBeInTheDocument();
  });
});

describe("SettingsScreen updates", () => {
  it("shows the Updates card only when it gets update props", () => {
    setup();
    expect(screen.queryByText("Updates")).not.toBeInTheDocument();
  });

  it("shows the Updates card with its callbacks", async () => {
    const onCheck = vi.fn();
    setup({
      updates: { currentVersion: "1.0.0", state: { kind: "idle" }, onCheck, onInstall: vi.fn() },
    });
    expect(screen.getByText("Updates")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(onCheck).toHaveBeenCalled();
  });
});
