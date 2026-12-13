/**
 * Motion tokens for Motion (framer-motion). Same values as the CSS tokens in
 * design/tokens.css: change both together. Components never hardcode timings.
 */
export const duration = {
  fast: 0.15,
  base: 0.22,
  slow: 0.32,
} as const;

export const ease = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

export const transition = {
  fast: { duration: duration.fast, ease: ease.out },
  base: { duration: duration.base, ease: ease.out },
  slow: { duration: duration.slow, ease: ease.out },
} as const;
