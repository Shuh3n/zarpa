import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import logo from "../../logo-mark.svg";
import { Button, Card } from "../../ui";
import { transition } from "../../ui/motion";
import type { Address, ServerInfo } from "./serverInfo";
import "./ReceivePanel.css";

const KIND_LABEL: Record<Address["kind"], string> = {
  iphoneUsb: "iPhone · USB cable",
  network: "Wi-Fi / network",
};

interface ReceivePanelProps {
  info: ServerInfo | null;
  onCopy: (url: string) => Promise<void>;
  onOpenFolder: () => void;
}

/** Presentational: everything it shows comes from props. */
export function ReceivePanel({ info, onCopy, onOpenFolder }: ReceivePanelProps) {
  return (
    <main className="receive">
      <header className="receive__header">
        <img className="receive__logo" src={logo} alt="" />
        <div>
          <h1 className="receive__title">Zarpa</h1>
          <p className="receive__subtitle">
            {info?.error ? "Not receiving" : "Ready to receive files"}
          </p>
        </div>
      </header>

      {info?.error ? (
        <p className="receive__error" role="alert">
          {info.error}
        </p>
      ) : (
        <section className="receive__section">
          <h2 className="receive__label">On the phone or other PC, open:</h2>
          <ul className="receive__list">
            <AnimatePresence initial={false}>
              {info?.addresses.map((address) => (
                <AddressCard key={address.url} address={address} onCopy={onCopy} />
              ))}
            </AnimatePresence>
          </ul>
          {info && info.addresses.length === 0 && (
            <p className="receive__muted">
              No network found. Connect to Wi-Fi, a cable, or turn on the iPhone hotspot.
            </p>
          )}
          <p className="receive__muted">
            iPhone by cable: turn on Personal Hotspot and plug it in. Its 172.20.10.x address shows
            up here.
          </p>
        </section>
      )}

      {info && (
        <footer className="receive__footer">
          <span className="receive__muted">Saving to</span>
          <code className="receive__path">{info.dest}</code>
          <Button variant="ghost" onClick={onOpenFolder}>
            Open folder
          </Button>
        </footer>
      )}
    </main>
  );
}

function AddressCard({
  address,
  onCopy,
}: {
  address: Address;
  onCopy: ReceivePanelProps["onCopy"];
}) {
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
        subtitle={
          <span className={`address__kind address__kind--${address.kind}`}>
            {KIND_LABEL[address.kind]}
          </span>
        }
        actions={
          <Button onClick={copy} aria-label={`Copy ${address.url}`}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={copied ? "copied" : "copy"}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={transition.fast}
              >
                {copied ? "Copied" : "Copy"}
              </motion.span>
            </AnimatePresence>
          </Button>
        }
      />
    </motion.li>
  );
}
