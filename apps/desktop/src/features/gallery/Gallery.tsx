import { useState, type ReactNode } from "react";
import { Button, Card, Modal, ProgressBar, useToast, type ProgressStatus } from "../../ui";
import "./Gallery.css";

const STATUSES: ProgressStatus[] = ["active", "success", "warning", "error"];

/** Dev-only screen that shows every component and animated state of the design system. */
export function Gallery() {
  return (
    <main className="gallery">
      <h1 className="gallery__title">Design system</h1>
      <p className="gallery__lead">Every component and animated state. Dev builds only.</p>
      <ButtonsSection />
      <ProgressSection />
      <CardsSection />
      <ModalSection />
      <ToastSection />
      <ScrollSection />
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="gallery__section">
      <h2 className="gallery__label">{title}</h2>
      {children}
    </section>
  );
}

function ButtonsSection() {
  return (
    <Section title="Buttons · hover, press, focus">
      <div className="gallery__row">
        <Button>Primary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button size="sm">Small</Button>
        <Button disabled>Disabled</Button>
      </div>
    </Section>
  );
}

function ProgressSection() {
  const [value, setValue] = useState(0.35);
  return (
    <Section title="Progress · width animates, never jumps">
      <div className="gallery__stack">
        {STATUSES.map((status) => (
          <div key={status} className="gallery__progress">
            <span>{status}</span>
            <ProgressBar value={value} status={status} label={`${status} progress`} />
          </div>
        ))}
        <div className="gallery__row">
          <Button variant="ghost" size="sm" onClick={() => setValue((v) => Math.max(0, v - 0.2))}>
            −20%
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setValue((v) => Math.min(1, v + 0.2))}>
            +20%
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setValue(Math.random())}>
            Random
          </Button>
        </div>
      </div>
    </Section>
  );
}

function CardsSection() {
  return (
    <Section title="Cards · smooth expand and collapse">
      <div className="gallery__stack">
        <Card title="Static card" subtitle="Always open">
          Cards without `expandable` just show their body.
        </Card>
        <Card title="Expandable card" subtitle="Click the header" expandable>
          The body animates its height open and closed, and the chevron rotates.
        </Card>
        <Card
          title="Starts open"
          subtitle="With actions"
          expandable
          defaultExpanded
          actions={
            <Button variant="ghost" size="sm">
              Action
            </Button>
          }
        >
          Collapse it to see the closing animation.
        </Card>
      </div>
    </Section>
  );
}

function ModalSection() {
  const [open, setOpen] = useState(false);
  return (
    <Section title="Modal · animated open and close, Esc, focus trap">
      <div className="gallery__row">
        <Button onClick={() => setOpen(true)}>Open modal</Button>
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Pair this phone?"
        description="Enter the 6-digit PIN shown on the PC."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => setOpen(false)}>Pair</Button>
          </>
        }
      >
        <input className="gallery__input" aria-label="PIN" placeholder="123 456" />
      </Modal>
    </Section>
  );
}

function ToastSection() {
  const toast = useToast();
  return (
    <Section title="Toasts · slide in, auto-dismiss, slide out">
      <div className="gallery__row">
        <Button variant="ghost" onClick={() => toast({ title: "Phone connected", tone: "info" })}>
          Info
        </Button>
        <Button
          variant="ghost"
          onClick={() =>
            toast({ title: "Saved clip.mov", description: "1.2 GB in 48 s", tone: "success" })
          }
        >
          Success
        </Button>
        <Button
          variant="ghost"
          onClick={() => toast({ title: "Connection lost, retrying…", tone: "warning" })}
        >
          Warning
        </Button>
        <Button variant="ghost" onClick={() => toast({ title: "Disk is full", tone: "error" })}>
          Error
        </Button>
      </div>
    </Section>
  );
}

function ScrollSection() {
  return (
    <Section title="Scroll · styled scrollbar">
      <div className="gallery__scroll" tabIndex={0} aria-label="Scrollable sample">
        {Array.from({ length: 30 }, (_, i) => (
          <div key={i} className="gallery__scroll-row">
            IMG_{String(4100 + i).padStart(4, "0")}.HEIC
          </div>
        ))}
      </div>
    </Section>
  );
}
