import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useI18n, type Translate } from "../../i18n/I18n";
import { formatBytes } from "../../lib/format";
import {
  Button,
  Card,
  DropZone,
  Icon,
  Modal,
  PinInput,
  ProgressBar,
  ScreenHeader,
  type ProgressStatus,
} from "../../ui";
import type { PairedDevice } from "../settings/settings";
import { transition } from "../../ui/motion";
import {
  failureText,
  parseAddress,
  toFailure,
  type FileDropEvent,
  type OutboxItem,
  type Peer,
  type SendFailure,
  type SendJob,
  type Target,
} from "./send";
import "./SendScreen.css";

export interface SendScreenProps {
  peers: Peer[];
  jobs: SendJob[];
  outbox: OutboxItem[];
  onPickFiles: () => Promise<string[] | null>;
  onPickFolder: () => Promise<string | null>;
  /** Rejects with a {@link SendFailure}; `unpaired` makes the screen ask for the PIN. */
  onSend: (target: Target, paths: string[]) => Promise<void>;
  /** Rejects with a {@link SendFailure}. */
  onPair: (target: Target, pin: string) => Promise<void>;
  onCancel: (jobId: string) => void;
  onClearFinished: () => void;
  onOutboxAdd: () => void;
  onOutboxRemove: (id: string) => void;
  /** Files dropped on the phones zone. */
  onOutboxDrop: (paths: string[]) => void;
  /** Devices paired with this PC: the phones that can send to each other through it. */
  devices: PairedDevice[];
  /** Whether this PC asks for a PIN; without it phones are anonymous and cannot relay. */
  requirePin: boolean;
  onOpenSettings: () => void;
  /** Listens to files dragged onto the window; returns the function that stops listening. */
  subscribeFileDrop?: (handler: (event: FileDropEvent) => void) => () => void;
  /** Back to the home screen. */
  onBack: () => void;
}

type Zone = "pc" | "phones";

const inside = (el: HTMLElement | null, x: number, y: number) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

/** What the user asked to send, kept while the PIN window is open. */
interface Pending {
  target: Target;
  name: string;
  paths: string[];
}

const peerTarget = (peer: Peer): Target => ({
  peerId: peer.id,
  address: peer.addresses[0] ?? "",
  port: peer.port,
});

/** Presentational: send to another PC, and the files offered to phones. */
export function SendScreen({
  peers,
  jobs,
  outbox,
  onPickFiles,
  onPickFolder,
  onSend,
  onPair,
  onCancel,
  onClearFinished,
  onOutboxAdd,
  onOutboxRemove,
  onOutboxDrop,
  devices,
  requirePin,
  onOpenSettings,
  subscribeFileDrop,
  onBack,
}: SendScreenProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [noTargetDrop, setNoTargetDrop] = useState(false);
  const [dragOver, setDragOver] = useState<Zone | null>(null);
  const pcZone = useRef<HTMLDivElement>(null);
  const phonesZone = useRef<HTMLDivElement>(null);

  const selected = peers.find((p) => p.id === selectedId && p.addresses.length > 0);
  const typed = parseAddress(address);
  const target: Target | null = selected ? peerTarget(selected) : typed;
  const targetName = selected?.name ?? typed?.address ?? "";
  const addressInvalid = !selected && address.trim() !== "" && typed === null;

  const choosePeer = (peer: Peer) => {
    setSelectedId((id) => (id === peer.id ? null : peer.id));
    setAddress("");
  };

  const start = async (request: Pending) => {
    setFailure(null);
    try {
      await onSend(request.target, request.paths);
      setPending(null);
    } catch (err) {
      const reason = toFailure(err);
      if (reason.kind === "unpaired") setPending(request);
      else setFailure(reason);
    }
  };

  const pick = async (picker: () => Promise<string[] | string | null>) => {
    if (!target) return;
    const picked = await picker();
    if (!picked || picked.length === 0) return;
    await start({ target, name: targetName, paths: Array.isArray(picked) ? picked : [picked] });
  };

  const hasFinished = jobs.some((job) => job.state !== "running");

  // The listener lives as long as the screen; it reads the latest target through this ref.
  const onDropRef = useRef<(zone: Zone, paths: string[]) => void>(() => {});
  useLayoutEffect(() => {
    onDropRef.current = (zone, paths) => {
      if (zone === "phones") {
        onOutboxDrop(paths);
      } else if (target) {
        setNoTargetDrop(false);
        void start({ target, name: targetName, paths });
      } else {
        setNoTargetDrop(true);
      }
    };
  });

  useEffect(() => {
    if (!subscribeFileDrop) return;
    const zoneAt = (x: number, y: number): Zone | null =>
      inside(pcZone.current, x, y) ? "pc" : inside(phonesZone.current, x, y) ? "phones" : null;
    return subscribeFileDrop((event) => {
      if (event.type === "leave") return setDragOver(null);
      const zone = zoneAt(event.x, event.y);
      if (event.type === "over") return setDragOver(zone);
      setDragOver(null);
      if (zone && event.paths.length > 0) onDropRef.current(zone, event.paths);
    });
  }, [subscribeFileDrop]);

  return (
    <main className="page">
      <ScreenHeader
        tone="send"
        icon="send"
        title={t("sendTitle")}
        subtitle={t("homeSendHint")}
        onBack={onBack}
      />

      <Card title={t("sendToPc")} subtitle={t("sendToPcHint")}>
        <div className="send">
          <PeerList peers={peers} selectedId={selected?.id ?? null} onChoose={choosePeer} />

          <label className="send__field">
            <span className="send__label">{t("sendAddressLabel")}</span>
            <input
              className="setting__input send__input"
              value={address}
              placeholder={t("sendAddressPlaceholder")}
              aria-invalid={addressInvalid}
              spellCheck={false}
              onChange={(e) => {
                setAddress(e.target.value);
                setSelectedId(null);
              }}
            />
          </label>
          {addressInvalid && <p className="setting__hint">{t("sendAddressInvalid")}</p>}

          <DropZone
            ref={pcZone}
            title={t("sendDropPcTitle")}
            hint={target ? t("sendDropPcHint", { name: targetName }) : t("sendNoTarget")}
            active={dragOver === "pc"}
            disabled={!target}
          >
            <Button disabled={!target} onClick={() => void pick(onPickFiles)}>
              {t("sendChooseFiles")}
            </Button>
            <Button variant="ghost" disabled={!target} onClick={() => void pick(onPickFolder)}>
              {t("sendChooseFolder")}
            </Button>
          </DropZone>
          {noTargetDrop && !target && (
            <p role="alert" className="setting__hint">
              {t("sendNoTarget")}
            </p>
          )}

          <AnimatePresence initial={false}>
            {failure && (
              <motion.p
                key="failure"
                role="alert"
                className="setting__error"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={transition.base}
              >
                {failureText(t, failure)}
              </motion.p>
            )}
          </AnimatePresence>

          {jobs.length > 0 && (
            <div className="send__jobs">
              <div className="send__jobs-header">
                <Button variant="ghost" size="sm" disabled={!hasFinished} onClick={onClearFinished}>
                  {t("clearFinished")}
                </Button>
              </div>
              <ul className="send__list">
                <AnimatePresence initial={false}>
                  {jobs.map((job) => (
                    <JobRow key={job.id} job={job} onCancel={onCancel} />
                  ))}
                </AnimatePresence>
              </ul>
            </div>
          )}
        </div>
      </Card>

      <Card title={t("sendPhonesTitle")} subtitle={t("sendPhonesHint")} expandable defaultExpanded>
        <div className="send">
          <ol className="send__steps" aria-label={t("sendStepsAria")}>
            <li>{t("sendPhonesStep1")}</li>
            <li>{t("sendPhonesStep2")}</li>
            <li>{t("sendPhonesStep3")}</li>
          </ol>
          <DropZone
            ref={phonesZone}
            title={t("sendDropPhonesTitle")}
            hint={t("sendDropPhonesHint")}
            active={dragOver === "phones"}
          >
            <Button variant="ghost" onClick={onOutboxAdd}>
              {t("sendPhonesAdd")}
            </Button>
          </DropZone>
          {outbox.length === 0 ? (
            <p className="send__note">{t("sendPhonesEmpty")}</p>
          ) : (
            <ul className="send__list">
              <AnimatePresence initial={false}>
                {outbox.map((item) => (
                  <motion.li
                    key={item.id}
                    layout
                    className="send__item"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={transition.base}
                  >
                    <div className="send__text">
                      <span className="send__name">{item.name}</span>
                      <span className="send__meta">
                        {[
                          formatBytes(item.size),
                          item.from && t("sendFromDevice", { name: item.from }),
                          item.forName && t("sendForDevice", { name: item.forName }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("sendRemoveAria", { name: item.name })}
                      onClick={() => onOutboxRemove(item.id)}
                    >
                      {t("remove")}
                    </Button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </div>
      </Card>

      <RelayCard devices={devices} requirePin={requirePin} onOpenSettings={onOpenSettings} />

      <PinModal
        pending={pending}
        onClose={() => setPending(null)}
        onPair={onPair}
        onPaired={(request) => start(request)}
      />
    </main>
  );
}

/** How phone to phone works: this PC is the bridge, the sending phone picks the target. */
function RelayCard({
  devices,
  requirePin,
  onOpenSettings,
}: {
  devices: PairedDevice[];
  requirePin: boolean;
  onOpenSettings: () => void;
}) {
  const { t } = useI18n();
  return (
    <Card title={t("sendRelayTitle")} subtitle={t("sendRelayHint")} expandable defaultExpanded>
      <div className="send">
        <ol className="send__steps" aria-label={t("sendStepsAria")}>
          <li>{t("sendRelayStep1")}</li>
          <li>{t("sendRelayStep2")}</li>
          <li>{t("sendRelayStep3")}</li>
        </ol>
        {!requirePin ? (
          <div className="send__callout" role="status">
            <Icon name="lock" size={18} />
            <span>{t("sendRelayPinOff")}</span>
            <Button variant="ghost" size="sm" onClick={onOpenSettings}>
              {t("sendRelayOpenSettings")}
            </Button>
          </div>
        ) : (
          <div className="send__devices">
            <span className="send__label">{t("sendRelayDevices", { count: devices.length })}</span>
            {devices.length > 0 && (
              <ul className="send__chips">
                {devices.map((d) => (
                  <li key={d.id} className="send__chip">
                    <Icon name="devices" size={16} />
                    {d.name}
                  </li>
                ))}
              </ul>
            )}
            {devices.length < 2 && <p className="send__note">{t("sendRelayNeedTwo")}</p>}
          </div>
        )}
      </div>
    </Card>
  );
}

function PeerList({
  peers,
  selectedId,
  onChoose,
}: {
  peers: Peer[];
  selectedId: string | null;
  onChoose: (peer: Peer) => void;
}) {
  const { t } = useI18n();
  if (peers.length === 0) {
    return (
      <p className="send__searching">
        <span className="send__pulse" aria-hidden="true" />
        {t("sendSearching")}
      </p>
    );
  }
  return (
    <ul className="send__list">
      <AnimatePresence initial={false}>
        {peers.map((peer) => (
          <motion.li
            key={peer.id}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={transition.base}
          >
            <button
              type="button"
              className="send__peer"
              aria-pressed={peer.id === selectedId}
              aria-label={t("sendPeerAria", { name: peer.name })}
              disabled={peer.addresses.length === 0}
              onClick={() => onChoose(peer)}
            >
              <span className="send__name">{peer.name}</span>
              <span className="send__meta">{peer.addresses[0]}</span>
            </button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function PinModal({
  pending,
  onClose,
  onPair,
  onPaired,
}: {
  pending: Pending | null;
  onClose: () => void;
  onPair: (target: Target, pin: string) => Promise<void>;
  onPaired: (request: Pending) => Promise<void>;
}) {
  const { t } = useI18n();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<SendFailure | null>(null);
  const [busy, setBusy] = useState(false);
  // Keep the text while the window fades out.
  const [last, setLast] = useState<Pending | null>(null);
  if (pending && pending !== last) setLast(pending);
  const shown = pending ?? last;

  const close = () => {
    setPin("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!pending || pin.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onPair(pending.target, pin.trim());
      setPin("");
      await onPaired(pending);
    } catch (err) {
      setError(toFailure(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={pending !== null}
      onClose={close}
      title={t("sendPinTitle", { name: shown?.name ?? "" })}
      description={t("sendPinBody", { name: shown?.name ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("cancel")}
          </Button>
          <Button disabled={pin.length < 6 || busy} onClick={() => void submit()}>
            {t("sendPinConfirm")}
          </Button>
        </>
      }
    >
      <form
        className="send"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <PinInput
          label={t("sendPinLabel")}
          value={pin}
          onChange={setPin}
          autoFocus
          error={error ? failureText(t, error) : undefined}
        />
      </form>
    </Modal>
  );
}

function jobStatus(job: SendJob): ProgressStatus {
  if (job.fileState === "failed" || job.state === "failed") return "error";
  if (job.state === "cancelled") return "warning";
  return job.fileState === "done" || job.fileState === "skipped" ? "success" : "active";
}

function jobText(t: Translate, job: SendJob): string {
  switch (job.state) {
    case "finished":
      return job.failures.length > 0
        ? t("sendJobFinishedFailures", { count: job.failures.length })
        : t("sendJobFinished");
    case "cancelled":
      return t("sendJobCancelled");
    case "failed":
      return t("sendJobFailed");
    case "running":
      return job.fileState === "done"
        ? t("sendStateDone")
        : job.fileState === "skipped"
          ? t("sendStateSkipped")
          : job.fileState === "failed"
            ? t("sendStateFailed")
            : t("sendStateSending");
  }
}

function JobRow({ job, onCancel }: { job: SendJob; onCancel: (jobId: string) => void }) {
  const { t } = useI18n();
  const fraction = job.size === 0 ? (job.fileState === "sending" ? 0 : 1) : job.sent / job.size;
  const running = job.state === "running";
  return (
    <motion.li
      layout
      className="send__item send__job"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={transition.base}
    >
      <div className="send__text">
        <span className="send__name">{job.file}</span>
        <span className="send__meta">
          <span>{t("sendJobFile", { position: job.position, total: job.total })}</span>
          <span>
            {formatBytes(job.sent)} / {formatBytes(job.size)}
          </span>
          <span>{jobText(t, job)}</span>
        </span>
        <ProgressBar value={fraction} status={jobStatus(job)} label={job.file} />
        {job.error && <span className="setting__hint">{failureText(t, job.error)}</span>}
        {!job.error &&
          job.failures.map((f, i) => (
            <span key={`${f.file}:${i}`} className="setting__hint">
              {f.file}: {f.error ? failureText(t, f.error) : t("sendStateFailed")}
            </span>
          ))}
      </div>
      {running && (
        <Button variant="ghost" size="sm" onClick={() => onCancel(job.id)}>
          {t("cancel")}
        </Button>
      )}
    </motion.li>
  );
}
