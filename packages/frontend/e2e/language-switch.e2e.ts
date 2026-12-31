import { expect, test, type Page } from '@playwright/test';
import { signInAsMockUser, trackPageErrors } from './helpers';

const locales = [
  {
    code: 'en',
    lang: 'en',
    title: 'ARC Discord Team Manager',
    label: 'English',
    disclaimer: false,
  },
  { code: 'zh', lang: 'zh-CN', title: 'ARC Discord 队伍管理', label: '中文', disclaimer: true },
  { code: 'ja', lang: 'ja', title: 'ARC Discord チーム管理', label: '日本語', disclaimer: true },
  {
    code: 'it',
    lang: 'it',
    title: 'Gestione team Discord ARC',
    label: 'Italiano',
    disclaimer: true,
  },
  {
    code: 'tr',
    lang: 'tr',
    title: 'ARC Discord Takım Yöneticisi',
    label: 'Türkçe',
    disclaimer: true,
  },
  {
    code: 'fr',
    lang: 'fr',
    title: 'Gestionnaire d’équipes Discord ARC',
    label: 'Français',
    disclaimer: true,
  },
  {
    code: 'es',
    lang: 'es-MX',
    title: 'Gestor de equipos de Discord ARC',
    label: 'Español (México)',
    disclaimer: true,
  },
];

async function selectLocale(page: Page, code: string) {
  const option = page.locator(`.language-switcher-option[data-locale="${code}"]`);
  if (!(await option.isVisible())) {
    await page.locator('.language-switcher-button').click();
  }
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator('.language-switcher-menu')).toHaveCount(0);
}

test('language switcher translates the UI, persists across reload, and restores English', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.goto('/');

  const switcher = page.locator('.language-switcher');
  const button = page.locator('.language-switcher-button');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(switcher).toHaveAttribute('data-locale', 'en');
  await expect(page.getByRole('heading', { name: locales[0]!.title })).toBeVisible();
  await expect(page.locator('.translation-notice')).toHaveCount(0);

  await button.click();
  await expect(page.locator('.language-switcher-option')).toHaveCount(locales.length);
  await expect(page.locator('.language-switcher-option[aria-checked="true"]')).toContainText(
    locales[0]!.label,
  );
  await expect(page.locator('.language-switcher-option[data-locale="en"]')).toBeFocused();
  await expect(button).toHaveAttribute('aria-controls', 'language-switcher-menu');

  // The menu must extend below the header without being clipped.
  const zhOption = page.locator('.language-switcher-option[data-locale="zh"]');
  const zhBox = await zhOption.boundingBox();
  const hitLocale = await page.evaluate(
    ({ x, y }) =>
      document
        .elementFromPoint(x, y)
        ?.closest('.language-switcher-option')
        ?.getAttribute('data-locale') ?? null,
    { x: (zhBox?.x ?? 0) + (zhBox?.width ?? 0) / 2, y: (zhBox?.y ?? 0) + (zhBox?.height ?? 0) / 2 },
  );
  expect(hitLocale).toBe('zh');

  await page.keyboard.press('ArrowDown');
  await expect(zhOption).toBeFocused();
  await page.keyboard.press('End');
  await expect(
    page.locator(`.language-switcher-option[data-locale="${locales.at(-1)!.code}"]`),
  ).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.locator('.language-switcher-option[data-locale="en"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.language-switcher-menu')).toHaveCount(0);
  await expect(button).toBeFocused();

  for (const locale of locales.slice(1)) {
    await selectLocale(page, locale.code);
    await expect(switcher).toHaveAttribute('data-locale', locale.code);
    await expect(page.locator('.language-switcher-current')).toHaveText(locale.label);
    await expect(page.getByRole('heading', { name: locale.title })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', locale.lang);
    if (locale.disclaimer) {
      const notice = page.locator('.translation-notice');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('id', 'translation-disclaimer');
      await expect(button).toHaveAttribute('aria-describedby', 'translation-disclaimer');
    }
  }

  await page.reload();
  await expect(page.locator('.language-switcher')).toHaveAttribute(
    'data-locale',
    locales.at(-1)!.code,
  );
  await expect(page.getByRole('heading', { name: locales.at(-1)!.title })).toBeVisible();

  await selectLocale(page, 'en');
  await expect(page.getByRole('heading', { name: locales[0]!.title })).toBeVisible();
  await expect(page.locator('.translation-notice')).toHaveCount(0);
  await expect(page.locator('.language-switcher-button')).not.toHaveAttribute(
    'aria-describedby',
    /translation-disclaimer/,
  );

  pageErrors.expectClean();
});

test('language switcher collapses to an icon-only button on mobile', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await page.setViewportSize({ width: 375, height: 700 });
  await signInAsMockUser(page, 'ARC Operator (Dev)', 'arc_operator');

  const button = page.locator('.language-switcher-button');
  await expect(button).toBeVisible();
  await expect(page.locator('.language-switcher-current')).toBeHidden();
  const buttonBox = await button.boundingBox();
  expect(buttonBox?.width ?? 999).toBeLessThanOrEqual(40);

  await button.click();
  await expect(page.locator('.language-switcher-menu')).toBeVisible();
  await selectLocale(page, 'zh');
  await expect(page.locator('.translation-notice')).toBeVisible();

  const badge = page.locator('.nav-user .arc-badge').first();
  await expect(badge).toBeVisible();
  const badgeBox = await badge.boundingBox();
  expect(badgeBox?.height ?? 999).toBeLessThan(32);

  const headerBox = await page.locator('.site-header').boundingBox();
  expect(headerBox?.height ?? 999).toBeLessThanOrEqual(60);

  const navBox = await page.locator('.site-header-nav').boundingBox();
  expect((navBox?.x ?? 0) + (navBox?.width ?? 999)).toBeLessThanOrEqual(375);

  pageErrors.expectClean();
});
