import { useEffect, useRef, useState } from 'preact/hooks';
import { SUPPORTED_LOCALES, useTranslation, type Locale } from '../i18n';

function GlobeIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 0 18" />
      <path d="M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

export function LanguageSwitcher() {
  const { t, locale, setLocale } = useTranslation();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Partial<Record<Locale, HTMLButtonElement | null>>>({});
  const current = SUPPORTED_LOCALES.find((supported) => supported.code === locale);

  function closeAndFocusButton() {
    setOpen(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  }

  function chooseLocale(code: Locale) {
    setLocale(code);
    closeAndFocusButton();
  }

  useEffect(() => {
    if (!open) return;

    // Move focus into the menu, matching the ARIA menu-button pattern.
    const target = optionRefs.current[locale] ?? optionRefs.current[SUPPORTED_LOCALES[0]!.code];
    target?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAndFocusButton();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, locale]);

  function handleMenuKeyDown(event: KeyboardEvent) {
    const count = SUPPORTED_LOCALES.length;
    const currentIndex = SUPPORTED_LOCALES.findIndex((supported) => supported.code === locale);
    const focusIndex = (index: number) => {
      const normalized = ((index % count) + count) % count;
      const code = SUPPORTED_LOCALES[normalized]!.code;
      optionRefs.current[code]?.focus();
    };

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const activeCode = (Object.keys(optionRefs.current) as Locale[]).find(
        (code) => optionRefs.current[code] === document.activeElement,
      );
      const activeIndex = activeCode
        ? SUPPORTED_LOCALES.findIndex((supported) => supported.code === activeCode)
        : currentIndex;
      focusIndex(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const activeCode = (Object.keys(optionRefs.current) as Locale[]).find(
        (code) => optionRefs.current[code] === document.activeElement,
      );
      const activeIndex = activeCode
        ? SUPPORTED_LOCALES.findIndex((supported) => supported.code === activeCode)
        : currentIndex;
      focusIndex(activeIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusIndex(count - 1);
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // Type-ahead by label or locale code.
      const key = event.key.toLocaleLowerCase();
      for (let step = 1; step <= count; step += 1) {
        const candidate = SUPPORTED_LOCALES[(currentIndex + step) % count]!;
        if (
          candidate.label.toLocaleLowerCase().startsWith(key) ||
          candidate.code.startsWith(key)
        ) {
          event.preventDefault();
          optionRefs.current[candidate.code]?.focus();
          break;
        }
      }
    }
  }

  return (
    <div
      class="language-switcher"
      ref={containerRef}
      data-locale={locale}
      onFocusOut={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !containerRef.current?.contains(next)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        class="language-switcher-button"
        aria-label={current ? `${t('nav.language')}: ${current.label}` : t('nav.language')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'language-switcher-menu' : undefined}
        aria-describedby={locale !== 'en' ? 'translation-disclaimer' : undefined}
        title={locale !== 'en' ? t('nav.translationDisclaimer') : t('nav.language')}
        onClick={() => setOpen((value) => !value)}
      >
        <GlobeIcon />
        <span class="language-switcher-current">{current?.label}</span>
        <span class="language-switcher-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <ul
          id="language-switcher-menu"
          class="language-switcher-menu"
          role="menu"
          aria-label={t('nav.language')}
          onKeyDown={handleMenuKeyDown}
        >
          {SUPPORTED_LOCALES.map((supported) => {
            const selected = supported.code === locale;
            return (
              <li key={supported.code} role="none">
                <button
                  ref={(element) => {
                    optionRefs.current[supported.code] = element;
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  data-locale={supported.code}
                  class={`language-switcher-option${selected ? ' is-selected' : ''}`}
                  onClick={() => chooseLocale(supported.code)}
                >
                  <span>{supported.label}</span>
                  {selected && (
                    <span class="language-switcher-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
