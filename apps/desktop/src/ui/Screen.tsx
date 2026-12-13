import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { transition } from "./motion";

/**
 * Animates screen changes: the old screen fades and slides out, then the new one comes in.
 * Give each screen a different `screenKey`.
 */
export function Screen({ screenKey, children }: { screenKey: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={screenKey}
        className="screen"
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -12 }}
        transition={transition.base}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
