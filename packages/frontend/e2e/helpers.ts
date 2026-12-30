import { expect, type Page } from '@playwright/test';

export async function signInAsMockUser(page: Page, label: string, username: string) {
  await page.goto('/auth/mock');
  await expect(page.getByRole('heading', { name: 'Local Dev Discord Login' })).toBeVisible();
  await page
    .getByRole('listitem')
    .filter({ hasText: label })
    .getByRole('button', { name: 'Sign In' })
    .click();
  await expect(page.getByRole('heading', { name: `Signed in as ${username}` })).toBeVisible();
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
}

export async function createTeamAsOperator(page: Page, teamName: string): Promise<string> {
  await page.getByPlaceholder('New team name (e.g. Purdue ARC)').fill(teamName);
  await page.getByRole('button', { name: 'Create Team' }).click();

  const teamRow = page.locator('li', { hasText: teamName }).first();
  await expect(teamRow).toBeVisible();
  const code = teamRow.locator('code');
  await expect(code).not.toBeEmpty();
  const teamKey = (await code.textContent())?.trim();
  expect(teamKey).toBeTruthy();
  return teamKey!;
}

export async function acquireTeamRep(page: Page, teamKey: string) {
  await page.goto(`/teams/${teamKey}`);
  await page.getByRole('button', { name: 'Acquire Team Rep Role' }).click();
  await expect(page.getByText('You have been granted the Team Rep role.')).toBeVisible();
}

export function trackPageErrors(page: Page) {
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const badResponses: string[] = [];

  const isLocalRequest = (url: string) => {
    try {
      return new URL(url).hostname === 'localhost';
    } catch {
      return false;
    }
  };

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('requestfailed', (request) => {
    if (!isLocalRequest(request.url())) return;
    const errorText = request.failure()?.errorText ?? '';
    // Navigation can cancel an in-flight fetch; that is not a real request failure.
    if (errorText.includes('ERR_ABORTED')) return;
    failedRequests.push(`${request.method()} ${request.url()} (${errorText})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && isLocalRequest(response.url())) {
      badResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  return {
    consoleErrors,
    failedRequests,
    badResponses,
    expectClean(options: { allowBadResponses?: RegExp[]; allowConsoleErrors?: RegExp[] } = {}) {
      const allowedBadResponses = options.allowBadResponses ?? [];
      const allowedConsoleErrors = options.allowConsoleErrors ?? [];
      const unexpectedBadResponses = badResponses.filter(
        (line) => !allowedBadResponses.some((pattern) => pattern.test(line)),
      );
      const unexpectedConsoleErrors = consoleErrors.filter(
        (line) => !allowedConsoleErrors.some((pattern) => pattern.test(line)),
      );
      expect(unexpectedConsoleErrors).toEqual([]);
      expect(failedRequests).toEqual([]);
      expect(unexpectedBadResponses).toEqual([]);
    },
  };
}
