import type { Translate } from "./I18n";

/** Mirrors the desktop `error::AppError`. */
export type AppError =
  | { kind: "portRange" }
  | { kind: "relativeFolder" }
  | { kind: "portBusy"; port: number; detail: string }
  | { kind: "folder"; path: string; detail: string }
  | { kind: "other"; detail: string };

/** A message for the user. Anything that is not an `AppError` is shown as it is. */
export function describeError(t: Translate, error: unknown): string {
  if (typeof error !== "object" || error === null || !("kind" in error)) return String(error);
  const e = error as AppError;
  switch (e.kind) {
    case "portRange":
      return t("errorPortRange");
    case "relativeFolder":
      return t("errorRelativeFolder");
    case "portBusy":
      return t("errorPortBusy", { port: e.port, detail: e.detail });
    case "folder":
      return t("errorFolder", { path: e.path, detail: e.detail });
    case "other":
      return t("errorOther", { detail: e.detail });
  }
}
