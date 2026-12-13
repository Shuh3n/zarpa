import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { en, es, type MessageKey } from "./messages";

export type Lang = "en" | "es";
export type LangPref = "system" | Lang;
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

const MESSAGES = { en, es } as const;
const STORAGE_KEY = "zarpa.language";

/** "system" follows the OS language: Spanish for any `es-*`, English otherwise. */
export function resolveLang(pref: LangPref, systemLanguage: string): Lang {
  if (pref !== "system") return pref;
  return systemLanguage.toLowerCase().startsWith("es") ? "es" : "en";
}

/** The text for `key` in `lang`, with each `{name}` replaced from `vars`. */
export function translate(lang: Lang, key: MessageKey, vars?: Vars): string {
  const text: string = MESSAGES[lang][key];
  return vars ? text.replace(/\{(\w+)\}/g, (all, name: string) => String(vars[name] ?? all)) : text;
}

interface I18nValue {
  lang: Lang;
  pref: LangPref;
  setPref: (pref: LangPref) => void;
  t: Translate;
}

const english: I18nValue = {
  lang: "en",
  pref: "system",
  setPref: () => {},
  t: (key, vars) => translate("en", key, vars),
};

const I18nContext = createContext<I18nValue>(english);

function storedPref(): LangPref {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === "en" || saved === "es" ? saved : "system";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<LangPref>(storedPref);
  const lang = resolveLang(pref, navigator.language);

  const setPref = useCallback((next: LangPref) => {
    localStorage.setItem(STORAGE_KEY, next);
    setPrefState(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({ lang, pref, setPref, t: (key, vars) => translate(lang, key, vars) }),
    [lang, pref, setPref],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** The current language. Without a provider it is English. */
export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
