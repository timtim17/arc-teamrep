import { expect, test, type Page } from '@playwright/test';

async function signInAsMockUser(page: Page, label: string, username: string) {
  await page.goto('/auth/mock');
  await expect(page.getByRole('heading', { name: 'Local Dev Discord Login' })).toBeVisible();
  await page
    .getByRole('listitem')
    .filter({ hasText: label })
    .getByRole('button', { name: 'Sign In' })
    .click();
  await expect(page.getByRole('heading', { name: `Signed in as ${username}` })).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
}

test('mock-mode team lifecycle and SPA direct load', async ({ page }) => {
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const badResponses: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  const isLocalRequest = (url: string) => new URL(url).hostname === 'localhost';
  page.on('requestfailed', (request) => {
    if (!isLocalRequest(request.url())) return;
    failedRequests.push(`${request.method()} ${request.url()} (${request.failure()?.errorText})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && isLocalRequest(response.url())) {
      badResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  const teamName = `E2E Walkthrough ${Date.now()}`;

  await test.step('mock login as Operator and verify bundled assets', async () => {
    await signInAsMockUser(page, 'ARC Operator (Dev)', 'arc_operator');

    const logos = page.locator('.site-header img[alt="ARC Robotics"]');
    await expect(logos).toHaveCount(2);
    for (let index = 0; index < 2; index += 1) {
      await expect
        .poll(() =>
          logos
            .nth(index)
            .evaluate(
              (img) =>
                (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
            ),
        )
        .toBe(true);
    }
    const stylesheets = await page.evaluate(() => document.styleSheets.length);
    expect(stylesheets).toBeGreaterThan(0);
  });

  await test.step('create a team', async () => {
    await page.getByPlaceholder('New team name (e.g. Purdue ARC)').fill(teamName);
    await page.getByRole('button', { name: 'Create Team' }).click();

    const teamRow = page.locator('li', { hasText: teamName }).first();
    await expect(teamRow).toBeVisible();
    await expect(teamRow.locator('code')).not.toBeEmpty();
  });

  const teamRow = page.locator('li', { hasText: teamName }).first();
  const teamKey = (await teamRow.locator('code').textContent())?.trim();
  expect(teamKey).toBeTruthy();

  await test.step('acquire Team Rep', async () => {
    await signOut(page);
    await signInAsMockUser(page, 'Team Rep Demo', 'team_rep_demo');

    await page.goto(`/teams/${teamKey}`);
    await expect(page.getByRole('heading', { name: teamName })).toBeVisible();
    await page.getByRole('button', { name: 'Acquire Team Rep Role' }).click();
    await expect(page.getByText('You have been granted the Team Rep role.')).toBeVisible();
  });

  let transferUrl = '';

  await test.step('generate and redeem transfer token', async () => {
    await page.getByRole('link', { name: 'Transfer Team Rep' }).click();
    await expect(page).toHaveURL(new RegExp(`/teams/${teamKey}/transfer$`));

    await page.getByRole('button', { name: 'Generate Transfer Link' }).click();
    await expect(
      page.getByText('Transfer link generated. Share it with your incoming Team Rep.'),
    ).toBeVisible();

    transferUrl = await page.getByLabel('Active transfer link').inputValue();
    expect(transferUrl).toContain('/transfer/');

    await signOut(page);
    await signInAsMockUser(page, 'Student Member', 'student_member');

    await page.goto(transferUrl);
    await page.getByRole('button', { name: 'Accept & Confirm Team Rep Transfer' }).click();

    await expect(page).toHaveURL(new RegExp(`/teams/${teamKey}$`));
    await expect(page.getByRole('heading', { name: teamName })).toBeVisible();
    await expect(page.locator('.arc-badges').getByText('Team Rep', { exact: true })).toBeVisible();
  });

  await test.step('add and remove a POC', async () => {
    await page.getByRole('link', { name: 'Manage POCs' }).click();
    await expect(page.getByRole('heading', { name: 'Point of Contact Management' })).toBeVisible();

    await page.getByPlaceholder('Discord username (e.g. student_member)').fill('poc_demo');
    await page.getByRole('button', { name: 'Add POC' }).click();
    await expect(page.getByText('Added poc_demo as a Point of Contact.')).toBeVisible();

    const pocRow = page.locator('li', { hasText: 'poc_demo' }).first();
    await expect(pocRow).toBeVisible();
    await pocRow.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Removed poc_demo from Points of Contact.')).toBeVisible();
    await expect(page.locator('li', { hasText: 'poc_demo' })).toHaveCount(0);
  });

  await test.step('direct-load a team URL and reload', async () => {
    await page.goto(`/teams/${teamKey}`);
    await expect(page.getByRole('heading', { name: teamName })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Transfer Team Rep' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: teamName })).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);
  expect(failedRequests).toEqual([]);
  expect(badResponses).toEqual([]);
});
