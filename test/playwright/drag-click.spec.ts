import { expect, test, type Page } from '@playwright/test';
import { beginDrag, expectIds, fixtureState, item, waitForFixture, waitForFrameworkRender } from './helpers/drag.js';

/** Records clicks with a handler on every item, including items that a framework renders later. */
async function recordClicks(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__itemClicks = [];
    window.__browserClicks = 0;
    window.addEventListener('click', () => { window.__browserClicks! += 1; }, true);
    const onClick = (event: Event): void => {
      window.__itemClicks!.push((event.currentTarget as Element).getAttribute('data-sortable-id')!);
    };
    // Adding the same listener to an element again has no effect.
    const listen = (): void => document.querySelectorAll('[data-sortable-id]:not([data-comins-sortable-placeholder])')
      .forEach((element) => element.addEventListener('click', onClick));
    listen();
    new MutationObserver(listen).observe(document.body, { childList: true, subtree: true });
  });
}
const clicks = (page: Page) => page.evaluate(() => window.__itemClicks);
/** Clicks that the browser sent, including the stopped ones. Without one a drop proves nothing. */
const browserClicks = (page: Page) => page.evaluate(() => window.__browserClicks);

for (const adapter of ['vanilla', 'react', 'vue', 'svelte'] as const) {
  test.describe(`${adapter} click after a drag`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`/${adapter}/`);
      await waitForFixture(page);
      await recordClicks(page);
    });

    for (const [name, id, target, edge, todo, done] of [
      ['in place', 'a', null, 0, ['a', 'b'], ['c', 'd']],
      ['down', 'a', 'b', 0.9, ['b', 'a'], ['c', 'd']],
      ['up', 'b', 'a', 0.1, ['b', 'a'], ['c', 'd']],
      ['to another area', 'a', 'd', 0.1, ['b'], ['c', 'a', 'd']],
    ] as const) {
      test(`dropping ${name} does not click an item, and the next click does`, async ({ page }) => {
        const drag = await beginDrag(page, 'todo', id);
        if (target !== null) {
          const box = (await item(page, target === 'd' ? 'done' : 'todo', target).boundingBox())!;
          await page.mouse.move(box.x + box.width / 2, box.y + box.height * edge, { steps: 3 });
          await waitForFrameworkRender(page);
        }
        await drag.drop();
        await expectIds(page, 'todo', [...todo]);
        await expectIds(page, 'done', [...done]);
        expect((await fixtureState(page)).events.slice(-1)).toEqual(['after:dropped:drop']);
        expect(await clicks(page)).toEqual([]);
        if (target === null) expect(await browserClicks(page)).toBe(1);

        await item(page, target === 'd' ? 'done' : 'todo', id).click();
        expect(await clicks(page)).toEqual([id]);
      });
    }

    // Chromium sends no click here, because the rollback reinserts the item. The unit tests
    // cover the guard for a browser that does.
    test('releasing after Escape does not click an item, and the next click does', async ({ page }) => {
      const drag = await beginDrag(page, 'todo', 'a');
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-comins-sortable-dragging]')).toHaveCount(0);
      await drag.drop();
      await expectIds(page, 'todo', ['a', 'b']);
      expect((await fixtureState(page)).events.slice(-1)).toEqual(['after:cancelled:escape']);
      expect(await clicks(page)).toEqual([]);
      await item(page, 'todo', 'b').click();
      expect(await clicks(page)).toEqual(['b']);
    });

    test('a keyboard click during a drag runs, and the drop still does not click', async ({ page }) => {
      await item(page, 'todo', 'a').evaluate((element) => {
        const button = document.createElement('button');
        button.dataset.testInner = '';
        element.append(button);
      });
      const drag = await beginDrag(page, 'todo', 'a');
      await item(page, 'todo', 'a').locator('[data-test-inner]').evaluate((button) => (button as HTMLElement).focus());
      await page.keyboard.press('Enter');
      expect(await clicks(page)).toEqual(['a']);
      await drag.drop();
      await expectIds(page, 'todo', ['a', 'b']);
      expect(await clicks(page)).toEqual(['a']);
    });

    test('a press that stays below the activation distance still clicks', async ({ page }) => {
      const box = (await item(page, 'todo', 'a').boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + 21, box.y + 21);
      await page.mouse.up();
      expect((await fixtureState(page)).events).toEqual([]);
      expect(await clicks(page)).toEqual(['a']);
    });
  });
}

test('a label outside the areas still toggles its checkbox after Escape and a release outside', async ({ page }) => {
  await page.goto('/vanilla/?case=list');
  await page.waitForFunction(() => window.__patchFixture !== undefined);
  await item(page, 'list', 'b').evaluate((element) => {
    element.insertAdjacentHTML('beforeend', '<input type="checkbox" id="inside">');
    document.body.insertAdjacentHTML('beforeend', '<label for="inside" style="position:fixed;right:0;bottom:0;padding:20px">Outside</label>');
  });
  await beginDrag(page, 'list', 'a');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/escape']);
  const label = (await page.locator('label[for="inside"]').boundingBox())!;
  await page.mouse.move(label.x + 5, label.y + 5);
  await page.mouse.up();
  await expect(page.locator('#inside')).not.toBeChecked();
  await page.locator('label[for="inside"]').click();
  await expect(page.locator('#inside')).toBeChecked();
});

test('dragging an item that is a link does not open it', async ({ page }) => {
  await page.goto('/vanilla/?case=list&link');
  await page.waitForFunction(() => window.__patchFixture !== undefined);
  const drag = await beginDrag(page, 'list', 'b', { handle: '[data-test-handle]' });
  await drag.drop();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['dropped/drop']);
  await waitForFrameworkRender(page);
  expect(new URL(page.url()).hash).toBe('');
  await item(page, 'list', 'b').locator('[data-test-handle]').click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#opened-b');
});

test('keyboard and scripted clicks right after a drag still work', async ({ page }) => {
  await page.goto('/vanilla/?case=list&link');
  await page.waitForFunction(() => window.__patchFixture !== undefined);
  await recordClicks(page);
  // The drop leaves no pointer click on the item, so nothing has consumed the guard yet.
  const drag = await beginDrag(page, 'list', 'b', { handle: '[data-test-handle]' });
  await drag.moveBefore('list', 'e');
  await drag.drop();
  expect(await clicks(page)).toEqual([]);
  await item(page, 'list', 'c').evaluate((link) => (link as HTMLElement).click());
  await item(page, 'list', 'd').press('Enter');
  expect(await clicks(page)).toEqual(['c', 'd']);
});

declare global {
  interface Window { __itemClicks?: string[]; __browserClicks?: number }
}
