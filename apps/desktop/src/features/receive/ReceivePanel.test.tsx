import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ReceivePanel } from "./ReceivePanel";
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

describe("ReceivePanel", () => {
  it("lists every address with its link type", () => {
    render(<ReceivePanel info={info} onCopy={vi.fn()} onOpenFolder={vi.fn()} />);
    expect(screen.getByText("http://172.20.10.2:8000")).toBeInTheDocument();
    expect(screen.getByText("iPhone · USB cable")).toBeInTheDocument();
    expect(screen.getByText("http://192.168.1.20:8000")).toBeInTheDocument();
    expect(screen.getByText("Wi-Fi / network")).toBeInTheDocument();
    expect(screen.getByText(info.dest)).toBeInTheDocument();
  });

  it("copies an address and confirms it", async () => {
    const onCopy = vi.fn().mockResolvedValue(undefined);
    render(<ReceivePanel info={info} onCopy={onCopy} onOpenFolder={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy http://192.168.1.20:8000" }));
    expect(onCopy).toHaveBeenCalledWith("http://192.168.1.20:8000");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("opens the destination folder", async () => {
    const onOpenFolder = vi.fn();
    render(<ReceivePanel info={info} onCopy={vi.fn()} onOpenFolder={onOpenFolder} />);
    await userEvent.click(screen.getByRole("button", { name: "Open folder" }));
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
  });

  it("shows why it is not receiving", () => {
    render(
      <ReceivePanel
        info={{ ...info, error: "port 8000 is not available", addresses: [] }}
        onCopy={vi.fn()}
        onOpenFolder={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("port 8000 is not available");
    expect(screen.getByText("Not receiving")).toBeInTheDocument();
  });
});
