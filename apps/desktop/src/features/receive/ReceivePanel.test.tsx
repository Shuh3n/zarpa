import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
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
    onRenewPin: vi.fn(),
    qrSvg: vi.fn().mockResolvedValue("<svg data-testid='qr'></svg>"),
    ...overrides,
  };
  render(<ReceivePanel {...props} />);
  return props;
}

describe("ReceivePanel", () => {
  it("groups addresses by link type", () => {
    setup();
    const usb = screen.getByRole("region", { name: "iPhone · USB cable" });
    expect(within(usb).getByText("http://172.20.10.2:8000")).toBeInTheDocument();
    const wifi = screen.getByRole("region", { name: "Wi-Fi / network" });
    expect(within(wifi).getByText("http://192.168.1.20:8000")).toBeInTheDocument();
    expect(screen.getByText(info.dest)).toBeInTheDocument();
  });

  it("shows a QR code for the first address and switches on request", async () => {
    const props = setup();
    const qr = await screen.findByRole("img", { name: "QR code for http://172.20.10.2:8000" });
    expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    expect(props.qrSvg).toHaveBeenCalledWith("http://172.20.10.2:8000");

    await userEvent.click(
      screen.getByRole("button", { name: "Show QR for http://192.168.1.20:8000" }),
    );
    expect(
      await screen.findByRole("img", { name: "QR code for http://192.168.1.20:8000" }),
    ).toBeInTheDocument();
  });

  it("copies an address and confirms it", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Copy http://192.168.1.20:8000" }));
    expect(props.onCopy).toHaveBeenCalledWith("http://192.168.1.20:8000");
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
        { key: "a:100", name: "clips/a.mov", size: 100, received: 40, status: "active" },
        {
          key: "b:10",
          name: "b.jpg",
          size: 10,
          received: 10,
          status: "done",
          path: "C:\\Zarpa\\b.jpg",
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

  it("says when nothing is arriving", () => {
    setup();
    expect(screen.getByText("Nothing incoming yet.")).toBeInTheDocument();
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
    expect(screen.getByText("Not receiving")).toBeInTheDocument();
  });

  describe("while receiving", () => {
    const transfers: Transfer[] = [
      { key: "a:100", name: "a.mov", size: 100, received: 40, status: "active" },
      { key: "b:10", name: "b.jpg", size: 10, received: 10, status: "done", path: "C:\\b.jpg" },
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

  it("shows the connection details first while nothing is arriving", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: /connect another device/i }),
    ).not.toBeInTheDocument();
    const usb = screen.getByRole("region", { name: "iPhone · USB cable" });
    const incoming = screen.getByRole("heading", { name: "Incoming" });
    expect(usb.compareDocumentPosition(incoming) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
          onRenewPin={vi.fn()}
          qrSvg={vi.fn().mockResolvedValue("<svg></svg>")}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("Listo para recibir archivos")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "iPhone · cable USB" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir carpeta" })).toBeInTheDocument();
    localStorage.clear();
  });

  it("shows the PIN to pair and can replace it", async () => {
    const props = setup();
    expect(screen.getByText("042 917")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New PIN" }));
    expect(props.onRenewPin).toHaveBeenCalledTimes(1);
  });

  it("shows no PIN when none is required", () => {
    setup({ pin: null });
    expect(screen.queryByRole("button", { name: "New PIN" })).not.toBeInTheDocument();
  });
});
