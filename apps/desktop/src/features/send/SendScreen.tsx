import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n, type Translate } from "../../i18n/I18n";
import { formatBytes } from "../../lib/format";
import {
  Button,
  DropZone,
  Icon,
  Modal,
  PinInput,
  ProgressBar,
  ScreenHeader,
  Tooltip,
  type IconName,
  type ProgressStatus,
} from "../../ui";
import type { MessageKey } from "../../i18n/messages";
import type { PairedDevice } from "../settings/settings";
import { transition } from "../../ui/motion";
import { PinBadge, QrCode } from "../receive/ReceivePanel";
import {
  downloadsUrl,
  failureText,
  parseAddress,
  toFailure,
  type FileDropEvent,
  type OutboxItem,
  type Peer,
  type SendFailure,
  type SendJob,
  type Target,
  type Measured,
  isActive,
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
  onPause: (jobId: string) => void;
  onResume: (jobId: string) => void;
  /** Size and file count of picked paths; rejects with a {@link SendFailure}. */
  onMeasure: (paths: string[]) => Promise<Measured[]>;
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
  /** This PC's page address for phones, or null when there is no network. */
  connectUrl: string | null;
  /** PIN a new phone must type, or null when no PIN is required. */
  pin: string | null;
  /** When the PIN was issued (ms since epoch), or null when it does not rotate. */
  pinIssuedAt: number | null;
  onRenewPin: () => void;
  /** SVG markup of a QR code for a URL. */
  qrSvg: (url: string) => Promise<string>;
  /** Back to the home screen. */
  onBack: () => void;
}

type Zone = "pc" | "phones";
type Mode = "pc" | "phone" | "relay";

/** The three ways to send, in order: what goes from where to where. */
const MODES: { mode: Mode; title: MessageKey; hint: MessageKey; from: IconName; to: IconName }[] = [
  { mode: "pc", title: "sendModePc", hint: "sendToPcHint", from: "monitor", to: "monitor" },
  { mode: "phone", title: "sendModePhone", hint: "sendPhonesHint", from: "monitor", to: "devices" },
  { mode: "relay", title: "sendModeRelay", hint: "sendRelayHint", from: "devices", to: "devices" },
];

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
  onPause,
  onResume,
  onMeasure,
  onClearFinished,
  onOutboxAdd,
  onOutboxRemove,
  onOutboxDrop,
  devices,
  requirePin,
  onOpenSettings,
  subscribeFileDrop,
  connectUrl,
  pin,
  pinIssuedAt,
  onRenewPin,
  qrSvg,
  onBack,
}: SendScreenProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [noTargetDrop, setNoTargetDrop] = useState(false);
  const [dragOver, setDragOver] = useState<Zone | null>(null);
  const [mode, setMode] = useState<Mode>("pc");
  /** Picked files and folders shown with their sizes until Send. */
  const [staged, setStaged] = useState<Staged | null>(null);
  const ids = useId();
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

  /** Adds `paths` to the list to send to `to`; another target starts a new list. */
  const stage = async (to: Target, name: string, paths: string[]) => {
    setFailure(null);
    try {
      const items = await onMeasure(paths);
      setStaged((prev) => {
        const kept = prev && JSON.stringify(prev.target) === JSON.stringify(to) ? prev.items : [];
        const added = items.filter((i) => !kept.some((k) => k.path === i.path));
        return { target: to, name, items: [...kept, ...added] };
      });
    } catch (err) {
      setFailure(toFailure(err));
    }
  };

  const pick = async (picker: () => Promise<string[] | string | null>) => {
    if (!target) return;
    const picked = await picker();
    if (!picked || picked.length === 0) return;
    await stage(target, targetName, Array.isArray(picked) ? picked : [picked]);
  };

  const sendStaged = () => {
    if (!staged) return;
    setStaged(null);
    void start({
      target: staged.target,
      name: staged.name,
      paths: staged.items.map((i) => i.path),
    });
  };

  const hasFinished = jobs.some((job) => !isActive(job.state));

  // The listener lives as long as the screen; it reads the latest target through this ref.
  const onDropRef = useRef<(zone: Zone, paths: string[]) => void>(() => {});
  useLayoutEffect(() => {
    onDropRef.current = (zone, paths) => {
      if (zone === "phones") {
        onOutboxDrop(paths);
      } else if (target) {
        setNoTargetDrop(false);
        void stage(target, targetName, paths);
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

      <ModeTabs mode={mode} ids={ids} onChange={setMode} />

      {mode === "pc" && (
        <ModePanel mode="pc" ids={ids}>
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
            {staged && (
              <StagedList
                staged={staged}
                onRemove={(path) =>
                  setStaged((prev) => {
                    const items = prev ? prev.items.filter((i) => i.path !== path) : [];
                    return prev && items.length > 0 ? { ...prev, items } : null;
                  })
                }
                onSend={sendStaged}
                onClear={() => setStaged(null)}
              />
            )}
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
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!hasFinished}
                    onClick={onClearFinished}
                  >
                    {t("clearFinished")}
                  </Button>
                </div>
                <ul className="send__list">
                  <AnimatePresence initial={false}>
                    {jobs.map((job) => (
                      <JobRow
                        key={job.id}
                        job={job}
                        onCancel={onCancel}
                        onPause={onPause}
                        onResume={onResume}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
              </div>
            )}
          </div>
        </ModePanel>
      )}

      {mode === "phone" && (
        <ModePanel mode="phone" ids={ids}>
          <div className="send">
            <PhoneConnect
              url={connectUrl}
              pin={pin}
              pinIssuedAt={pinIssuedAt}
              onRenewPin={onRenewPin}
              qrSvg={qrSvg}
            />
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
        </ModePanel>
      )}

      {mode === "relay" && (
        <ModePanel mode="relay" ids={ids}>
          <RelayGuide devices={devices} requirePin={requirePin} onOpenSettings={onOpenSettings} />
        </ModePanel>
      )}

      <PinModal
        pending={pending}
        onClose={() => setPending(null)}
        onPair={onPair}
        onPaired={(request) => start(request)}
      />
    </main>
  );
}

/** The QR code (and PIN) a phone uses to open the files this PC offers. */
function PhoneConnect({
  url,
  pin,
  pinIssuedAt,
  onRenewPin,
  qrSvg,
}: {
  url: string | null;
  pin: string | null;
  pinIssuedAt: number | null;
  onRenewPin: () => void;
  qrSvg: (url: string) => Promise<string>;
}) {
  const { t } = useI18n();
  const link = url ? downloadsUrl(url) : null;
  return (
    <div className="send-connect">
      {link && <QrCode url={link} qrSvg={qrSvg} />}
      <div className="send-connect__text">
        <span className="send-connect__title">{t("sendConnectTitle")}</span>
        {link ? (
          <>
            <p className="send__note">{t("sendConnectHint")}</p>
            <code className="send-connect__url">{link}</code>
          </>
        ) : (
          <p className="send__note">{t("noNetwork")}</p>
        )}
        {pin && <PinBadge pin={pin} issuedAt={pinIssuedAt} onRenew={onRenewPin} />}
      </div>
    </div>
  );
}

/** The three ways to send as cards; picking one shows its panel. Arrow keys move between them. */
function ModeTabs({
  mode,
  ids,
  onChange,
}: {
  mode: Mode;
  ids: string;
  onChange: (mode: Mode) => void;
}) {
  const { t } = useI18n();
  const refs = useRef<Record<Mode, HTMLButtonElement | null>>({
    pc: null,
    phone: null,
    relay: null,
  });

  const move = (from: number, delta: number) => {
    const next = MODES[(from + delta + MODES.length) % MODES.length].mode;
    onChange(next);
    refs.current[next]?.focus();
  };

  return (
    <div className="send-modes" role="tablist" aria-label={t("sendModesAria")}>
      {MODES.map((m, i) => {
        const selected = m.mode === mode;
        return (
          <button
            key={m.mode}
            ref={(el) => {
              refs.current[m.mode] = el;
            }}
            id={`${ids}-tab-${m.mode}`}
            type="button"
            role="tab"
            className="send-mode"
            aria-selected={selected}
            aria-controls={`${ids}-panel-${m.mode}`}
            aria-labelledby={`${ids}-title-${m.mode}`}
            aria-describedby={`${ids}-hint-${m.mode}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(m.mode)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                move(i, 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                move(i, -1);
              }
            }}
          >
            <span className="send-mode__route" aria-hidden="true">
              <span className="send-mode__icon">
                <Icon name={m.from} size={20} />
              </span>
              <span className="send-mode__arrow">→</span>
              <span className="send-mode__icon">
                <Icon name={m.to} size={20} />
              </span>
            </span>
            <span id={`${ids}-title-${m.mode}`} className="send-mode__title">
              {t(m.title)}
            </span>
            <span id={`${ids}-hint-${m.mode}`} className="send-mode__hint">
              {t(m.hint)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ModePanel({ mode, ids, children }: { mode: Mode; ids: string; children: ReactNode }) {
  return (
    <motion.section
      id={`${ids}-panel-${mode}`}
      role="tabpanel"
      aria-labelledby={`${ids}-title-${mode}`}
      className="card send-panel"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={transition.base}
    >
      {children}
    </motion.section>
  );
}

/** How phone to phone works: this PC is the bridge, the sending phone picks the target. */
function RelayGuide({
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
  if (job.state === "cancelled" || job.state === "paused") return "warning";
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
    case "paused":
      return t("sendJobPaused");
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

function JobRow({
  job,
  onCancel,
  onPause,
  onResume,
}: {
  job: SendJob;
  onCancel: (jobId: string) => void;
  onPause: (jobId: string) => void;
  onResume: (jobId: string) => void;
}) {
  const { t } = useI18n();
  const fraction = job.size === 0 ? (job.fileState === "sending" ? 0 : 1) : job.sent / job.size;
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
      {isActive(job.state) && (
        <div className="send__actions">
          {job.state === "running" ? (
            <Button variant="ghost" size="sm" onClick={() => onPause(job.id)}>
              {t("pause")}
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => onResume(job.id)}>
              {t("resume")}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onCancel(job.id)}>
            {t("cancel")}
          </Button>
        </div>
      )}
    </motion.li>
  );
}

interface Staged {
  target: Target;
  name: string;
  items: Measured[];
}

/** What was picked, with sizes, waiting for Send. */
function StagedList({
  staged,
  onRemove,
  onSend,
  onClear,
}: {
  staged: Staged;
  onRemove: (path: string) => void;
  onSend: () => void;
  onClear: () => void;
}) {
  const { t } = useI18n();
  const total = staged.items.reduce((sum, i) => sum + i.size, 0);
  const title = t("sendStagedTitle", { name: staged.name });
  return (
    <section className="send__staged" aria-label={title}>
      <div className="send__staged-header">
        <span className="send__name">{title}</span>
        <span className="send__meta">
          {t("sendStagedTotal", { count: staged.items.length, size: formatBytes(total) })}
        </span>
      </div>
      <ul className="send__list">
        {staged.items.map((item) => (
          <li key={item.path} className="send__item">
            <div className="send__text">
              <span className="send__name">{item.name}</span>
              <span className="send__meta">
                <span>{formatBytes(item.size)}</span>
                {item.files > 1 && <span>{t("sendStagedFiles", { count: item.files })}</span>}
              </span>
            </div>
            <Tooltip text={t("sendStagedRemove", { name: item.name })}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("sendStagedRemove", { name: item.name })}
                onClick={() => onRemove(item.path)}
              >
                <Icon name="trash" size={16} />
              </Button>
            </Tooltip>
          </li>
        ))}
      </ul>
      <div className="send__staged-actions">
        <Button variant="ghost" onClick={onClear}>
          {t("sendStagedClear")}
        </Button>
        <Button onClick={onSend}>{t("sendStagedSend")}</Button>
      </div>
    </section>
  );
}
