import { expect, test } from '@playwright/test';
import { beginDrag, expectIds, fixtureState, waitForFixture } from './helpers/drag.js';

const markers = '[data-comins-sortable-placeholder], [data-comins-sortable-dragging], [data-comins-sortable-over], [data-comins-sortable-rejection]';
for (const mode of ['copy-items', 'table-items']) for (const form of [false, true]) for (const cancel of [false, true]) {
  test(`radio ${mode} form=${form} cancel=${cancel}`, async ({ page }) => {
    await page.goto(`/vanilla/?scoped-items&${mode}`);
    await waitForFixture(page);
    await page.locator('[data-sortable-id="b"]').evaluate((item, inForm) => {
      item.innerHTML = item.tagName === 'TR' ? '<td>Handle <input type="radio" name="choice" checked></td>' : 'Handle <input type="radio" name="choice" checked>';
      if (inForm) {
        const form = document.createElement('form');
        const container = item.closest('table') ?? item.parentElement!;
        container.before(form); form.append(container);
      }
    }, form);
    const radio = page.locator('[data-sortable-id="b"] input');
    await expect(radio).toBeChecked();
    const sourceBox = (await page.locator('[data-sortable-id="b"]').boundingBox())!;
    await page.mouse.move(sourceBox.x + 5, sourceBox.y + 5); await page.mouse.down();
    await page.mouse.move(sourceBox.x + 17, sourceBox.y + 17);
    await expect(page.locator('[data-comins-sortable-dragging]')).toHaveAttribute('inert', '');
    expect((await fixtureState(page)).events).toContain('source:todo:b');
    await expect(radio).toBeChecked();
    if (cancel) await page.keyboard.press('Escape');
    else {
      const target = (await page.locator('[data-sortable-id="c"]').boundingBox())!;
      await page.mouse.move(target.x + 5, target.y + 5);
      await expect(page.locator('[data-comins-sortable-over]')).toHaveAttribute('data-comins-sortable-area', 'done');
      await page.mouse.up();
      await expect.poll(async () => (await fixtureState(page)).events.slice(-1)[0]).toBe('after:dropped:drop');
    }
    await expect(radio).toBeChecked();
    await expect(page.locator(markers)).toHaveCount(0);
    expect((await fixtureState(page)).events.slice(-1)[0]).toBe(cancel ? 'after:cancelled:escape' : 'after:dropped:drop');
  });
}
for (const callback of ['pull', 'accept']) {
  test(`cancelling inside ${callback} leaves no markers`, async ({ page }) => {
    await page.goto(`/vanilla/?cancel-${callback}`); await waitForFixture(page);
    if (callback === 'accept') {
      const drag = await beginDrag(page, 'todo', 'b');
      const box = (await page.locator('[data-sortable-id="c"]').boundingBox())!;
      await page.mouse.move(box.x + 10, box.y + 10);
      await expect(page.locator(markers)).toHaveCount(0);
      await drag.drop();
    } else {
      const box = (await page.locator('[data-sortable-id="b"]').boundingBox())!;
      await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down();
      await page.mouse.move(box.x + 20, box.y + 5); await page.mouse.up();
    }
    await expect(page.locator(markers)).toHaveCount(0);
    await expectIds(page, 'todo', ['a', 'b']);
  });
}
for (const action of ['delete', 'move']) test(`owner ${action} in onChange survives rollback including the dragged source`, async ({ page }) => {
  await page.goto(`/vanilla/?${action}-on-change`); await waitForFixture(page);
  const drag = await beginDrag(page, 'todo', 'b');
  await drag.moveBefore('done', 'c'); await drag.drop();
  await expectIds(page, 'todo', ['a']); await expectIds(page, 'done', ['c', 'd']);
  if (action === 'move') await expect(page.locator('[data-owner-area] > [data-sortable-id="b"]')).toHaveCount(1);
  else await expect(page.locator('[data-sortable-id="b"]')).toHaveCount(0);
  expect((await fixtureState(page)).events.filter((event) => event.startsWith('after:'))).toHaveLength(1);
  await expect(page.locator(markers)).toHaveCount(0);
  expect((await fixtureState(page)).events.slice(-1)[0]).toBe('after:cancelled:error');
});
for (const handler of [false, true]) {
  test(`Vue change exception errorHandler=${handler}`, async ({ page }) => {
    await page.goto(`/vue/${handler ? '?error-handler' : ''}`); await waitForFixture(page);
    await page.evaluate(() => window.__sortableFixture!.controls['callback-error']!());
    const drag = await beginDrag(page, 'todo', 'b'); await drag.moveBefore('done', 'c'); await drag.drop();
    await expect.poll(async () => (await fixtureState(page)).events.slice(-1)[0]).toBe(handler ? 'after:dropped:drop' : 'after:cancelled:error');
    await expectIds(page, 'todo', handler ? ['a'] : ['a', 'b']);
    await expectIds(page, 'done', handler ? ['b', 'c', 'd'] : ['c', 'd']);
    if (handler) await expect(page.locator('[data-vue-error-handled]')).toHaveCount(1);
    await expect(page.locator(markers)).toHaveCount(0);
  });
}
for (const axis of ['row', 'column']) for (const cross of [5, 25]) {
  test(`two-item auto flex ${axis} cross-axis=${cross}`, async ({ page }) => {
    await page.goto('/vanilla/'); await waitForFixture(page);
    await page.addStyleTag({ content: `[data-test-area="todo"] { display:flex; flex-direction:${axis}; gap:12px; width:240px; height:140px; align-items:flex-start } [data-test-area="todo"] > [data-sortable-id] { width:80px; height:40px; flex:none }` });
    const drag = await beginDrag(page, 'todo', 'b');
    const box = (await page.locator('[data-sortable-id="a"]').boundingBox())!;
    const point = axis === 'row' ? { x: box.x + 5, y: box.y + cross } : { x: box.x + cross, y: box.y + 5 };
    await page.mouse.move(point.x, point.y); await page.evaluate(() => new Promise(requestAnimationFrame)); await drag.drop();
    await expectIds(page, 'todo', ['b', 'a']);
    expect((await fixtureState(page)).events.slice(-1)[0]).toBe('after:dropped:drop');
    await expect(page.locator(markers)).toHaveCount(0);
  });
}
for (const grid of [false, true]) for (const whitespace of [true, false]) {
  test(`swap target whitespace=${whitespace} grid=${grid}`, async ({ page }) => {
    await page.goto(`/vanilla/?swap${grid ? '&grid' : ''}`); await waitForFixture(page);
    await page.addStyleTag({ content: '[data-test-scroll] { max-height:none; overflow:visible } [data-test-area="todo"] { min-height:220px; align-content:start }' });
    const drag = await beginDrag(page, 'todo', 'a');
    const box = (await page.locator(whitespace ? '[data-test-area="todo"]' : '[data-sortable-id="b"]').boundingBox())!;
    const point = { x: box.x + 20, y: whitespace ? box.y + box.height - 12 : box.y + 10 };
    expect(await page.evaluate(({ x, y, whitespace }) => {
      const hit = document.elementFromPoint(x, y);
      return whitespace ? hit?.getAttribute('data-test-area') : hit?.closest('[data-sortable-id]')?.getAttribute('data-sortable-id');
    }, { ...point, whitespace })).toBe(whitespace ? 'todo' : 'b');
    await page.mouse.move(point.x, point.y); await page.evaluate(() => new Promise(requestAnimationFrame)); await drag.drop();
    await expectIds(page, 'todo', ['b', 'a']);
    expect((await fixtureState(page)).lastOperation?.operation).toBe('swap');
    await expect(page.locator('[data-test-swap-id]')).toHaveAttribute('data-test-swap-id', 'b');
    expect((await fixtureState(page)).events.slice(-1)[0]).toBe('after:dropped:drop');
    await expect(page.locator(markers)).toHaveCount(0);
  });
}

test('30px scroll container respects both edges and its center', async ({ page }) => {
  await page.goto('/vanilla/'); await waitForFixture(page);
  await page.locator('[data-test-area="done"]').evaluate((area) => {
    const host = document.createElement('div');
    host.setAttribute('data-short-scroll', '');
    host.style.cssText = 'position:fixed;left:500px;top:100px;width:200px;height:30px;overflow-y:auto';
    area.before(host); host.append(area);
    (area as HTMLElement).style.cssText = 'height:300px;align-content:start';
    host.scrollTop = 50;
  });
  const drag = await beginDrag(page, 'todo', 'b');
  const scroll = page.locator('[data-short-scroll]');
  for (const [y, direction] of [[129, 1], [101, -1], [115, 0]]) {
    await page.mouse.move(450, 90);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await scroll.evaluate((host) => { host.scrollTop = 50; });
    expect(await page.evaluate((y) => document.elementFromPoint(550, y!)?.closest('[data-short-scroll]') !== null, y)).toBe(true);
    await page.mouse.move(550, y!);
    if (direction === 0) {
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      expect(await scroll.evaluate((host) => host.scrollTop)).toBe(50);
    } else {
      await expect.poll(() => scroll.evaluate((host) => Math.sign(host.scrollTop - 50))).toBe(direction);
    }
  }
  await page.keyboard.press('Escape'); await drag.drop();
  await expectIds(page, 'todo', ['a', 'b']);
  await expect(page.locator(markers)).toHaveCount(0);
  expect((await fixtureState(page)).events.slice(-1)[0]).toBe('after:cancelled:escape');
});
