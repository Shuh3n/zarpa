import { useEffect, useRef } from "react";

/** How long a PIN stays valid before it is replaced. */
export const PIN_PERIOD_MS = 30_000;

/**
 * While `active`, replaces the PIN `PIN_PERIOD_MS` after `issuedAt` (ms since epoch, when the
 * current PIN was issued). A new PIN brings a new `issuedAt`, which restarts the clock.
 */
export function usePinRotation(issuedAt: number | null, active: boolean, renew: () => void) {
  const renewRef = useRef(renew);
  useEffect(() => {
    renewRef.current = renew;
  }, [renew]);

  useEffect(() => {
    if (!active || issuedAt === null) return;
    const left = Math.max(0, issuedAt + PIN_PERIOD_MS - Date.now());
    const timer = setTimeout(() => renewRef.current(), left);
    return () => clearTimeout(timer);
  }, [active, issuedAt]);
}
