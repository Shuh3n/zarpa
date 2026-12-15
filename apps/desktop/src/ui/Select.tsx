import { AnimatePresence, motion } from "motion/react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { transition } from "./motion";

export interface SelectOption<V extends string> {
  value: V;
  label: string;
}

export interface SelectProps<V extends string> {
  /** Accessible name of the control. */
  label: string;
  value: V;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  className?: string;
}

/** Gap between the trigger and the list, and the room the list wants below before it flips up. */
const GAP = 6;
const MIN_ROOM = 180;

/**
 * A styled single-choice dropdown (ARIA select-only combobox). Opens with click, Enter, Space or
 * the arrow keys; arrows move, Enter or Space pick, Escape and Tab close. The list is drawn in a
 * portal with fixed position, so cards with `overflow: hidden` never clip it.
 */
export function Select<V extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: SelectProps<V>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState<CSSProperties>({});
  const listId = useId();
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIndex];

  // A click anywhere else closes the list.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!root.current?.contains(target) && !list.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Keeps the list under (or above, near the bottom edge) the trigger while it is open.
  useLayoutEffect(() => {
    if (!open) return;
    const follow = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom >= MIN_ROOM;
      setPlace({
        left: r.left,
        width: r.width,
        ...(below
          ? { top: r.bottom + GAP, transformOrigin: "top center" }
          : { bottom: window.innerHeight - r.top + GAP, transformOrigin: "bottom center" }),
      });
    };
    follow();
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => {
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
    };
  }, [open]);

  const show = () => {
    setActive(selectedIndex);
    setOpen(true);
  };

  const pick = (index: number) => {
    const option = options[index];
    setOpen(false);
    trigger.current?.focus();
    if (option && option.value !== value) onChange(option.value);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(last);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        pick(active);
        break;
      case "Escape":
        e.preventDefault();
        setOpen(false);
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  };

  const optionId = (index: number) => `${listId}-${index}`;

  return (
    <div ref={root} className={className ? `select ${className}` : "select"}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className="select__trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="select__value">{selected?.label}</span>
        <motion.span
          className="select__chevron"
          animate={{ rotate: open ? 180 : 0 }}
          transition={transition.base}
        >
          <Icon name="chevronDown" size={16} />
        </motion.span>
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.ul
              ref={list}
              style={place}
              id={listId}
              role="listbox"
              aria-label={label}
              className="select__list"
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={transition.fast}
            >
              {options.map((option, index) => {
                const isSelected = option.value === value;
                return (
                  <li
                    key={option.value}
                    id={optionId(index)}
                    role="option"
                    aria-selected={isSelected}
                    className={`select__option${index === active ? " select__option--active" : ""}`}
                    onPointerEnter={() => setActive(index)}
                    onClick={() => pick(index)}
                  >
                    <span>{option.label}</span>
                    {isSelected && <Icon name="check" size={16} className="select__check" />}
                  </li>
                );
              })}
            </motion.ul>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
