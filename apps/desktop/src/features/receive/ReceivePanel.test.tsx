import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ReceivePanel, type ReceivePanelProps } from "./ReceivePanel";
import type { ServerInfo } from "./serverInfo";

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
    setup({ info: { ...info, error: "Port 8000 is not available", addresses: [] } });
    expect(screen.getByRole("alert")).toHaveTextContent("Port 8000 is not available");
    expect(screen.getByText("Not receiving")).toBeInTheDocument();
  });
});
