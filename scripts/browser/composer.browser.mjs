import { button, choosePresenter, createVideo, expect, script, test } from './fixtures.mjs';

test('both brand links return to the composer without clearing a draft', async ({ page }) => {
  await page.goto('./#/');
  await script(page).fill('A first draft.');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    for (const section of ['header', 'footer']) {
      const logo = page.locator(section).getByRole('link', { name: 'OpenHeyGen', exact: true });
      await expect(logo).toHaveCount(1);
      await expect.poll(() => logo.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await page.locator('footer').scrollIntoViewIfNeeded();
      await expect(script(page)).not.toBeInViewport();
      await logo.click();
      await expect(script(page)).toBeInViewport();
      await expect(script(page)).toHaveValue('A first draft.');
    }
  }
});

test('a pointer click pins each open navigation menu until dismissed', async ({ page }) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Primary' });
  for (const name of ['Platform', 'Use cases', 'Developers', 'Resources']) {
    const trigger = button(nav, name);
    await trigger.hover();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await trigger.click();
    await script(page).hover();
    await expect(page.getByRole('region', { name: name + ' menu' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  }
});

for (const width of [320, 390, 1440]) {
  test('composer menus fit and return focus at ' + width + 'px', async ({ page }) => {
    const height = width === 320 ? 640 : 840;
    await page.setViewportSize({ width, height });
    await page.goto('./');
    for (const name of ['Add to video', /^Avatar:/, /^Aspect ratio:/, /^Script mode:/]) {
      const trigger = button(page, name);
      await trigger.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const bounds = await menu.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(height);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
    await button(page, /^Aspect ratio:/).press('ArrowDown');
    await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(button(page, 'Aspect ratio: 9:16')).toBeFocused();
    await page.reload();
    await expect(button(page, 'Aspect ratio: 9:16')).toBeVisible();
  });
}

test('a starter portrait needs confirmation and carries through to each scene', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await choosePresenter(page);
  await createVideo(page, 'The first shot.\n\nThe next shot.');
  await expect(page.locator('.ed-scene .ed-face img')).toHaveCount(2);
});

test('the mobile home shortcut becomes visible when reached by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('./#/projects');
  await button(page, 'Open menu').focus();
  await page.keyboard.press('Tab');
  const home = page.getByRole('link', { name: 'OpenHeyGen, home' });
  await expect(home).toBeFocused();
  await expect(home).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await home.boundingBox()).height).toBeGreaterThanOrEqual(24);
  await home.press('Enter');
  await expect(page).toHaveURL(/#\/home$/);
});

test('the storyboard preserves a draft across reload and undoes a split at the caret', async ({ page }) => {
  await page.goto('./');
  await script(page).fill('North side. South side.\n\nFollow the river.');
  await button(page, 'Plan my video').click();
  await button(page, 'Make the storyboard').click();
  const scene = (number) => page.getByLabel('Script of scene ' + number);
  await expect(scene(2)).toHaveValue('Follow the river.');
  await page.reload();
  await scene(1).press('Home');
  await scene(1).press('Control+ArrowRight');
  await button(page, 'Actions for scene 1').click();
  await page.getByRole('menuitem', { name: 'Split at cursor' }).click();
  await expect(scene(3)).toHaveValue('Follow the river.');
  await button(page, 'Undo scene change').click();
  await expect(scene(1)).toHaveValue('North side. South side.');
  await expect(scene(3)).toHaveCount(0);
  await button(page, 'Open in the studio').click();
  await expect(page.locator('.ed-text')).toHaveCount(2);
});

async function reviewSpanishCopy(page) {
  await page.goto('./');
  await createVideo(page, 'Watch the clouds.');
  const original = page.url();
  await button(page, 'Project menu').click();
  await page.getByRole('menuitem', { name: 'Make a translated copy' }).click();
  await button(page, 'Translate to: Choose languages').click();
  const search = page.getByRole('searchbox', { name: 'Search languages' });
  await expect(search).toHaveAttribute('maxlength', '60');
  await search.fill('span');
  await expect(page.getByRole('checkbox', { name: 'French', exact: true })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Spanish', exact: true }).check();
  await page.keyboard.press('Escape');
  await button(page, 'Start').click();
  const save = button(page, 'Create translated copy');
  await expect(save).toBeDisabled();
  const field = page.getByRole('textbox', { name: 'Scene 1, Spanish' });
  await field.fill('Mira las nubes.');
  return { original, save, field };
}

test('manual translation survives reload and creates a separate project', async ({ page }) => {
  const { original, save, field } = await reviewSpanishCopy(page);
  await page.reload();
  await expect(field).toHaveValue('Mira las nubes.');
  await save.click();
  await expect(page.locator('.ed-text')).toHaveValue('Mira las nubes.');
  expect(page.url()).not.toBe(original);
  await page.goto(original);
  await expect(page.locator('.ed-text')).toHaveValue('Watch the clouds.');
});

test('translation review protects a source that changed in another tab', async ({ page, context }) => {
  const { original, save, field } = await reviewSpanishCopy(page);
  const editor = await context.newPage();
  await editor.goto(original);
  await editor.getByLabel('Script for scene 1', { exact: true }).fill('Watch the stars.');
  await button(editor, /Save now/).click();
  await expect(button(editor, 'Saved in this browser. Save now')).toBeVisible();
  await editor.close();

  await save.click();
  await expect(page.getByText(/The original project changed/)).toBeVisible();
  await expect(field).toHaveValue('Mira las nubes.');
});
