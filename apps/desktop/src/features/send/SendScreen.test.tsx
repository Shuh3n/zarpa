import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/I18n";
import { SendScreen, type SendScreenProps } from "./SendScreen";
import type { Peer, SendJob } from "./send";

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
    onClearFinished: vi.fn(),
    onOutboxAdd: vi.fn(),
    onOutboxRemove: vi.fn(),
    ...overrides,
  };
  render(
    <I18nProvider>
      <SendScreen {...props} />
    </I18nProvider>,
  );
  return props;
}

describe("SendScreen", () => {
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
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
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
    await userEvent.click(screen.getByRole("button", { name: "Choose folder" }));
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
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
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
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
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
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("PIN"), "000000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Pair and send" }));
    expect(await within(dialog).findByText("That PIN is wrong.")).toBeInTheDocument();
  });

  it("says why a send was refused", async () => {
    setup({ onSend: vi.fn().mockRejectedValue({ kind: "diskFull" }) });
    await userEvent.click(screen.getByRole("button", { name: "Send to SALA-PC" }));
    await userEvent.click(screen.getByRole("button", { name: "Choose files" }));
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
    expect(screen.getByText(/downloads section of the phone page/)).toBeInTheDocument();
    expect(screen.getByText("movie.mkv")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add files" }));
    expect(props.onOutboxAdd).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Stop offering movie.mkv" }));
    expect(props.onOutboxRemove).toHaveBeenCalledWith("o1");
  });

  it("shows who a relayed file is from and for", () => {
    setup({
      outbox: [{ id: "r1", name: "photo.jpg", size: 2048, from: "Ana", forName: "Luis" }],
    });
    expect(screen.getByText("2.0 KB · From Ana · For Luis")).toBeInTheDocument();
  });

  it("speaks Spanish", () => {
    localStorage.setItem("zarpa.language", "es");
    try {
      setup({ peers: [] });
      expect(screen.getByText("Buscando PCs en tu red…")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Elegir carpeta" })).toBeInTheDocument();
      expect(screen.getByText("Para teléfonos")).toBeInTheDocument();
    } finally {
      localStorage.removeItem("zarpa.language");
    }
  });
});
