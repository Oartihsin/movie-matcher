import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'test-password-123';
const movies = [
  { id: 101, title: 'Arrival', overview: 'First contact.', release_date: '2016-11-11', vote_average: 7.9 },
  { id: 102, title: 'Dune', overview: 'Arrakis awaits.', release_date: '2021-10-22', vote_average: 8.0 },
  { id: 103, title: 'Past Lives', overview: 'Two friends reconnect.', release_date: '2023-06-02', vote_average: 7.8 },
  { id: 104, title: 'Gravity', overview: 'Survival in orbit.', release_date: '2013-10-04', vote_average: 7.7 },
  { id: 105, title: 'Interstellar', overview: 'Beyond our galaxy.', release_date: '2014-11-07', vote_average: 8.4 },
  { id: 106, title: 'The Martian', overview: 'Survival on Mars.', release_date: '2015-10-02', vote_average: 8.1 },
].map((movie) => ({
  ...movie,
  poster_path: `/${movie.id}.jpg`,
  backdrop_path: null,
  vote_count: 1000,
  genre_ids: [28],
  popularity: 100,
  original_language: 'en',
  adult: false,
}));

async function mockExternalServices(page: Page) {
  await page.route('**/functions/v1/tmdb-proxy?*', async (route) => {
    const url = new URL(route.request().url());
    const path = url.searchParams.get('path') ?? '';
    const detailsMatch = path.match(/^\/movie\/(\d+)$/);
    const result = detailsMatch
      ? movies.find((movie) => movie.id === Number(detailsMatch[1]))
      : undefined;

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(detailsMatch
        ? { ...result, genres: [{ id: 28, name: 'Action' }] }
        : { page: 1, results: movies, total_pages: 1, total_results: movies.length }),
    });
  });

  await page.route('**/image.tmdb.org/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
    });
  });
}

async function clickText(page: Page, text: string) {
  await page.getByText(text, { exact: true }).last().click();
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByPlaceholder('Email').fill(email);
  await page.getByPlaceholder('Password', { exact: true }).fill(PASSWORD);
  await clickText(page, 'Sign In');
}

async function dismissHomeOverlays(page: Page) {
  const maybeLater = page.getByText('Maybe later', { exact: true });
  if (await maybeLater.isVisible().catch(() => false)) await maybeLater.click();
  const skip = page.getByText('Tap anywhere to skip', { exact: true });
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function signUpAndOnboard(
  page: Page,
  user: { email: string; phone: string; username: string; displayName: string },
) {
  await page.goto('/signup');
  await page.getByPlaceholder('Email').fill(user.email);
  await page.getByPlaceholder('Password (min 6 characters)').fill(PASSWORD);
  await page.getByPlaceholder('Confirm Password').fill(PASSWORD);
  await clickText(page, 'Create Account');

  await expect(page.getByText('Verify Your Phone', { exact: true })).toBeVisible();
  await page.getByPlaceholder('+1 (555) 000-0000').fill(user.phone);
  await clickText(page, 'Send Code');

  await expect(page.getByText('Enter Verification Code', { exact: true })).toBeVisible();
  await page.getByPlaceholder('000000').fill('123456');
  await clickText(page, 'Verify');

  await expect(page.getByText('Set Up Your Profile', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Username').fill(user.username);
  await expect(page.getByText('Available', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Display Name').fill(user.displayName);
  await clickText(page, 'Next');

  await expect(page.getByText('Your Preferences', { exact: true })).toBeVisible();
  await clickText(page, 'Action');
  await clickText(page, 'Get Started');

  await expect(page.getByText('Arrival', { exact: true })).toBeVisible();
  await dismissHomeOverlays(page);
}

test('signup validation rejects mismatched passwords', async ({ page }) => {
  await page.goto('/signup');
  await page.getByPlaceholder('Email').fill('validation@movie-matcher.test');
  await page.getByPlaceholder('Password (min 6 characters)').fill(PASSWORD);
  await page.getByPlaceholder('Confirm Password').fill('different-password');

  await expect(page.getByText("Passwords don't match", { exact: true })).toBeVisible();
  await clickText(page, 'Create Account');
  await expect(page.getByText('Join Movie Matcher', { exact: true })).toBeVisible();
  await expect(page.getByText('Verify Your Phone', { exact: true })).not.toBeVisible();
});

test('users can complete core flows and recover from a movie-service failure', async ({ browser }) => {
  const runId = Date.now();
  const userA = {
    email: `a-${runId}@movie-matcher.test`,
    phone: '15550000000',
    username: `a${runId}`,
    displayName: 'User A',
  };
  const userB = {
    email: `b-${runId}@movie-matcher.test`,
    phone: '15550000001',
    username: `b${runId}`,
    displayName: 'User B',
  };
  const userC = {
    email: `c-${runId}@movie-matcher.test`,
    phone: '15550000002',
    username: `c${runId}`,
    displayName: 'User C',
  };
  const contextA = await browser.newContext({ hasTouch: true });
  const contextB = await browser.newContext();
  await contextA.addInitScript(() => { Math.random = () => 0.999999; });
  await contextB.addInitScript(() => { Math.random = () => 0.999999; });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await mockExternalServices(pageA);
  await mockExternalServices(pageB);

  await signUpAndOnboard(pageA, userA);
  await pageA.getByRole('button', { name: 'Like this movie' }).click();
  await expect(pageA.getByText('Dune', { exact: true })).toBeVisible();

  const cdp = await contextA.newCDPSession(pageA);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 220, y: 350 }],
  });
  for (let x = 210; x >= 45; x -= 15) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: 350 }],
    });
    await pageA.waitForTimeout(20);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(pageA.getByText('Past Lives', { exact: true })).toBeVisible();

  await signUpAndOnboard(pageB, userB);
  await pageB.getByRole('button', { name: 'Like this movie' }).click();
  await expect(pageB.getByText('Dune', { exact: true })).toBeVisible();

  await pageA.getByText('👥', { exact: true }).click();
  await expect(pageA.getByText('ADD FRIEND', { exact: true })).toBeVisible();
  await pageA.getByPlaceholder('Enter username').fill('missing-user');
  await clickText(pageA, 'Send');
  await expect(pageA.getByText('User not found', { exact: true })).toBeVisible();
  await pageA.getByPlaceholder('Enter username').fill(userA.username);
  await clickText(pageA, 'Send');
  await expect(pageA.getByText("That's you!", { exact: true })).toBeVisible();
  await pageA.getByPlaceholder('Enter username').fill(userB.username);
  await clickText(pageA, 'Send');
  await expect(pageA.getByText(`Request sent to @${userB.username}`, { exact: true })).toBeVisible();

  await pageB.goto('/connections');
  await expect(pageB.getByText('REQUESTS (1)', { exact: true })).toBeVisible();
  await clickText(pageB, 'Accept');
  await expect(pageB.getByText('1 match', { exact: true })).toBeVisible();
  await clickText(pageB, '1 match');
  await expect(pageB.getByText('Movies you and User A both liked', { exact: true })).toBeVisible();
  await expect(pageB.getByText('Arrival', { exact: true })).toBeVisible();

  await pageA.goto('/connections');
  await expect(pageA.getByText('1 match', { exact: true })).toBeVisible();

  const contextC = await browser.newContext();
  await contextC.addInitScript(() => { Math.random = () => 0.999999; });
  const pageC = await contextC.newPage();
  await mockExternalServices(pageC);
  await signUpAndOnboard(pageC, userC);
  await pageC.goto(`/user/${userA.username}`);
  await expect(pageC.getByText('User A', { exact: true })).toBeVisible();
  await clickText(pageC, 'Connect');
  await expect(pageC.getByText('Request sent!', { exact: true })).toBeVisible();

  await pageA.goto('/connections');
  await expect(pageA.getByText('REQUESTS (1)', { exact: true })).toBeVisible();
  await clickText(pageA, 'Decline');
  await expect(pageA.getByText('FRIENDS (1)', { exact: true })).toBeVisible();
  await pageC.goto('/connections');
  await expect(pageC.getByText('FRIENDS (0)', { exact: true })).toBeVisible();
  await contextC.close();

  await pageB.goto('/profile');
  await clickText(pageB, 'Display Name');
  await pageB.locator('input').first().fill('User B Updated');
  await clickText(pageB, 'Genres');
  await clickText(pageB, 'Comedy');
  await clickText(pageB, 'Save Changes');
  await expect(pageB.getByText('User B Updated', { exact: true }).first()).toBeVisible();
  await expect(pageB.getByText('Comedy', { exact: true }).first()).toBeVisible();

  await pageB.goto(`/user/${userB.username}`);
  await expect(pageB.getByText('User B Updated', { exact: true })).toBeVisible();
  await expect(pageB.getByText('Favorite Genres', { exact: true })).toBeVisible();
  await expect(pageB.getByText('Comedy', { exact: true })).toBeVisible();

  await pageB.goto('/profile');
  await clickText(pageB, 'Sign Out');
  await expect(pageB.getByText('Sign in to continue', { exact: true })).toBeVisible();
  await pageB.getByPlaceholder('Email').fill(userB.email);
  await pageB.getByPlaceholder('Password', { exact: true }).fill('wrong-password');
  await clickText(pageB, 'Sign In');
  await expect(pageB.getByText('Invalid login credentials', { exact: true })).toBeVisible();

  await signIn(pageB, userB.email);
  await expect(pageB.getByText('Dune', { exact: true })).toBeVisible();
  await pageB.reload();
  await expect(pageB.getByText('Dune', { exact: true })).toBeVisible();

  await pageB.unroute('**/functions/v1/tmdb-proxy?*');
  await pageB.route('**/functions/v1/tmdb-proxy?*', (route) => route.abort());
  await pageB.reload();
  await expect(pageB.getByText("Couldn't load movies", { exact: true })).toBeVisible();
  await pageB.unroute('**/functions/v1/tmdb-proxy?*');
  await mockExternalServices(pageB);
  await clickText(pageB, 'Try Again');
  await expect(pageB.getByText('Dune', { exact: true })).toBeVisible();

  await contextA.close();
  await contextB.close();
});
