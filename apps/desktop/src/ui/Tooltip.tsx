import { AnimatePresence, motion } from "motion/react";
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { transition } from "./motion";

export const TOOLTIP_DELAY_MS = 400;
/** Space between the element and its tooltip, and between the tooltip and the window edge. */
const GAP = 8;
/** How close to the tooltip's corners the arrow may get. */
const ARROW_INSET = 10;

interface AnchorProps {
  ref?: Ref<HTMLElement>;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

export interface TooltipProps {
  text: string;
  /** One element that takes a ref, such as a button. It is not wrapped. */
  children: ReactElement<AnchorProps>;
}

interface Place {
  left: number;
  top: number;
  arrow: number;
  side: "top" | "bottom";
}

function assignRef(ref: Ref<HTMLElement> | undefined, node: HTMLElement | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) ref.current = node;
}

/** A short hint on hover or keyboard focus, drawn above everything else. */
export function Tooltip({ text, children }: TooltipProps) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const childRef = children.props.ref;

  // Keep the child's own ref working.
  const ref = useCallback(
    (node: HTMLElement | null) => {
      setAnchor(node);
      assignRef(childRef, node);
    },
    [childRef],
  );

  // Native listeners leave the child's handlers alone, and pointer events (unlike React's mouse
  // events) also arrive from a disabled button.
  useEffect(() => {
    if (!anchor) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      setOpen(false);
    };
    const enter = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setOpen(true), TOOLTIP_DELAY_MS);
    };
    const focus = () => {
      if (!anchor.matches(":focus-visible")) return;
      clearTimeout(timer);
      setOpen(true);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    const events = [
      ["pointerenter", enter],
      ["pointerleave", hide],
      ["focus", focus],
      ["blur", hide],
      ["click", hide],
    ] as const;
    for (const [type, listener] of events) anchor.addEventListener(type, listener);
    document.addEventListener("keydown", keyDown, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      clearTimeout(timer);
      for (const [type, listener] of events) anchor.removeEventListener(type, listener);
      document.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor]);

  // A tooltip that repeats the accessible name would only be read twice.
  const repeatsName = children.props["aria-label"] === text;
  const described = [children.props["aria-describedby"], open && !repeatsName && id]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      {cloneElement(children, { ref, "aria-describedby": described || undefined })}
      {createPortal(
        <AnimatePresence>
          {open && anchor && (
            <Bubble key="tooltip" id={id} text={text} anchor={anchor} hidden={repeatsName} />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

function Bubble({
  id,
  text,
  anchor,
  hidden,
}: {
  id: string;
  text: string;
  anchor: HTMLElement;
  hidden: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);

  useLayoutEffect(() => {
    if (!box.current) return;
    // Offset sizes ignore the entry animation's transform.
    const { offsetWidth: width, offsetHeight: height } = box.current;
    setPlace(placeTooltip(anchor.getBoundingClientRect(), width, height));
  }, [anchor, text]);

  const side = place?.side ?? "top";
  return (
    <div
      ref={box}
      className="tooltip-anchor"
      style={{ left: place?.left ?? 0, top: place?.top ?? 0 }}
    >
      <motion.div
        id={id}
        role={hidden ? undefined : "tooltip"}
        aria-hidden={hidden || undefined}
        className={`tooltip tooltip--${side}`}
        initial={{ opacity: 0, y: side === "top" ? 4 : -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={transition.fast}
      >
        {text}
        <span className="tooltip__arrow" style={{ left: place?.arrow }} />
      </motion.div>
    </div>
  );
}

/** Above the element, below when there is no room, always inside the window. */
export function placeTooltip(anchor: DOMRect, width: number, height: number): Place {
  const above = anchor.top - GAP - height;
  const side = above >= GAP ? "top" : "bottom";
  const center = anchor.left + anchor.width / 2;
  const maxLeft = document.documentElement.clientWidth - width - GAP;
  const left = Math.max(GAP, Math.min(center - width / 2, maxLeft));
  const arrow = Math.max(ARROW_INSET, Math.min(center - left, width - ARROW_INSET));
  return { left, top: side === "top" ? above : anchor.bottom + GAP, arrow, side };
}
