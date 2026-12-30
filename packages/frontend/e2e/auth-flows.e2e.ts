import { expect, test } from '@playwright/test';
import {
  acquireTeamRep,
  createTeamAsOperator,
  signInAsMockUser,
  signOut,
  trackPageErrors,
} from './helpers';

test('unauthenticated team URL prompts login and non-operators cannot create teams', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);

  await page.goto('/teams/some-team-key');
  await expect(page.getByRole('heading', { name: 'Authentication Required' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Login with Discord' }).first()).toBeVisible();

  await signInAsMockUser(page, 'Student Member', 'student_member');
  await expect(page.getByRole('heading', { name: 'Operator Dashboard: Teams' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create Team' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Claim a Team' })).toBeVisible();

  pageErrors.expectClean();
});

test('a Team Rep of one team cannot manage another team or remove their own POC', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  const suffix = Date.now();
  const teamAName = `E2E Auth Team A ${suffix}`;
  const teamBName = `E2E Auth Team B ${suffix}`;

  await signInAsMockUser(page, 'ARC Operator (Dev)', 'arc_operator');
  const teamAKey = await createTeamAsOperator(page, teamAName);
  const teamBKey = await createTeamAsOperator(page, teamBName);

  await signOut(page);
  await signInAsMockUser(page, 'Team Rep Demo', 'team_rep_demo');
  await acquireTeamRep(page, teamAKey);

  await page.goto(`/teams/${teamBKey}/poc`);
  await expect(
    page.getByText('Only a Team Rep or Operator can manage Points of Contact for this team.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add POC' })).toHaveCount(0);

  await page.goto(`/teams/${teamAKey}/poc`);
  const ownRow = page.locator('li', { hasText: 'team_rep_demo' }).first();
  await expect(ownRow).toBeVisible();
  await expect(ownRow.getByRole('button', { name: 'Remove' })).toHaveCount(0);

  pageErrors.expectClean();
});

test('POC sees read-only team status and can self-remove their POC role', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  const suffix = Date.now();
  const teamName = `E2E POC Readonly ${suffix}`;

  await signInAsMockUser(page, 'ARC Operator (Dev)', 'arc_operator');
  const teamKey = await createTeamAsOperator(page, teamName);

  await signOut(page);
  await signInAsMockUser(page, 'Team Rep Demo', 'team_rep_demo');
  await acquireTeamRep(page, teamKey);

  await page.goto(`/teams/${teamKey}/poc`);
  await page.getByPlaceholder('Discord username (e.g. student_member)').fill('student_member');
  await page.getByRole('button', { name: 'Add POC' }).click();
  await expect(page.getByText('Added student_member as a Point of Contact.')).toBeVisible();

  await signOut(page);
  await signInAsMockUser(page, 'Student Member', 'student_member');
  await expect(page.getByText('You currently hold the Point of Contact role.')).toBeVisible();

  await page.goto(`/teams/${teamKey}`);
  await expect(page.getByRole('heading', { name: teamName })).toBeVisible();
  await expect(
    page.locator('.arc-badges').getByText('Point of Contact', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Team Already Claimed' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Manage POCs' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Transfer Team Rep' })).toHaveCount(0);

  await page.goto('/');
  await page.getByRole('button', { name: 'Remove My Point of Contact Role' }).click();
  await expect(
    page.getByText(/Point of Contact role has been removed|Removed your POC membership/),
  ).toBeVisible();

  await page.goto(`/teams/${teamKey}`);
  await expect(page.getByRole('heading', { name: teamName })).toBeVisible();
  await expect(page.locator('.arc-badges')).toHaveCount(0);

  pageErrors.expectClean();
});

test('invalid and already-used transfer links show the invalid state', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  const suffix = Date.now();
  const teamName = `E2E Transfer Invalid ${suffix}`;

  await signInAsMockUser(page, 'ARC Operator (Dev)', 'arc_operator');
  const teamKey = await createTeamAsOperator(page, teamName);

  await signOut(page);
  await signInAsMockUser(page, 'Team Rep Demo', 'team_rep_demo');
  await acquireTeamRep(page, teamKey);

  await page.getByRole('link', { name: 'Transfer Team Rep' }).click();
  await page.getByRole('button', { name: 'Generate Transfer Link' }).click();
  await expect(
    page.getByText('Transfer link generated. Share it with your incoming Team Rep.'),
  ).toBeVisible();
  const transferUrl = await page.getByLabel('Active transfer link').inputValue();

  await signOut(page);
  await signInAsMockUser(page, 'Student Member', 'student_member');

  await page.goto('/transfer/not-a-real-token');
  await expect(
    page.getByRole('heading', { name: 'Transfer Link Invalid or Expired' }),
  ).toBeVisible();

  await page.goto(transferUrl);
  await page.getByRole('button', { name: 'Accept & Confirm Team Rep Transfer' }).click();
  await expect(page).toHaveURL(new RegExp(`/teams/${teamKey}$`));

  await page.goto(transferUrl);
  await expect(
    page.getByRole('heading', { name: 'Transfer Link Invalid or Expired' }),
  ).toBeVisible();

  pageErrors.expectClean({
    allowBadResponses: [/^404 GET http:\/\/localhost:\d+\/api\/transfer\//],
    allowConsoleErrors: [/Failed to load resource: the server responded with a status of 404/],
  });
});
