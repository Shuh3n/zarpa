import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useState } from "react";
import { describeError } from "../../i18n/errors";
import { useI18n } from "../../i18n/I18n";
import type { MessageKey } from "../../i18n/messages";
import { formatBytes } from "../../lib/format";
import logo from "../../logo-mark.svg";
import { Button, Card, Modal, ProgressBar } from "../../ui";
import { transition } from "../../ui/motion";
import type { Address, AddressKind, ServerInfo } from "./serverInfo";
import type { Transfer } from "./transfers";
import "./ReceivePanel.css";

const KIND_LABEL: Record<AddressKind, MessageKey> = {
  iphoneUsb: "kindIphoneUsb",
  network: "kindNetwork",
};

const KIND_ORDER: AddressKind[] = ["iphoneUsb", "network"];

export interface ReceivePanelProps {
  info: ServerInfo | null;
  transfers: Transfer[];
  onCopy: (url: string) => Promise<void>;
  onOpenFolder: () => void;
  onShowFile: (path: string) => void;
  onClearFinished: () => void;
  /** PIN a new device must type, or null when no PIN is required. */
  pin: string | null;
  onRenewPin: () => void;
  /** SVG markup of a QR code for `url`. */
  qrSvg: (url: string) => Promise<string>;
}

/** Presentational: everything it shows comes from props. */
export function ReceivePanel({
  info,
  transfers,
  onCopy,
  onOpenFolder,
  onShowFile,
  onClearFinished,
  pin,
  onRenewPin,
  qrSvg,
}: ReceivePanelProps) {
  const { t } = useI18n();
  const [chosenUrl, setChosenUrl] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const addresses = info?.addresses ?? [];
  const qrUrl = addresses.find((a) => a.url === chosenUrl)?.url ?? addresses[0]?.url ?? null;

  // While files arrive, progress matters most: it moves to the top and the connection
  // details fold away (one click to reopen them for another device).
  const receiving = transfers.length > 0;
  const anyFinished = transfers.some((t) => t.status === "done");

  const connection = (
    <div className="receive__connect">
      {qrUrl && <QrCode url={qrUrl} qrSvg={qrSvg} />}
      <div className="receive__addresses">
        <h2 className="receive__label">{t("receiveOpenOn")}</h2>
        {KIND_ORDER.map((kind) => {
          const group = addresses.filter((a) => a.kind === kind);
          if (group.length === 0) return null;
          const headingId = `kind-${kind}`;
          return (
            <section key={kind} className="receive__group" aria-labelledby={headingId}>
              <h3 id={headingId} className={`address__kind address__kind--${kind}`}>
                {t(KIND_LABEL[kind])}
              </h3>
              <ul className="receive__list">
                <AnimatePresence initial={false}>
                  {group.map((address) => (
                    <AddressCard
                      key={address.url}
                      address={address}
                      showingQr={address.url === qrUrl}
                      onCopy={onCopy}
                      onShowQr={() => setChosenUrl(address.url)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          );
        })}
        {info && addresses.length === 0 && <p className="receive__muted">{t("noNetwork")}</p>}
        <p className="receive__muted">{t("iphoneHint")}</p>
        {pin && <PinBadge pin={pin} onRenew={onRenewPin} />}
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
        {receiving && (
          <Button variant="ghost" size="sm" disabled={!anyFinished} onClick={onClearFinished}>
            {t("clearFinished")}
          </Button>
        )}
      </div>
      {transfers.length === 0 ? (
        <p className="receive__muted">{t("nothingIncoming")}</p>
      ) : (
        <ul className="receive__list">
          <AnimatePresence initial={false}>
            {transfers.map((transfer) => (
              <TransferRow key={transfer.key} transfer={transfer} onShowFile={onShowFile} />
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );

  return (
    <main className="receive">
      <header className="receive__header">
        <img className="receive__logo" src={logo} alt="" />
        <div>
          <h1 className="receive__title">Zarpa</h1>
          <p className="receive__subtitle">
            {info?.error ? t("receiveNotReceiving") : t("receiveReady")}
          </p>
        </div>
      </header>

      {info?.error && (
        <p className="receive__error" role="alert">
          {describeError(t, info.error)}
        </p>
      )}

      <LayoutGroup>
        {receiving ? (
          <>
            <motion.div key="incoming" layout transition={transition.slow}>
              {incoming}
            </motion.div>
            {!info?.error && (
              <motion.div key="connect" layout transition={transition.slow}>
                <Card title={t("connectAnother")} subtitle={t("connectAnotherHint")} expandable>
                  {connection}
                </Card>
              </motion.div>
            )}
          </>
        ) : (
          <>
            {!info?.error && (
              <motion.div key="connect" layout transition={transition.slow}>
                {connection}
              </motion.div>
            )}
            <motion.div key="incoming" layout transition={transition.slow}>
              {incoming}
            </motion.div>
          </>
        )}
      </LayoutGroup>

      {info && (
        <footer className="receive__footer">
          <span className="receive__muted">{t("savingTo")}</span>
          <code className="receive__path">{info.dest}</code>
          <Button variant="ghost" onClick={onOpenFolder}>
            {t("openFolder")}
          </Button>
        </footer>
      )}

      <FirewallHelp open={helpOpen} port={info?.port} onClose={() => setHelpOpen(false)} />
    </main>
  );
}

function PinBadge({ pin, onRenew }: { pin: string; onRenew: () => void }) {
  const { t } = useI18n();
  return (
    <section className="pin" aria-labelledby="pin-heading">
      <div>
        <h3 id="pin-heading" className="pin__label">
          {t("pinTitle")}
        </h3>
        <AnimatePresence mode="wait" initial={false}>
          <motion.output
            key={pin}
            className="pin__code"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={transition.base}
          >
            {`${pin.slice(0, 3)} ${pin.slice(3)}`}
          </motion.output>
        </AnimatePresence>
        <p className="pin__hint">{t("pinHint")}</p>
      </div>
      <Button variant="ghost" size="sm" onClick={onRenew}>
        {t("newPin")}
      </Button>
    </section>
  );
}

function QrCode({ url, qrSvg }: { url: string; qrSvg: ReceivePanelProps["qrSvg"] }) {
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

function AddressCard({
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
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await onCopy(address.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <motion.li
      layout
      className="address"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={transition.base}
    >
      <Card
        title={<code className="address__url">{address.url}</code>}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={showingQr}
              onClick={onShowQr}
              aria-label={t("qrAria", { url: address.url })}
            >
              {t("qrButton")}
            </Button>
            <Button onClick={copy} aria-label={t("copyAria", { url: address.url })}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={copied ? "copied" : "copy"}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={transition.fast}
                >
                  {copied ? t("copied") : t("copy")}
                </motion.span>
              </AnimatePresence>
            </Button>
          </>
        }
      />
    </motion.li>
  );
}

function TransferRow({
  transfer,
  onShowFile,
}: {
  transfer: Transfer;
  onShowFile: ReceivePanelProps["onShowFile"];
}) {
  const { t } = useI18n();
  const done = transfer.status === "done";
  const fraction = transfer.size === 0 ? 1 : transfer.received / transfer.size;
  return (
    <motion.li
      layout
      className="transfer"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={transition.base}
    >
      <div className="transfer__top">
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
      </div>
      <ProgressBar value={fraction} status={done ? "success" : "active"} label={transfer.name} />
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
        <li>{t("helpPrivate")}</li>
        <li>{t("helpFirewall")}</li>
        <li>{t("helpAddress", { port: port ?? 8000 })}</li>
      </ol>
    </Modal>
  );
}
