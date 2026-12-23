import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReceivePanel, type ReceivePanelProps } from "./ReceivePanel";
import type { ServerInfo } from "./serverInfo";
import type { Transfer } from "./transfers";

const info: ServerInfo = {
  port: 8000,
  dest: "C:\\Users\\me\\Downloads\\Zarpa",
  error: null,
  addresses: [
    { ip: "172.20.10.2", url: "http://172.20.10.2:8000", kind: "iphoneUsb" },
    { ip: "192.168.1.20", url: "http://192.168.1.20:8000", kind: "network" },
  ],
};

function setup(overrides: Partial<ReceivePanelProps> = {}) {
  const props: ReceivePanelProps = {
    info,
    transfers: [],
    onCopy: vi.fn().mockResolvedValue(undefined),
    onOpenFolder: vi.fn(),
    onShowFile: vi.fn(),
    onClearFinished: vi.fn(),
    pin: "042917",
    pinIssuedAt: Date.now(),
    onRenewPin: vi.fn(),
    onStop: vi.fn(),
    onBack: vi.fn(),
    qrSvg: vi.fn().mockResolvedValue("<svg data-testid='qr'></svg>"),
    ...overrides,
  };
  render(<ReceivePanel {...props} />);
  return props;
}

describe("ReceivePanel", () => {
  it("shows one main address and folds the others away", async () => {
    setup();
    const main = screen.getByRole("region", { name: "On the phone or other PC, open:" });
    expect(within(main).getByText("http://172.20.10.2:8000")).toBeInTheDocument();
    expect(within(main).getByText("iPhone · USB cable")).toBeInTheDocument();
    expect(screen.queryByText("http://192.168.1.20:8000")).not.toBeInTheDocument();

    const more = screen.getByRole("button", { name: "Other addresses (1)" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("http://192.168.1.20:8000")).toBeInTheDocument();
    expect(screen.getByText(info.dest)).toBeInTheDocument();
  });

  it("offers no fold when there is a single address", () => {
    setup({ info: { ...info, addresses: [info.addresses[1]] } });
    expect(screen.getByText("http://192.168.1.20:8000")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /other addresses/i })).not.toBeInTheDocument();
  });

  it("labels Android USB and iPhone Wi-Fi hotspot addresses", async () => {
    setup({
      info: {
        ...info,
        addresses: [
          { ip: "192.168.42.129", url: "http://192.168.42.129:8000", kind: "androidUsb" },
          { ip: "172.20.10.3", url: "http://172.20.10.3:8000", kind: "iphoneWifi" },
        ],
      },
    });
    expect(screen.getByText("Android · USB cable")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Other addresses (1)" }));
    expect(screen.getByText("iPhone hotspot · Wi-Fi")).toBeInTheDocument();
  });

  describe("connection help", () => {
    afterEach(() => vi.restoreAllMocks());

    async function openHelp(userAgent: string) {
      vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
      setup();
      await userEvent.click(screen.getByRole("button", { name: /connect/i }));
      return screen.getByRole("dialog");
    }

    it("shows the Windows steps on Windows", async () => {
      const help = await openHelp("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
      expect(help).toHaveTextContent("mark that network as Private");
      expect(help).toHaveTextContent("Allow an app through firewall");
      expect(help).not.toHaveTextContent("System Settings");
    });

    it("shows the macOS steps on a Mac", async () => {
      const help = await openHelp("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
      expect(help).toHaveTextContent("Privacy & Security → Local Network");
      expect(help).toHaveTextContent("Network → Firewall → Options");
      expect(help).not.toHaveTextContent("Windows");
    });
  });

  it("goes back to the home screen", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(props.onBack).toHaveBeenCalledTimes(1);
    expect(props.onStop).not.toHaveBeenCalled();
  });

  it("shows the PIN before the address", () => {
    setup();
    const pin = screen.getByText("042 917");
    const address = screen.getByText("http://172.20.10.2:8000");
    expect(pin.compareDocumentPosition(address) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("stops receiving on request", async () => {
    const props = setup();
    expect(screen.getByRole("heading", { name: "Receiving" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop receiving" }));
    expect(props.onStop).toHaveBeenCalledTimes(1);
  });

  it("shows a QR code for the first address and switches on request", async () => {
    const props = setup();
    const qr = await screen.findByRole("img", { name: "QR code for http://172.20.10.2:8000" });
    expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    expect(props.qrSvg).toHaveBeenCalledWith("http://172.20.10.2:8000");

    await userEvent.click(screen.getByRole("button", { name: "Other addresses (1)" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Show QR for http://192.168.1.20:8000" }),
    );
    expect(
      await screen.findByRole("img", { name: "QR code for http://192.168.1.20:8000" }),
    ).toBeInTheDocument();
  });

  it("copies an address and confirms it", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Copy http://172.20.10.2:8000" }));
    expect(props.onCopy).toHaveBeenCalledWith("http://172.20.10.2:8000");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("opens the destination folder", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Open folder" }));
    expect(props.onOpenFolder).toHaveBeenCalledTimes(1);
  });

  it("lists live transfers with their progress", async () => {
    const props = setup({
      transfers: [
        {
          key: "a:100",
          name: "clips/a.mov",
          size: 100,
          received: 40,
          status: "active",
          updatedAt: 0,
        },
        {
          key: "b:10",
          name: "b.jpg",
          size: 10,
          received: 10,
          status: "done",
          path: "C:\\Zarpa\\b.jpg",
          updatedAt: 0,
        },
      ],
    });
    expect(screen.getByRole("progressbar", { name: "clips/a.mov" })).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    expect(screen.getByRole("progressbar", { name: "b.jpg" })).toHaveClass("progress--success");
    await userEvent.click(screen.getByRole("button", { name: "Show b.jpg in folder" }));
    expect(props.onShowFile).toHaveBeenCalledWith("C:\\Zarpa\\b.jpg");
  });

  it("hides the incoming section until a transfer starts", () => {
    setup();
    expect(screen.queryByRole("heading", { name: "Incoming" })).not.toBeInTheDocument();
    expect(screen.queryByText("Nothing incoming yet.")).not.toBeInTheDocument();
  });

  it("explains how to let devices through the firewall", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Device can't connect?" }));
    const dialog = screen.getByRole("dialog", { name: "Device can't connect?" });
    expect(dialog).toHaveTextContent("Private networks");
  });

  it("shows why it is not receiving", () => {
    setup({
      info: { ...info, error: { kind: "portBusy", port: 8000, detail: "in use" }, addresses: [] },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Port 8000 is not available (in use).");
    expect(screen.getByRole("heading", { name: "Not receiving" })).toBeInTheDocument();
  });

  describe("while receiving", () => {
    const transfers: Transfer[] = [
      { key: "a:100", name: "a.mov", size: 100, received: 40, status: "active", updatedAt: 0 },
      {
        key: "b:10",
        name: "b.jpg",
        size: 10,
        received: 10,
        status: "done",
        path: "C:\\b.jpg",
        updatedAt: 0,
      },
    ];

    it("shows incoming transfers first and folds the connection details", async () => {
      setup({ transfers });
      const incoming = screen.getByRole("heading", { name: "Incoming" });
      const connect = screen.getByRole("button", { name: /connect another device/i });
      expect(
        incoming.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(connect).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByText("http://172.20.10.2:8000")).not.toBeInTheDocument();

      await userEvent.click(connect);
      expect(screen.getByText("http://172.20.10.2:8000")).toBeInTheDocument();
      expect(
        await screen.findByRole("img", { name: "QR code for http://172.20.10.2:8000" }),
      ).toBeInTheDocument();
    });

    it("clears finished transfers on request", async () => {
      const props = setup({ transfers });
      await userEvent.click(screen.getByRole("button", { name: "Clear finished" }));
      expect(props.onClearFinished).toHaveBeenCalledTimes(1);
    });

    it("offers no clearing while nothing has finished", () => {
      setup({ transfers: [transfers[0]] });
      expect(screen.getByRole("button", { name: "Clear finished" })).toBeDisabled();
    });
  });

  it("shows the connection details open while nothing is arriving", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: /connect another device/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("http://172.20.10.2:8000")).toBeInTheDocument();
  });

  it("speaks Spanish when Spanish is chosen", async () => {
    const { I18nProvider } = await import("../../i18n/I18n");
    localStorage.setItem("zarpa.language", "es");
    render(
      <I18nProvider>
        <ReceivePanel
          info={info}
          transfers={[]}
          onCopy={vi.fn()}
          onOpenFolder={vi.fn()}
          onShowFile={vi.fn()}
          onClearFinished={vi.fn()}
          pin={null}
          pinIssuedAt={null}
          onRenewPin={vi.fn()}
          onStop={vi.fn()}
          onBack={vi.fn()}
          qrSvg={vi.fn().mockResolvedValue("<svg></svg>")}
        />
      </I18nProvider>,
    );
    expect(screen.getByRole("heading", { name: "Recibiendo" })).toBeInTheDocument();
    expect(screen.getByText("iPhone · cable USB")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir carpeta" })).toBeInTheDocument();
    localStorage.clear();
  });

  it("shows the PIN to pair with its countdown and can replace it", async () => {
    const props = setup();
    expect(screen.getByText("042 917")).toBeInTheDocument();
    expect(screen.getByRole("timer", { name: "New PIN in 30 s" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New PIN" }));
    expect(props.onRenewPin).toHaveBeenCalledTimes(1);
  });

  it("shows no PIN when none is required", () => {
    setup({ pin: null });
    expect(screen.queryByRole("button", { name: "New PIN" })).not.toBeInTheDocument();
  });
});

describe("incoming connections", () => {
  const pixel = { id: "dev1", name: "Pixel" };
  const active: Transfer = {
    key: "a:100",
    name: "a.mov",
    size: 100,
    received: 40,
    status: "active",
    from: pixel,
    updatedAt: 1000,
  };

  it("shows who sends each file and that it is arriving", () => {
    setup({ transfers: [active], online: new Set(["dev1"]), now: 1000 });
    const row = screen.getByText("a.mov").closest("li")!;
    expect(row).toHaveTextContent("From Pixel");
    expect(row).toHaveTextContent("Receiving");
  });

  it("shows no signal when bytes stop arriving", () => {
    setup({ transfers: [active], online: new Set(["dev1"]), now: 20_000 });
    expect(screen.getByText("a.mov").closest("li")).toHaveTextContent("No signal");
  });

  it("shows when the phone closed the page", () => {
    setup({ transfers: [active], online: new Set(), now: 1000 });
    expect(screen.getByText("a.mov").closest("li")).toHaveTextContent("Disconnected");
  });

  it("cancels a transfer and disconnects its device", async () => {
    const props = setup({
      transfers: [active],
      online: new Set(["dev1"]),
      now: 1000,
      onCancel: vi.fn(),
      onDisconnect: vi.fn(),
    });
    await userEvent.click(screen.getByRole("button", { name: "Cancel a.mov" }));
    expect(props.onCancel).toHaveBeenCalledWith(active);
    await userEvent.click(screen.getByRole("button", { name: "Disconnect Pixel" }));
    expect(props.onDisconnect).toHaveBeenCalledWith(pixel);
  });

  it("offers no actions on a cancelled transfer", () => {
    setup({
      transfers: [{ ...active, status: "cancelled" }],
      onCancel: vi.fn(),
      onDisconnect: vi.fn(),
    });
    const row = screen.getByText("a.mov").closest("li")!;
    expect(row).toHaveTextContent("Cancelled");
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  });

  it("lists devices waiting for an OK and can decline them", async () => {
    const props = setup({
      requests: [{ id: "7", from: "Pixel", file: "b.jpg", size: 2048 }],
      onDecline: vi.fn(),
    });
    expect(screen.getByRole("heading", { name: "Incoming" })).toBeInTheDocument();
    const row = screen.getByText("b.jpg").closest("li")!;
    expect(row).toHaveTextContent("From Pixel");
    expect(row).toHaveTextContent("Waiting for your OK");
    await userEvent.click(within(row).getByRole("button", { name: "Decline" }));
    expect(props.onDecline).toHaveBeenCalledWith("7");
  });

  it("lists a device that wants to connect, with no file yet", () => {
    setup({ requests: [{ id: "8", from: "iPhone", file: "", size: 0 }], onDecline: vi.fn() });
    const row = screen.getByText("Wants to connect").closest("li")!;
    expect(row).toHaveTextContent("From iPhone");
    expect(row).not.toHaveTextContent("0 B");
  });
});
