import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/I18n";
import { SendScreen, type SendScreenProps } from "./SendScreen";
import type { FileDropEvent, Peer, SendJob } from "./send";

const peers: Peer[] = [
  { id: "p1", name: "SALA-PC", addresses: ["192.168.1.7", "fd00::2"], port: 8000 },
  { id: "p2", name: "OFICINA", addresses: ["192.168.1.9"], port: 9000 },
];

const job: SendJob = {
  id: "job-1",
  state: "running",
  file: "pics/a.jpg",
  position: 2,
  total: 5,
  sent: 512,
  size: 1024,
  fileState: "sending",
  failures: [],
};

function setup(overrides: Partial<SendScreenProps> = {}) {
  const props: SendScreenProps = {
    peers,
    onBack: vi.fn(),
    jobs: [],
    outbox: [],
    onPickFiles: vi.fn().mockResolvedValue(["C:\\a.txt", "C:\\b.txt"]),
    onPickFolder: vi.fn().mockResolvedValue("C:\\pics"),
    onSend: vi.fn().mockResolvedValue(undefined),
    onPair: vi.fn().mockResolvedValue(undefined),
    onCancel: vi.fn(),
    onPause: vi.fn(),
    onResume: vi.fn(),
    onMeasure: vi.fn((paths: string[]) =>
      Promise.resolve(
        paths.map((path, i) => ({
          path,
          name: path.split("\\").pop() ?? path,
          size: (i + 1) * 1024 * 1024,
          files: 1,
        })),
      ),
    ),
    onClearFinished: vi.fn(),
    onOutboxAdd: vi.fn(),
    onOutboxRemove: vi.fn(),
    onOutboxDrop: vi.fn(),
    devices: [],
    requirePin: true,
    onOpenSettings: vi.fn(),
    connectUrl: "http://192.168.1.7:8000/",
    pin: null,
    pinIssuedAt: null,
    onRenewPin: vi.fn(),
    qrSvg: vi.fn().mockResolvedValue("<svg/>"),
    ...overrides,
  };
  render(
    <I18nProvider>
      <SendScreen {...props} />
    </I18nProvider>,
  );
  return props;
}

/** Picks with `button`, then confirms the list of files with Send. */
async function chooseAndSend(button: string) {
  await userEvent.click(screen.getByRole("button", { name: button }));
  await userEvent.click(await screen.findByRole("button", { name: "Send" }));
}

const openMode = (name: string) => userEvent.click(screen.getByRole("tab", { name }));

describe("SendScreen", () => {
  it("offers the three ways to send as cards, PC to PC first", async () => {
    setup();
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "PC to PC" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "PC to phone" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByRole("tab", { name: "Phone to phone" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "PC to PC" })).toBeInTheDocument();

    await openMode("Phone to phone");
    expect(screen.getByRole("tabpanel", { name: "Phone to phone" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose files" })).not.toBeInTheDocument();
  });

  it("moves between the cards with the arrow keys", async () => {
    setup();
    screen.getByRole("tab", { name: "PC to PC" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "PC to phone" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "PC to phone" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Phone to phone" })).toHaveFocus();
  });

  it("has a header and goes back to the home screen", async () => {
    const props = setup();
    expect(screen.getByRole("heading", { name: "Send" })).toBeInTheDocument();
    expect(
      screen.getByText("Send files to another PC or offer them to your phone."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(props.onBack).toHaveBeenCalledTimes(1);
  });

  it("lists the PCs found with their address", () => {
    setup();
    expect(screen.getByRole("button", { name: "Send to SALA-PC" })).toHaveTextContent(
      "192.168.1.7",
    );
    expect(screen.getByRole("button", { name: "Send to OFICINA" })).toBeInTheDocument();
  });

  it("says it is looking when no PC is found", () => {
    setup({ peers: [] });
    expect(screen.getByText("Looking for PCs on your network…")).toBeInTheDocument();
  });

  it("sends the chosen files to the chosen PC", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Send to OFICINA" }));
    await chooseAndSend("Choose files");
    await waitFor(() =>
      expect(props.onSend).toHaveBeenCalledWith(
        { peerId: "p2", address: "192.168.1.9", port: 9000 },
        ["C:\\a.txt", "C:\\b.txt"],
      ),
    );
  });

  it("sends a folder", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await chooseAndSend("Choose folder");
    await waitFor(() =>
      expect(props.onSend).toHaveBeenCalledWith(
        { peerId: "p1", address: "192.168.1.7", port: 8000 },
        ["C:\\pics"],
      ),
    );
  });

  it("sends to a typed address, port 8000 by default", async () => {
    const props = setup({ peers: [] });
    await userEvent.type(screen.getByLabelText("Address"), "10.0.0.4");
    await chooseAndSend("Choose files");
    await waitFor(() =>
      expect(props.onSend).toHaveBeenCalledWith({ address: "10.0.0.4", port: 8000 }, [
        "C:\\a.txt",
        "C:\\b.txt",
      ]),
    );
  });

  it("does not pick files without a target", async () => {
    const props = setup({ peers: [] });
    expect(screen.getByRole("button", { name: "Choose files" })).toBeDisabled();
    expect(props.onPickFiles).not.toHaveBeenCalled();
  });

  it("flags an address that is not valid", async () => {
    setup({ peers: [] });
    await userEvent.type(screen.getByLabelText("Address"), "10.0.0.4:abc");
    expect(screen.getByText(/Use an address like/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose files" })).toBeDisabled();
  });

  it("asks for the PIN when the PC is not paired, then pairs and sends again", async () => {
    const onSend = vi
      .fn()
      .mockRejectedValueOnce({ kind: "unpaired" })
      .mockResolvedValueOnce(undefined);
    const props = setup({ onSend });
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await chooseAndSend("Choose files");
    const dialog = await screen.findByRole("dialog", { name: "PIN of SALA-PC" });
    await userEvent.type(within(dialog).getByLabelText("PIN"), "123456");
    await userEvent.click(within(dialog).getByRole("button", { name: "Pair and send" }));
    const target = { peerId: "p1", address: "192.168.1.7", port: 8000 };
    await waitFor(() => expect(props.onPair).toHaveBeenCalledWith(target, "123456"));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(2));
    expect(onSend).toHaveBeenLastCalledWith(target, ["C:\\a.txt", "C:\\b.txt"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the PIN window open and says why when the PIN is wrong", async () => {
    const onSend = vi.fn().mockRejectedValue({ kind: "unpaired" });
    const onPair = vi.fn().mockRejectedValue({ kind: "badPin" });
    setup({ onSend, onPair });
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await chooseAndSend("Choose files");
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("PIN"), "000000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Pair and send" }));
    expect(await within(dialog).findByText("That PIN is wrong.")).toBeInTheDocument();
  });

  it("says why a send was refused", async () => {
    setup({ onSend: vi.fn().mockRejectedValue({ kind: "diskFull" }) });
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await chooseAndSend("Choose files");
    expect(
      await screen.findByText("The other PC has no room for these files."),
    ).toBeInTheDocument();
  });

  it("shows a running job and cancels it", async () => {
    const props = setup({ jobs: [job] });
    expect(screen.getByText("pics/a.jpg")).toBeInTheDocument();
    expect(screen.getByText("File 2 of 5")).toBeInTheDocument();
    expect(screen.getByText("Sending…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "pics/a.jpg" })).toHaveAttribute(
      "aria-valuenow",
      "50",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onCancel).toHaveBeenCalledWith("job-1");
  });

  it("pauses a running job and resumes a paused one", async () => {
    const props = setup({ jobs: [job, { ...job, id: "job-2", state: "paused" }] });
    expect(screen.getByText("Paused")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(props.onPause).toHaveBeenCalledWith("job-1");
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(props.onResume).toHaveBeenCalledWith("job-2");
    // Both are not over: each can still be cancelled, and none counts as finished.
    expect(screen.getAllByRole("button", { name: "Cancel" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Clear finished" })).toBeDisabled();
  });

  it("shows what was picked with sizes and sends nothing until Send", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
    const list = await screen.findByRole("region", { name: "Ready to send to SALA-PC" });
    expect(props.onMeasure).toHaveBeenCalledWith(["C:\\a.txt", "C:\\b.txt"]);
    expect(within(list).getByText("a.txt")).toBeInTheDocument();
    expect(within(list).getByText("1.0 MB")).toBeInTheDocument();
    expect(within(list).getByText("2 items · 3.0 MB")).toBeInTheDocument();
    expect(props.onSend).not.toHaveBeenCalled();

    await userEvent.click(within(list).getByRole("button", { name: "Remove a.txt" }));
    expect(within(list).queryByText("a.txt")).not.toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(props.onSend).toHaveBeenCalledWith(
        { peerId: "p1", address: "192.168.1.7", port: 8000 },
        ["C:\\b.txt"],
      ),
    );
    expect(screen.queryByRole("region", { name: /Ready to send/ })).not.toBeInTheDocument();
  });

  it("clears what was picked without sending", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
    await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("region", { name: /Ready to send/ })).not.toBeInTheDocument();
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("says why picked files cannot be sent", async () => {
    setup({ onMeasure: vi.fn().mockRejectedValue({ kind: "network", detail: "gone" }) });
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Ready to send/ })).not.toBeInTheDocument();
  });

  it("shows how a job ended and clears the finished ones", async () => {
    const props = setup({
      jobs: [
        {
          ...job,
          id: "job-2",
          state: "failed",
          fileState: "failed",
          error: { kind: "notAccepted" },
        },
        { ...job, id: "job-3", state: "finished", fileState: "done", position: 5, sent: 1024 },
      ],
    });
    expect(
      screen.getByText(
        "The other PC did not accept the files. Make sure Receive is turned on there.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Finished")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear finished" }));
    expect(props.onClearFinished).toHaveBeenCalled();
  });

  it("offers files to phones and stops offering them", async () => {
    const props = setup({
      outbox: [{ id: "o1", name: "movie.mkv", size: 2048 }],
    });
    await openMode("PC to phone");
    expect(screen.getByText("Scan the QR code with the phone. No app needed.")).toBeInTheDocument();
    expect(screen.getByText("movie.mkv")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add files" }));
    expect(props.onOutboxAdd).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Stop offering movie.mkv" }));
    expect(props.onOutboxRemove).toHaveBeenCalledWith("o1");
  });

  it("shows who a relayed file is from and for", async () => {
    setup({
      outbox: [{ id: "r1", name: "photo.jpg", size: 2048, from: "Ana", forName: "Luis" }],
    });
    await openMode("PC to phone");
    expect(screen.getByText("2.0 KB · From Ana · For Luis")).toBeInTheDocument();
  });

  it("shows the PIN as six boxes", async () => {
    const onSend = vi.fn().mockRejectedValue({ kind: "unpaired" });
    setup({ onSend });
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await chooseAndSend("Choose files");
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelectorAll(".pin-input__cell")).toHaveLength(6);
  });

  describe("dropping files", () => {
    let emit: (event: FileDropEvent) => void = () => {};
    const subscribeFileDrop = (handler: (event: FileDropEvent) => void) => {
      emit = handler;
      return () => {};
    };
    const place = (name: string, top: number) => {
      const zone = screen.getByRole("group", { name });
      zone.getBoundingClientRect = () =>
        ({ left: 0, right: 400, top, bottom: top + 100, width: 400, height: 100 }) as DOMRect;
    };

    it("sends files dropped on the PC zone to the selected PC", async () => {
      const props = setup({ subscribeFileDrop });
      place("Drop files to send them to the PC", 0);
      await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
      act(() => emit({ type: "over", x: 10, y: 50 }));
      expect(
        screen.getByRole("group", { name: "Drop files to send them to the PC" }),
      ).toHaveAttribute("data-active", "true");
      act(() => emit({ type: "drop", x: 10, y: 50, paths: ["C:\\pics"] }));
      await userEvent.click(await screen.findByRole("button", { name: "Send" }));
      const target = { peerId: "p1", address: "192.168.1.7", port: 8000 };
      await waitFor(() => expect(props.onSend).toHaveBeenCalledWith(target, ["C:\\pics"]));
      expect(props.onOutboxDrop).not.toHaveBeenCalled();
    });

    it("says to pick a PC first when none is selected", () => {
      const props = setup({ subscribeFileDrop });
      place("Drop files to send them to the PC", 0);
      act(() => emit({ type: "drop", x: 10, y: 50, paths: ["C:\\a.txt"] }));
      expect(props.onSend).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Pick a PC or type its address first.");
    });

    it("offers files dropped on the phone zone to phones", async () => {
      const props = setup({ subscribeFileDrop });
      await openMode("PC to phone");
      place("Drop files to offer them to phones", 200);
      act(() => emit({ type: "drop", x: 10, y: 250, paths: ["C:\\a.txt"] }));
      expect(props.onOutboxDrop).toHaveBeenCalledWith(["C:\\a.txt"]);
      expect(props.onSend).not.toHaveBeenCalled();
    });
  });

  describe("connecting a phone to download", () => {
    it("shows a QR code that opens the PC's files on the phone", async () => {
      const props = setup();
      await openMode("PC to phone");
      const qr = await screen.findByRole("img", {
        name: "QR code for http://192.168.1.7:8000/?view=downloads",
      });
      expect(qr).toBeInTheDocument();
      expect(props.qrSvg).toHaveBeenCalledWith("http://192.168.1.7:8000/?view=downloads");
      expect(screen.getByText("http://192.168.1.7:8000/?view=downloads")).toBeInTheDocument();
      expect(screen.getByText(/Scan it with the phone's camera/)).toBeInTheDocument();
      expect(screen.queryByText("PIN to pair")).not.toBeInTheDocument();
    });

    it("shows the PIN the phone must type when one is required", async () => {
      const props = setup({ pin: "482913", pinIssuedAt: Date.now() });
      await openMode("PC to phone");
      expect(screen.getByText("PIN to pair")).toBeInTheDocument();
      expect(screen.getByText("482 913")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "New PIN" }));
      expect(props.onRenewPin).toHaveBeenCalled();
    });

    it("says why there is no QR code without a network", async () => {
      setup({ connectUrl: null });
      await openMode("PC to phone");
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(screen.getByText(/No network found/)).toBeInTheDocument();
    });
  });

  describe("phone to phone", () => {
    const devices = [
      { id: "d1", name: "Ana's phone", pairedAt: 1, trusted: false },
      { id: "d2", name: "Luis's phone", pairedAt: 2, trusted: false },
    ];

    it("explains the bridge and lists the paired devices", async () => {
      setup({ devices });
      await openMode("Phone to phone");
      expect(
        screen.getByText(/choose the other phone under “Send to another device”/),
      ).toBeInTheDocument();
      expect(screen.getByText("Paired devices (2)")).toBeInTheDocument();
      expect(screen.getByText("Ana's phone")).toBeInTheDocument();
      expect(screen.getByText("Luis's phone")).toBeInTheDocument();
      expect(screen.queryByText(/Pair at least two phones/)).not.toBeInTheDocument();
    });

    it("says two phones are needed", async () => {
      setup({ devices: devices.slice(0, 1) });
      await openMode("Phone to phone");
      expect(
        screen.getByText("Pair at least two phones to send between them."),
      ).toBeInTheDocument();
    });

    it("warns when the PIN is off and opens Settings", async () => {
      const props = setup({ devices, requirePin: false });
      await openMode("Phone to phone");
      expect(screen.getByText(/Turn on “Require PIN” in Settings/)).toBeInTheDocument();
      expect(screen.queryByText("Paired devices (2)")).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Open Settings" }));
      expect(props.onOpenSettings).toHaveBeenCalled();
    });
  });

  it("speaks Spanish", () => {
    localStorage.setItem("zarpa.language", "es");
    try {
      setup({ peers: [] });
      expect(screen.getByText("Buscando PCs en tu red…")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Elegir carpeta" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "PC a PC" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "PC a teléfono" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Teléfono a teléfono" })).toBeInTheDocument();
    } finally {
      localStorage.removeItem("zarpa.language");
    }
  });
});
