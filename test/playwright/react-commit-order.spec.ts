import { expect, test, type Page } from '@playwright/test';
import { area, domIds, item, movePointerToDropTarget } from './helpers/drag.js';

// An option object created during render makes every commit update each area.
// All areas must already read the committed items when the first one updates.
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/react/?commit-order${query}`);
  await expect(item(page, 'a', 't1')).toBeVisible();
  return errors;
}

async function dragHandle(page: Page, sourceId: string, itemId: string, targetId: string, beforeId?: string): Promise<void> {
  const handle = await item(page, sourceId, itemId).locator('[data-test-handle]').boundingBox();
  if (handle === null) throw new Error('Missing drag handle');
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  // The press must land on the requested item; a copy drags a preview without its ID.
  expect(await page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    return [hit?.closest('[data-comins-sortable-area]')?.getAttribute('data-comins-sortable-area'),
      hit?.closest('[data-sortable-id]')?.getAttribute('data-sortable-id')];
  }, start)).toEqual([sourceId, itemId]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 12, start.y + 12);
  await expect(page.locator('[data-comins-sortable-dragging]')).toHaveCount(1);
  await expect(page.locator('[data-comins-sortable-dragging]')).toContainText(itemId);
  const target = beforeId === undefined ? area(page, targetId) : item(page, targetId, beforeId);
  const box = await target.boundingBox();
  if (box === null) throw new Error('Missing drop target');
  await movePointerToDropTarget(page, { x: box.x + 8, y: box.y + 4 }, targetId, beforeId);
  await page.mouse.up();
}

async function expectSettled(page: Page, errors: string[], expected: {
  a: string[]; b: string[]; after: string[]; changes: string[]; errors?: string[];
}): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__commitOrder?.after)).toEqual(expected.after);
  // Let a late React commit or unmount surface before reading the DOM.
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  expect(errors).toEqual(expected.errors ?? []);
  expect(await page.evaluate(() => window.__commitOrder)).toEqual({
    areas: { a: expected.a, b: expected.b }, changes: expected.changes, after: expected.after,
  });
  await expect(page.locator('#app > *')).not.toHaveCount(0);
  expect(await domIds(page, 'a')).toEqual(expected.a);
  expect(await domIds(page, 'b')).toEqual(expected.b);
  await expect(page.locator('[data-comins-sortable-dragging],[data-comins-sortable-placeholder],[data-comins-sortable-over]')).toHaveCount(0);
}

for (const [name, query, before, original, copied, copiedAgain] of [
  ['an empty area', '', undefined, [], ['t1-copy'], ['t1-copy-2', 't1-copy']],
  ['a filled area', '&filled', 'x1', ['x1', 'x2'], ['t1-copy', 'x1', 'x2'], ['t1-copy-2', 't1-copy', 'x1', 'x2']],
] as const) {
  test(`React copy into ${name} commits and leaves the source draggable`, async ({ page }) => {
    const errors = await open(page, query);
    await dragHandle(page, 'a', 't1', 'b', before);
    await expectSettled(page, errors, { a: ['t1'], b: [...copied], after: ['dropped/drop'], changes: ['copy'] });

    await dragHandle(page, 'a', 't1', 'b', 't1-copy');
    await expectSettled(page, errors, {
      a: ['t1'], b: [...copiedAgain], after: ['dropped/drop', 'dropped/drop'], changes: ['copy', 'copy'],
    });
  });

  test(`React copy into ${name} rolls back when state is not committed`, async ({ page }) => {
    const errors = await open(page, `${query}&mode=ignore`);
    for (const after of [['rejected/state-not-committed'], ['rejected/state-not-committed', 'rejected/state-not-committed']]) {
      await dragHandle(page, 'a', 't1', 'b', before);
      await expectSettled(page, errors, { a: ['t1'], b: [...original], after, changes: after.map(() => 'copy') });
    }
  });

  test(`React copy into ${name} rolls back when the setter throws`, async ({ page }) => {
    const errors = await open(page, `${query}&mode=throw`);
    for (const after of [['cancelled/error'], ['cancelled/error', 'cancelled/error']]) {
      await dragHandle(page, 'a', 't1', 'b', before);
      await expectSettled(page, errors, {
        a: ['t1'], b: [...original], after, changes: [], errors: after.map((_, index) => `fixture setter error ${index + 1}`),
      });
    }
  });
}

for (const [name, query] of [
  ['stable options', '&stable-options'],
  ['the destination rendered first', '&destination-first'],
] as const) {
  test(`React copy commits with ${name}`, async ({ page }) => {
    const errors = await open(page, query);
    await dragHandle(page, 'a', 't1', 'b');
    await expectSettled(page, errors, { a: ['t1'], b: ['t1-copy'], after: ['dropped/drop'], changes: ['copy'] });
  });
}

test('React move commits with options recreated on render', async ({ page }) => {
  const errors = await open(page, '&pull=move&filled');
  await dragHandle(page, 'a', 't1', 'b', 'x1');
  await expectSettled(page, errors, { a: [], b: ['t1', 'x1', 'x2'], after: ['dropped/drop'], changes: ['transfer'] });
});

for (const [name, control] of [
  ['the application adds an item without a drag', 'append'],
  ['the group is renamed in the same render as an added item', 'regroup'],
] as const) {
  test(`React keeps the root when ${name}`, async ({ page }) => {
    const errors = await open(page, '');
    await page.locator(`[data-test-${control}]`).click();
    await expectSettled(page, errors, { a: ['t1'], b: ['added'], after: [], changes: [] });
  });
}

declare global {
  interface Window {
    __commitOrder?: { areas: Record<'a' | 'b', string[]>; changes: string[]; after: string[] };
  }
}
