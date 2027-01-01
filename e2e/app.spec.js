import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectAccessible(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
}

test('a spoken turn is heard, translated and played, in both directions', async ({ page }) => {
  const problems = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/');

  await page.getByRole('button', { name: 'Speak English' }).click();
  const finish = page.getByRole('button', { name: /Tap to finish/ });
  await expect(finish).toContainText('0:02');
  // The fake microphone beeps, so real sound must show as tall bars.
  const tallest = (side) =>
    page
      .getByRole('region', { name: side })
      .locator('.sound, .later')
      .evaluateAll((paths) =>
        Math.max(0, ...paths.map((path) => (path.getAttribute('d') ? path.getBBox().height : 0))),
      );
  await expect.poll(() => tallest('Left speaker')).toBeGreaterThan(10);
  await expectAccessible(page);
  await finish.click();

  // The fake only answers like this if it received real 16 kHz audio of about this length.
  await expect(page.getByText('Where is the train station?')).toBeVisible();
  await expect(page.getByText('रेलवे स्टेशन कहाँ है?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeEnabled();
  await expect
    .poll(() => page.locator('audio').evaluate((audio) => audio.played.length && audio.error === null))
    .toBeTruthy();
  await expectAccessible(page);

  expect(await tallest('Right speaker')).toBeGreaterThan(10);
  // The spectrum has been drawn from the recording.
  const inked = await page.locator('canvas').evaluate((canvas) => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return data.some((value) => value > 0);
  });
  expect(inked).toBe(true);
  // All three costs, the last of which arrives after the voice.
  await expect(page.locator('.stats')).toContainText('$0.0036');

  await page.getByRole('button', { name: 'Speak Hindi' }).click();
  await expect(finish).toContainText('0:01');
  await finish.click();
  await expect(page.getByText('It is just around the corner.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the whole turn works with the keyboard', async ({ page }) => {
  await page.goto('/');
  const talk = page.getByRole('button', { name: 'Speak English' });
  await expect(talk).toBeEnabled();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(talk).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Tap to finish/ })).toContainText('0:01');
  await page.keyboard.press('Enter');
  await expect(page.getByText('रेलवे स्टेशन कहाँ है?')).toBeVisible();
});

test('long captions fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Speak English' }).click();
  await expect(page.getByRole('button', { name: /Tap to finish/ })).toContainText('0:01');
  await page.getByRole('button', { name: /Tap to finish/ }).click();
  await expect(page.getByText('रेलवे स्टेशन कहाँ है?')).toBeVisible();
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(sideways).toBe(false);
});
