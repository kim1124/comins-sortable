import { expect, test, type Page } from '@playwright/test';
import { beginDrag, domIds, expectIds, item, movePointerToDropTarget, waitForFixture } from './helpers/drag.js';

const markers = '[data-comins-sortable-placeholder], [data-comins-sortable-dragging], [data-comins-sortable-over], [data-comins-sortable-rejection]';

type Box = [number, number];

async function open(page: Page, query: Record<string, string>): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/vanilla/?${new URLSearchParams({ case: 'list', ...query }).toString()}`);
  await page.waitForFunction(() => window.__patchFixture !== undefined);
  return errors;
}

function boxes(page: Page, ids: readonly string[]): Promise<Box[]> {
  return page.evaluate((names) => names.map((id) => {
    const { x, y } = document.querySelector(`[data-sortable-id="${id}"]:not([data-comins-sortable-dragging])`)!
      .getBoundingClientRect();
    return [Math.round(x), Math.round(y)] as Box;
  }), ids);
}

function areaSize(page: Page): Promise<[number, number]> {
  return page.evaluate(() => {
    const { width, height } = document.querySelector('[data-comins-sortable-area="list"]')!.getBoundingClientRect();
    return [Math.round(width), Math.round(height)] as [number, number];
  });
}

/** Presses on the source item, confirms that the pointer hit it, and starts the drag. */
async function pressSource(page: Page, id: string): Promise<void> {
  const box = (await item(page, 'list', id).boundingBox())!;
  const point = { x: box.x + 20, y: box.y + box.height / 2 };
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)
    ?.closest('[data-sortable-id]')?.getAttribute('data-sortable-id'), point);
  expect(hit).toBe(id);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 10, point.y + 2, { steps: 2 });
  await expect(item(page, 'list', id)).toHaveAttribute('data-comins-sortable-dragging', '');
}

/** Moves before `beforeId`; the helper re-aims until the live hit and the placeholder agree. */
async function moveBefore(page: Page, beforeId: string): Promise<void> {
  const box = (await item(page, 'list', beforeId).boundingBox())!;
  await movePointerToDropTarget(page, { x: box.x + 4, y: box.y + 4 }, 'list', beforeId);
}

async function expectDropped(page: Page, errors: string[], start: string, order: string[]): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['dropped/drop']);
  const { starts, changes } = await page.evaluate(() => window.__patchFixture!);
  expect(starts).toEqual([`list/${start}`]);
  expect(changes.map((change) => change.operation)).toEqual(['reorder']);
  expect(changes[0]!.orders.find((entry) => entry.areaId === 'list')?.itemIds).toEqual(order);
  expect(await domIds(page, 'list')).toEqual(order);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
}

const block = 'display: block; padding: 12px;';

/** Loads the public `styles.css`, which turns the item margins into placeholder margins. */
function withStyles(page: Page): Promise<unknown> {
  return page.addStyleTag({ path: 'src/styles.css' });
}

/** Records the nodes that the drag adds to the list, to show that it adds no probes. */
function watchAdded(page: Page): Promise<void> {
  return page.evaluate(() => {
    const added: string[] = [];
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          // The placeholder moves and the item is put back on drop; anything else is a probe.
          if (node instanceof Element && node.hasAttribute('data-comins-sortable-placeholder')) continue;
          if (node instanceof Element && node.hasAttribute('data-sortable-id')) continue;
          added.push(node.nodeName);
        }
      }
    }).observe(document.querySelector('[data-comins-sortable-area="list"]')!, { childList: true, subtree: true });
    (window as unknown as { __added: string[] }).__added = added;
  });
}

function addedNodes(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __added: string[] }).__added);
}

function placeholderInlineMargin(page: Page): Promise<string> {
  return page.locator('[data-comins-sortable-placeholder]').evaluate((element) => (element as HTMLElement).style.margin);
}

for (const [name, query] of [
  ['a bottom margin', { css: `${block} margin-bottom: 8px;` }],
  ['top and bottom margins that collapse', { css: `${block} margin: 8px 0 6px;` }],
  ['a gap and a margin', { css: `${block} margin-bottom: 4px;`, list: 'display:flex;flex-direction:column;gap:8px' }],
  ['a gap only', { css: block, list: 'display:flex;flex-direction:column;gap:8px' }],
  ['grid cells with margins', { css: `${block} margin: 6px;`, list: 'display:grid;grid-template-columns:repeat(3,100px)' }],
  ['a row with a right margin', { row: '', css: 'padding: 12px; margin-right: 10px;' }],
] as const) {
  test(`the other items keep their places while an item ${name} is dragged`, async ({ page }) => {
    const errors = await open(page, query);
    await withStyles(page);
    await watchAdded(page);
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const places = await boxes(page, ids);
    const initialSize = await areaSize(page);
    const inlineStyle = () => item(page, 'list', 'c').evaluate((element) => (element as HTMLElement).style.cssText);
    const initialStyle = await inlineStyle();
    await pressSource(page, 'c');
    const atStart = await boxes(page, ['a', 'b', 'd', 'e']);
    const placeholderAtStart = await page.locator('[data-comins-sortable-placeholder]').evaluate((element) => {
      const { x, y } = element.getBoundingClientRect();
      return [Math.round(x), Math.round(y)] as Box;
    });
    expect({ atStart, placeholderAtStart, size: await areaSize(page) })
      .toEqual({ atStart: [places[0], places[1], places[3], places[4]], placeholderAtStart: places[2], size: initialSize });
    // Only custom properties are written, never a margin of the placeholder itself.
    expect(await placeholderInlineMargin(page)).toBe('');
    await moveBefore(page, 'a');
    // Each item now sits where the item before it was.
    expect(await boxes(page, ['a', 'b', 'd', 'e'])).toEqual([places[1], places[2], places[3], places[4]]);
    expect(await areaSize(page)).toEqual(initialSize);
    await page.mouse.up();
    await expectDropped(page, errors, 'c', ['c', 'a', 'b', 'd', 'e']);
    expect(await boxes(page, ['c', 'a', 'b', 'd', 'e'])).toEqual(places);
    expect(await inlineStyle()).toBe(initialStyle);
    expect(await addedNodes(page)).toEqual([]);
  });
}

test('a zero margin that the application gives the placeholder class stays zero', async ({ page }) => {
  const errors = await open(page, { css: `${block} margin-bottom: 8px;`, placeholder: 'margin: 0;' });
  await withStyles(page);
  await pressSource(page, 'c');
  const placeholder = page.locator('[data-comins-sortable-placeholder]');
  await expect(placeholder).toHaveCSS('margin-bottom', '0px');
  expect(await placeholderInlineMargin(page)).toBe('');
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['dropped/drop']);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a margin that the application gives the placeholder class wins over the margin of the item', async ({ page }) => {
  const errors = await open(page, { css: `${block} margin-bottom: 8px;`, placeholder: 'margin: 3px 0 20px;' });
  await withStyles(page);
  await pressSource(page, 'c');
  const placeholder = page.locator('[data-comins-sortable-placeholder]');
  await expect(placeholder).toHaveCSS('margin-top', '3px');
  await expect(placeholder).toHaveCSS('margin-bottom', '20px');
  await moveBefore(page, 'a');
  await expect(placeholder).toHaveCSS('margin-bottom', '20px');
  await page.mouse.up();
  await expectDropped(page, errors, 'c', ['c', 'a', 'b', 'd', 'e']);
});

// A rule equal to the default margin of the tag cannot be told from no rule by its value,
// so these must hold with and without the public stylesheet.
for (const [name, rule, bottom] of [
  ['a rule that names the tag and the placeholder class', 'div.patch-placeholder { margin: 0; }', '0px'],
  ['a rule for the placeholder attribute', '[data-comins-sortable-placeholder] { margin: 0 0 2px; }', '2px'],
] as const) {
  for (const styles of [true, false]) {
    test(`${name} keeps its margin ${styles ? 'with' : 'without'} the public stylesheet`, async ({ page }) => {
      const errors = await open(page, { css: `${block} margin-bottom: 8px;` });
      if (styles) await withStyles(page);
      await page.addStyleTag({ content: rule });
      await pressSource(page, 'c');
      const placeholder = page.locator('[data-comins-sortable-placeholder]');
      await expect(placeholder).toHaveCSS('margin-top', '0px');
      await expect(placeholder).toHaveCSS('margin-bottom', bottom);
      await moveBefore(page, 'a');
      await expect(placeholder).toHaveCSS('margin-bottom', bottom);
      expect(await placeholderInlineMargin(page)).toBe('');
      await page.mouse.up();
      await expectDropped(page, errors, 'c', ['c', 'a', 'b', 'd', 'e']);
    });
  }
}

test('without the public stylesheet the placeholder keeps the margin it had before', async ({ page }) => {
  const errors = await open(page, { css: `${block} margin-bottom: 8px;` });
  await watchAdded(page);
  await pressSource(page, 'c');
  await expect(page.locator('[data-comins-sortable-placeholder]')).toHaveCSS('margin-bottom', '0px');
  expect(await placeholderInlineMargin(page)).toBe('');
  await moveBefore(page, 'a');
  await page.mouse.up();
  await expectDropped(page, errors, 'c', ['c', 'a', 'b', 'd', 'e']);
  expect(await addedNodes(page)).toEqual([]);
});

test('the placeholder takes an inline margin that the item had before the drag', async ({ page }) => {
  const errors = await open(page, { css: block, first: 'margin-bottom: 8px;' });
  await withStyles(page);
  const [b, c] = await boxes(page, ['b', 'c']);
  await pressSource(page, 'a');
  await expect(page.locator('[data-comins-sortable-placeholder]')).toHaveCSS('margin-bottom', '8px');
  expect(await boxes(page, ['b', 'c'])).toEqual([b, c]);
  await moveBefore(page, 'c');
  await page.mouse.up();
  await expectDropped(page, errors, 'a', ['b', 'a', 'c', 'd', 'e']);
  expect(await item(page, 'list', 'a').evaluate((element) => (element as HTMLElement).style.marginBottom)).toBe('8px');
});

for (const adapter of ['vanilla', 'react', 'vue', 'svelte'] as const) {
  test(`${adapter}: the placeholder keeps the margin of the item in its own and in another area`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/${adapter}/`);
    await waitForFixture(page);
    await withStyles(page);
    // The placeholder has no item attribute, so this rule reaches only the items.
    await page.addStyleTag({ content: '[data-comins-sortable-area] > [data-sortable-id] { margin-bottom: 8px; }' });
    const top = (areaId: string, id: string) => item(page, areaId, id)
      .evaluate((element) => element.getBoundingClientRect().top);
    const [a, b, c] = [await top('todo', 'a'), await top('todo', 'b'), await top('done', 'c')];
    const pitch = b - a;
    const drag = await beginDrag(page, 'todo', 'a');
    expect(await top('todo', 'b')).toBeCloseTo(b, 0);
    await drag.moveBefore('done', 'c');
    await expect(page.locator('[data-comins-sortable-placeholder]')).toHaveCSS('margin-bottom', '8px');
    expect(await top('done', 'c')).toBeCloseTo(c + pitch, 0);
    await drag.drop();
    await expectIds(page, 'todo', ['b']);
    await expectIds(page, 'done', ['a', 'c', 'd']);
    await expect(page.locator(markers)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
