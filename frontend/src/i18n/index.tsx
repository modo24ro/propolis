import React, { createContext, useContext, useEffect, useState } from "react";
import { en } from "./en";
import { ro, type TranslationDict } from "./ro";

export type Language = "ro" | "en";

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: TranslationDict;
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

const dictionaries: Record<Language, TranslationDict> = { ro, en };

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem("psm_language");
    return saved === "en" ? "en" : "ro";
  });

  const setLang = (next: Language) => {
    setLangState(next);
    localStorage.setItem("psm_language", next);
    document.documentElement.lang = next;
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <I18nContext.Provider value={{ lang, setLang, t: dictionaries[lang] }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
