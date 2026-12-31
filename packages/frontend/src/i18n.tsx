import type { ComponentChildren } from 'preact';
import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import i18next from 'i18next';
import enJson from './locales/en.json';
import esJson from './locales/es.json';
import frJson from './locales/fr.json';
import itJson from './locales/it.json';
import jaJson from './locales/ja.json';
import trJson from './locales/tr.json';
import zhJson from './locales/zh.json';

export type Locale = 'en' | 'zh' | 'ja' | 'it' | 'tr' | 'fr' | 'es';

type Translation = typeof enJson;

const en: Translation = enJson;
const zh: Translation = zhJson;
const ja: Translation = jaJson;
const it: Translation = itJson;
const tr: Translation = trJson;
const fr: Translation = frJson;
const es: Translation = esJson;

export const SUPPORTED_LOCALES: Array<{ code: Locale; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
  { code: 'ja', label: '日本語' },
  { code: 'it', label: 'Italiano' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español (México)' },
];

const LOCALE_LANG_ATTRIBUTES: Record<Locale, string> = {
  en: 'en',
  zh: 'zh-CN',
  ja: 'ja',
  it: 'it',
  tr: 'tr',
  fr: 'fr',
  es: 'es-MX',
};

function getInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem('arc_locale');
  if (stored && (SUPPORTED_LOCALES as Array<{ code: string }>).some((l) => l.code === stored)) {
    return stored as Locale;
  }
  const browserLanguage = window.navigator.language.toLowerCase();
  const matched = SUPPORTED_LOCALES.find((supported) => browserLanguage.startsWith(supported.code));
  return matched?.code ?? 'en';
}

const initialLocale = getInitialLocale();

void i18next.init({
  resources: {
    en: { translation: en },
    zh: { translation: zh },
    ja: { translation: ja },
    it: { translation: it },
    tr: { translation: tr },
    fr: { translation: fr },
    es: { translation: es },
  },
  lng: initialLocale,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

function translate(key: string, options?: Record<string, unknown>): string {
  return (
    options ? i18next.t(key, options as Record<string, string | number>) : i18next.t(key)
  ) as string;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => undefined,
  t: translate,
});

export function I18nProvider({ children }: { children: ComponentChildren }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useEffect(() => {
    document.documentElement.lang = LOCALE_LANG_ATTRIBUTES[locale];
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const setLocale = (next: Locale) => {
      if (next === locale) return;
      void i18next.changeLanguage(next);
      window.localStorage.setItem('arc_locale', next);
      setLocaleState(next);
    };
    const t: TranslateFn = translate;
    return { locale, setLocale, t };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation(): I18nContextValue {
  return useContext(I18nContext);
}
