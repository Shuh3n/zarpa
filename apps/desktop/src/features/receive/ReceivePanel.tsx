import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { describeError } from "../../i18n/errors";
import { useI18n } from "../../i18n/I18n";
import type { MessageKey } from "../../i18n/messages";
import { formatBytes } from "../../lib/format";
import { isMac } from "../../lib/platform";
import { Button, Card, Modal, ProgressBar, ScreenHeader, Tooltip } from "../../ui";
import { Icon, fileIcon, type IconName } from "../../ui/Icon";
import { transition } from "../../ui/motion";
import type { Address, AddressKind, ServerInfo } from "./serverInfo";
import { PIN_PERIOD_MS } from "./pinRotation";
import type { IncomingRequest } from "./incomingRequests";
import { connectionState, type ConnectionState, type Sender, type Transfer } from "./transfers";
import "./ReceivePanel.css";

const STATE_LABEL: Record<ConnectionState, MessageKey> = {
  receiving: "stateReceiving",
  paused: "statePaused",
  noSignal: "stateNoSignal",
  disconnected: "stateDisconnected",
  cancelled: "stateCancelled",
  done: "stateDone",
};

const KIND_LABEL: Record<AddressKind, MessageKey> = {
  iphoneUsb: "kindIphoneUsb",
  androidUsb: "kindAndroidUsb",
  iphoneWifi: "kindIphoneWifi",
  network: "kindNetwork",
};

export interface ReceivePanelProps {
  info: ServerInfo | null;
  transfers: Transfer[];
  /** Devices waiting for the user's OK before they send. */
  requests?: IncomingRequest[];
  /** Ids of the paired devices with the Zarpa page open. */
  online?: ReadonlySet<string>;
  /** Current time (ms since epoch), to tell a stalled transfer. */
  now?: number;
  /** Stops an incoming file. */
  onCancel?: (transfer: Transfer) => void;
  /** Unpairs the sending device and stops everything it sends. */
  onDisconnect?: (device: Sender) => void;
  /** Says no to a device waiting for the user's OK. */
  onDecline?: (id: string) => void;
  onCopy: (url: string) => Promise<void>;
  onOpenFolder: () => void;
  onShowFile: (path: string) => void;
  onClearFinished: () => void;
  /** PIN a new device must type, or null when no PIN is required. */
  pin: string | null;
  /** When the PIN was issued (ms since epoch), or null when it does not rotate. */
  pinIssuedAt: number | null;
  onRenewPin: () => void;
  /** Turns receiving off. */
  onStop: () => void;
  /** Back to the home screen; receiving stays on. */
  onBack: () => void;
  /** SVG markup of a QR code for `url`. */
  qrSvg: (url: string) => Promise<string>;
}

/** Presentational: everything it shows comes from props. */
export function ReceivePanel({
  info,
  transfers,
  requests = [],
  online = NO_ONE,
  now = 0,
  onCancel,
  onDisconnect,
  onDecline,
  onCopy,
  onOpenFolder,
  onShowFile,
  onClearFinished,
  pin,
  pinIssuedAt,
  onRenewPin,
  onStop,
  onBack,
  qrSvg,
}: ReceivePanelProps) {
  const { t } = useI18n();
  const [chosenUrl, setChosenUrl] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const addresses = info?.addresses ?? [];
  const [main, ...others] = addresses;
  const qrUrl = addresses.find((a) => a.url === chosenUrl)?.url ?? main?.url ?? null;

  // Incoming shows only once a transfer starts. Then progress matters most: it moves to the
  // top and the connection details fold away (one click to reopen them for another device).
  const receiving = transfers.length > 0 || requests.length > 0;
  const anyFinished = transfers.some((t) => t.status !== "active");

  const connection = (
    <div className="receive__connect">
      {qrUrl && <QrCode url={qrUrl} qrSvg={qrSvg} />}
      <div className="receive__addresses">
        {pin && <PinBadge pin={pin} issuedAt={pinIssuedAt} onRenew={onRenewPin} />}
        {main ? (
          <MainAddress
            address={main}
            showingQr={main.url === qrUrl}
            onCopy={onCopy}
            onShowQr={() => setChosenUrl(main.url)}
          />
        ) : (
          info && <p className="receive__muted">{t("noNetwork")}</p>
        )}
        {others.length > 0 && (
          <OtherAddresses
            addresses={others}
            qrUrl={qrUrl}
            onCopy={onCopy}
            onShowQr={setChosenUrl}
          />
        )}
        <div>
          <button type="button" className="receive__link" onClick={() => setHelpOpen(true)}>
            {t("cantConnect")}
          </button>
        </div>
      </div>
    </div>
  );

  const incoming = (
    <section className="receive__section" aria-labelledby="incoming-heading">
      <div className="receive__section-head">
        <h2 id="incoming-heading" className="receive__label">
          {t("incoming")}
        </h2>
        <Button variant="ghost" size="sm" disabled={!anyFinished} onClick={onClearFinished}>
          {t("clearFinished")}
        </Button>
      </div>
      <ul className="receive__list">
        <AnimatePresence initial={false}>
          {requests.map((request) => (
            <PendingRow key={`request:${request.id}`} request={request} onDecline={onDecline} />
          ))}
          {transfers.map((transfer) => (
            <TransferRow
              key={transfer.key}
              transfer={transfer}
              state={connectionState(transfer, online, now)}
              onShowFile={onShowFile}
              onCancel={onCancel}
              onDisconnect={onDisconnect}
            />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );

  return (
    <main className="receive">
      <ScreenHeader
        tone={info?.error ? "danger" : "receive"}
        icon="receive"
        live={!info?.error}
        title={info?.error ? t("receiveNotReceiving") : t("receiveReady")}
        subtitle={info?.error ? undefined : t("receiveReadyHint")}
        onBack={onBack}
        actions={
          <Button variant="ghost" size="sm" onClick={onStop}>
            <Icon name="power" size={16} />
            {t("stopReceiving")}
          </Button>
        }
      />

      {info?.error && (
        <p className="receive__error" role="alert">
          {describeError(t, info.error)}
        </p>
      )}

      <LayoutGroup>
        {receiving && (
          <motion.div key="incoming" layout transition={transition.slow}>
            {incoming}
          </motion.div>
        )}
        {!info?.error &&
          (receiving ? (
            <motion.div key="connect" layout transition={transition.slow}>
              <Card title={t("connectAnother")} subtitle={t("connectAnotherHint")} expandable>
                {connection}
              </Card>
            </motion.div>
          ) : (
            <motion.div key="connect" layout transition={transition.slow}>
              {connection}
            </motion.div>
          ))}
      </LayoutGroup>

      {info && (
        <footer className="receive__footer">
          <Icon name="folder" size={18} className="receive__footer-icon" />
          <span className="receive__muted">{t("savingTo")}</span>
          <code className="receive__path">{info.dest}</code>
          <Button variant="ghost" size="sm" onClick={onOpenFolder}>
            {t("openFolder")}
          </Button>
        </footer>
      )}

      <FirewallHelp open={helpOpen} port={info?.port} onClose={() => setHelpOpen(false)} />
    </main>
  );
}

function MainAddress({
  address,
  showingQr,
  onCopy,
  onShowQr,
}: {
  address: Address;
  showingQr: boolean;
  onCopy: ReceivePanelProps["onCopy"];
  onShowQr: () => void;
}) {
  const { t } = useI18n();
  return (
    <section className="main-address" aria-labelledby="main-address-heading">
      <h2 id="main-address-heading" className="receive__label">
        {t("receiveOpenOn")}
      </h2>
      <div className="main-address__row">
        <div className="main-address__text">
          <code className="main-address__url">{address.url}</code>
          <span className={`address__kind address__kind--${address.kind}`}>
            {t(KIND_LABEL[address.kind])}
          </span>
        </div>
        <div className="main-address__actions">
          {!showingQr && (
            <IconButton icon="qr" label={t("qrAria", { url: address.url })} onClick={onShowQr} />
          )}
          <CopyButton url={address.url} onCopy={onCopy} />
        </div>
      </div>
    </section>
  );
}

function OtherAddresses({
  addresses,
  qrUrl,
  onCopy,
  onShowQr,
}: {
  addresses: Address[];
  qrUrl: string | null;
  onCopy: ReceivePanelProps["onCopy"];
  onShowQr: (url: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <div className="others">
      <button
        type="button"
        className="others__toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
      >
        {t("otherAddresses", { count: addresses.length })}
        <motion.span
          className="others__chevron"
          animate={{ rotate: open ? 180 : 0 }}
          transition={transition.base}
        >
          <Icon name="chevronDown" size={16} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={listId}
            key="list"
            className="others__body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={transition.base}
          >
            <ul className="others__list">
              {addresses.map((address) => (
                <li key={address.url} className="others__item">
                  <code className="others__url">{address.url}</code>
                  <span className={`address__kind address__kind--${address.kind}`}>
                    {t(KIND_LABEL[address.kind])}
                  </span>
                  <span className="others__actions">
                    <IconButton
                      icon="qr"
                      label={t("qrAria", { url: address.url })}
                      disabled={address.url === qrUrl}
                      onClick={() => onShowQr(address.url)}
                    />
                    <CopyButton url={address.url} onCopy={onCopy} compact />
                  </span>
                </li>
              ))}
            </ul>
            <p className="receive__muted others__hint">{t("iphoneHint")}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function IconButton({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip text={label}>
      <button
        type="button"
        className="icon-btn"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon name={icon} size={18} />
      </button>
    </Tooltip>
  );
}

function CopyButton({
  url,
  onCopy,
  compact = false,
}: {
  url: string;
  onCopy: ReceivePanelProps["onCopy"];
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await onCopy(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <Button
      variant={compact ? "ghost" : "primary"}
      size="sm"
      onClick={() => void copy()}
      aria-label={t("copyAria", { url })}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={copied ? "copied" : "copy"}
          className="copy-btn__label"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={transition.fast}
        >
          <Icon name={copied ? "check" : "copy"} size={15} />
          {copied ? t("copied") : t("copy")}
        </motion.span>
      </AnimatePresence>
    </Button>
  );
}

const RING_RADIUS = 15;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export function PinBadge({
  pin,
  issuedAt,
  onRenew,
}: {
  pin: string;
  issuedAt: number | null;
  onRenew: () => void;
}) {
  const { t } = useI18n();
  const now = useNow(issuedAt !== null);
  const elapsed = issuedAt === null ? 0 : Math.min(PIN_PERIOD_MS, Math.max(0, now - issuedAt));
  const left = Math.ceil((PIN_PERIOD_MS - elapsed) / 1000);
  return (
    <section className="pin" aria-labelledby="pin-heading">
      {issuedAt !== null && (
        <div className="pin__ring" role="timer" aria-label={t("pinCountdown", { seconds: left })}>
          <PinRing key={issuedAt} issuedAt={issuedAt} />
          <span className="pin__seconds" aria-hidden="true">
            {left}
          </span>
        </div>
      )}
      <div className="pin__text">
        <h3 id="pin-heading" className="pin__label">
          {t("pinTitle")}
        </h3>
        <AnimatePresence mode="wait" initial={false}>
          <motion.output
            key={pin}
            className="pin__code"
            initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
            transition={transition.base}
          >
            {`${pin.slice(0, 3)} ${pin.slice(3)}`}
          </motion.output>
        </AnimatePresence>
        <p className="pin__hint">{t("pinHint")}</p>
      </div>
      <IconButton icon="refresh" label={t("newPin")} onClick={onRenew} />
    </section>
  );
}

/**
 * The draining ring. The CSS animation runs on its own for the PIN's whole life; its start
 * offset is read once when the ring mounts (one ring per PIN), so the second-by-second label
 * never nudges it.
 */
function PinRing({ issuedAt }: { issuedAt: number }) {
  const [elapsed] = useState(() => Math.min(PIN_PERIOD_MS, Math.max(0, Date.now() - issuedAt)));
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <circle className="pin__ring-track" cx="18" cy="18" r={RING_RADIUS} />
      <circle
        className="pin__ring-fill"
        cx="18"
        cy="18"
        r={RING_RADIUS}
        strokeDasharray={RING_LENGTH}
        style={{
          animationDuration: `${PIN_PERIOD_MS}ms`,
          animationDelay: `-${elapsed}ms`,
        }}
      />
    </svg>
  );
}

/** The current time, refreshed every second while `ticking`. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

export function QrCode({ url, qrSvg }: { url: string; qrSvg: ReceivePanelProps["qrSvg"] }) {
  const { t } = useI18n();
  const [svg, setSvg] = useState<{ url: string; markup: string } | null>(null);

  useEffect(() => {
    let active = true;
    qrSvg(url)
      .then((markup) => {
        if (active) setSvg({ url, markup });
      })
      .catch((err: unknown) => console.warn("QR code failed", err));
    return () => {
      active = false;
    };
  }, [url, qrSvg]);

  return (
    <div className="qr">
      <AnimatePresence mode="wait" initial={false}>
        {svg && (
          <motion.img
            key={svg.url}
            className="qr__image"
            src={`data:image/svg+xml;utf8,${encodeURIComponent(svg.markup)}`}
            alt={t("qrAlt", { url: svg.url })}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={transition.base}
          />
        )}
      </AnimatePresence>
      <span className="qr__caption">{t("scanHint")}</span>
    </div>
  );
}

const NO_ONE: ReadonlySet<string> = new Set();

const PROGRESS_STATUS = {
  receiving: "active",
  paused: "warning",
  noSignal: "warning",
  disconnected: "warning",
  cancelled: "error",
  done: "success",
} as const;

/** Who sends a row, and how that connection is doing. */
function RowStatus({ from, state }: { from?: string; state: MessageKey }) {
  const { t } = useI18n();
  return (
    <div className="transfer__status">
      {from && <span className="transfer__from">{t("incomingFrom", { name: from })}</span>}
      <span className="transfer__state">{t(state)}</span>
    </div>
  );
}

function PendingRow({
  request,
  onDecline,
}: {
  request: IncomingRequest;
  onDecline: ReceivePanelProps["onDecline"];
}) {
  const { t } = useI18n();
  return (
    <motion.li
      layout
      className="transfer transfer--pending"
      data-state="pending"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={transition.base}
    >
      <div className="transfer__top">
        <Icon
          name={request.file ? fileIcon(request.file) : "devices"}
          size={18}
          className="transfer__icon"
        />
        <span className="transfer__name">{request.file || t("connectRow")}</span>
        {request.file && <span className="transfer__size">{formatBytes(request.size)}</span>}
        {onDecline && (
          <Button variant="ghost" size="sm" onClick={() => onDecline(request.id)}>
            {t("decline")}
          </Button>
        )}
      </div>
      <RowStatus from={request.from} state="statePending" />
    </motion.li>
  );
}

function TransferRow({
  transfer,
  state,
  onShowFile,
  onCancel,
  onDisconnect,
}: {
  transfer: Transfer;
  state: ConnectionState;
  onShowFile: ReceivePanelProps["onShowFile"];
  onCancel: ReceivePanelProps["onCancel"];
  onDisconnect: ReceivePanelProps["onDisconnect"];
}) {
  const { t } = useI18n();
  const done = transfer.status === "done";
  const active = transfer.status === "active";
  const from = transfer.from;
  const fraction = transfer.size === 0 ? 1 : transfer.received / transfer.size;
  return (
    <motion.li
      layout
      className="transfer"
      data-state={state}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={transition.base}
    >
      <div className="transfer__top">
        <Icon name={fileIcon(transfer.name)} size={18} className="transfer__icon" />
        <span className="transfer__name">{transfer.name}</span>
        <span className="transfer__size">
          {done
            ? formatBytes(transfer.size)
            : `${formatBytes(transfer.received)} / ${formatBytes(transfer.size)}`}
        </span>
        {done && transfer.path && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onShowFile(transfer.path!)}
            aria-label={t("showInFolder", { name: transfer.name })}
          >
            {t("show")}
          </Button>
        )}
        {active && onCancel && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onCancel(transfer)}
            aria-label={t("cancelTransferLabel", { name: transfer.name })}
          >
            {t("cancel")}
          </Button>
        )}
        {active && from && onDisconnect && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDisconnect(from)}
            aria-label={t("disconnectDeviceLabel", { name: from.name })}
          >
            {t("disconnectDevice")}
          </Button>
        )}
      </div>
      <ProgressBar value={fraction} status={PROGRESS_STATUS[state]} label={transfer.name} />
      <RowStatus from={from?.name} state={STATE_LABEL[state]} />
    </motion.li>
  );
}

function FirewallHelp({
  open,
  port,
  onClose,
}: {
  open: boolean;
  port: number | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("cantConnect")}
      footer={<Button onClick={onClose}>{t("gotIt")}</Button>}
    >
      <ol className="help-steps">
        <li>{t("helpSameNetwork")}</li>
        <li>{t(isMac() ? "helpMacLocalNetwork" : "helpPrivate")}</li>
        <li>{t(isMac() ? "helpMacFirewall" : "helpFirewall")}</li>
        <li>{t("helpAddress", { port: port ?? 8000 })}</li>
      </ol>
    </Modal>
  );
}
