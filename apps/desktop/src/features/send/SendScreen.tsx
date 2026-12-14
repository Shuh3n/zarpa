import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useI18n, type Translate } from "../../i18n/I18n";
import { formatBytes } from "../../lib/format";
import { Button, Card, Modal, ProgressBar, ScreenHeader, type ProgressStatus } from "../../ui";
import { transition } from "../../ui/motion";
import {
  failureText,
  parseAddress,
  toFailure,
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
  /** Back to the home screen. */
  onBack: () => void;
}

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
  onBack,
}: SendScreenProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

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

          <div className="send__actions">
            <Button disabled={!target} onClick={() => void pick(onPickFiles)}>
              {t("sendChooseFiles")}
            </Button>
            <Button variant="ghost" disabled={!target} onClick={() => void pick(onPickFolder)}>
              {t("sendChooseFolder")}
            </Button>
            {!target && !addressInvalid && <span className="send__note">{t("sendNoTarget")}</span>}
          </div>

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
          <div className="send__actions">
            <Button variant="ghost" onClick={onOutboxAdd}>
              {t("sendPhonesAdd")}
            </Button>
          </div>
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

      <PinModal
        pending={pending}
        onClose={() => setPending(null)}
        onPair={onPair}
        onPaired={(request) => start(request)}
      />
    </main>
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
    if (!pending || pin.trim() === "" || busy) return;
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
          <Button disabled={pin.trim() === "" || busy} onClick={() => void submit()}>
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
        <label className="send__field">
          <span className="send__label">{t("sendPinLabel")}</span>
          <input
            className="setting__input send__input"
            value={pin}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={error !== null}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="setting__hint">
            {failureText(t, error)}
          </p>
        )}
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
