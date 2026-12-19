import { expect, test, type Page } from '@playwright/test';

const builds = [
  {
    id: 'build-latest',
    projectName: 'A recent Android project',
    status: 'running',
    createdAt: '2026-12-18T14:30:00.000Z',
    repositoryUrl: null,
    runUrl: null,
    artifactUrl: null,
    message: 'Workflow is running.',
  },
  {
    id: 'build-older',
    projectName: 'An older Android project',
    status: 'success',
    createdAt: '2026-12-17T10:15:00.000Z',
    repositoryUrl: null,
    runUrl: null,
    artifactUrl: null,
    message: 'Build finished.',
  },
];

async function installApiFixtures(page: Page) {
  await page.route('**/api/builder/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ready: true,
        provider: 'github-actions',
        account: 'Private workflow runner',
      }),
    }),
  );

  await page.route('**/api/builds/build-older', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(builds[1]),
    }),
  );

  await page.route('**/api/builds', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(builds),
    }),
  );
}

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));

  expect(dimensions.scrollWidth, 'the page should not scroll sideways').toBeLessThanOrEqual(
    dimensions.clientWidth,
  );
}

async function expectFitsViewport(page: Page, selector: string) {
  const element = page.locator(selector);
  await expect(element).toBeVisible();
  const box = await element.boundingBox();
  expect(box, `${selector} should have a visible layout box`).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
}

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'narrow mobile', width: 390, height: 844 },
]) {
  test(`keeps build controls and status usable at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await installApiFixtures(page);
    await page.goto('/');

    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByText('GitHub Actions', { exact: true })).toBeVisible();
    await expect(page.getByText('Gradle dependency readiness', { exact: true })).toBeVisible();
    await expect(page.getByTestId('dependency-readiness-notice')).toBeVisible();
    await expect(page.getByText('Recent builds', { exact: true })).toBeVisible();
    await expect(page.getByTestId('status-build-build-latest')).toHaveText('running');
    await expect(page.getByTestId('status-build-build-older')).toHaveText('success');
    await expectNoHorizontalOverflow(page);

    const fileChooserEvent = page.waitForEvent('filechooser');
    await page.getByTestId('dropzone-archive').click();
    const fileChooser = await fileChooserEvent;
    await fileChooser.setFiles({
      name: 'starter-source.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('Gradle source with no Android UI'),
    });

    await expect(page.getByTestId('file-archive-selected')).toContainText('starter-source.zip');
    const starterToggle = page.getByTestId('input-add-starter-gui');
    await expect(starterToggle).toBeChecked();
    await expect(page.getByTestId('input-gui-app-name')).toBeVisible();
    await expect(page.getByTestId('input-gui-headline')).toBeVisible();
    await expect(page.getByTestId('input-gui-button-label')).toBeVisible();
    await expect(page.getByLabel('Choose accent color')).toBeVisible();

    await page.getByTestId('input-gui-app-name').fill('Garden Notes');
    await expect(page.getByText('Garden Notes · “Get started”')).toBeVisible();
    await expect(page.getByTestId('button-start-build')).toBeEnabled();
    await expectNoHorizontalOverflow(page);

    await starterToggle.uncheck();
    await expect(page.getByTestId('input-gui-app-name')).toBeHidden();
    await starterToggle.check();
    await expect(page.getByTestId('input-gui-app-name')).toBeVisible();

    await page.getByTestId('button-view-build-build-older').click();
    await expect(page.getByTestId('build-progress')).toBeVisible();
    await expect(page.locator('.run-detail .status-pill')).toHaveText('success');
    await expectNoHorizontalOverflow(page);

    for (const selector of [
      '.studio-main',
      '.panel[aria-labelledby="source-heading"]',
      '.connection-card',
      '.workflow',
      '.recent-section',
      '[data-testid="row-build-build-latest"]',
      '[data-testid="row-build-build-older"]',
    ]) {
      await expectFitsViewport(page, selector);
    }
  });
}
