import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { describeError } from "./errors";
import { I18nProvider, resolveLang, translate, useI18n } from "./I18n";
import { en, es } from "./messages";

describe("resolveLang", () => {
  it("follows the system language unless one is chosen", () => {
    expect(resolveLang("system", "es-MX")).toBe("es");
    expect(resolveLang("system", "en-US")).toBe("en");
    expect(resolveLang("system", "fr-FR")).toBe("en");
    expect(resolveLang("en", "es-ES")).toBe("en");
    expect(resolveLang("es", "en-US")).toBe("es");
  });
});

describe("translate", () => {
  it("fills in placeholders", () => {
    expect(translate("es", "copyAria", { url: "http://x" })).toBe("Copiar http://x");
    expect(translate("en", "copyAria", { url: "http://x" })).toBe("Copy http://x");
  });
});

describe("messages", () => {
  it("has a Spanish text with the same placeholders for every English text", () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(es[key].trim(), key).not.toBe("");
      expect(placeholders(es[key]), key).toEqual(placeholders(en[key]));
    }
  });
});

describe("describeError", () => {
  it("words each error in the chosen language", () => {
    const t =
      (lang: "en" | "es") => (key: keyof typeof en, vars?: Record<string, string | number>) =>
        translate(lang, key, vars);
    const busy = { kind: "portBusy", port: 8000, detail: "os error 10048" } as const;
    expect(describeError(t("es"), busy)).toBe(
      "El puerto 8000 no está disponible (os error 10048).",
    );
    expect(describeError(t("en"), busy)).toBe("Port 8000 is not available (os error 10048).");
    expect(describeError(t("es"), { kind: "portRange" })).toBe("Usa un puerto entre 1024 y 65535.");
  });
});

function Probe() {
  const { t, pref, setPref } = useI18n();
  return (
    <>
      <p>{t("navSettings")}</p>
      <p>pref:{pref}</p>
      <button onClick={() => setPref("es")}>es</button>
    </>
  );
}

describe("I18nProvider", () => {
  beforeEach(() => localStorage.clear());

  it("switches at once and remembers the choice", async () => {
    const { unmount } = render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText("Settings")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "es" }));
    expect(screen.getByText("Ajustes")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("es");
    unmount();

    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText("Ajustes")).toBeInTheDocument();
    expect(screen.getByText("pref:es")).toBeInTheDocument();
  });

  it("works in English without a provider", () => {
    render(<Probe />);
    expect(screen.getByText("Settings")).toBeInTheDocument();
  });
});
