import { expect, test, type Page } from '@playwright/test';
import { beginDrag, domIds, item, movePointerToDropTarget, waitForFrameworkRender } from './helpers/drag.js';

const markers = '[data-comins-sortable-placeholder], [data-comins-sortable-dragging], [data-comins-sortable-over], [data-comins-sortable-rejection]';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function openVanilla(page: Page, query: string): Promise<string[]> {
  const errors = collectErrors(page);
  await page.goto(`/vanilla/?${query}`);
  await page.waitForFunction(() => window.__patchFixture !== undefined);
  return errors;
}

/** Checks the started item, termination reason, reported orders, DOM order and cleanup. */
async function expectDrop(page: Page, errors: string[], start: string, orders: Record<string, string[]>, operation?: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['dropped/drop']);
  const { starts, changes } = await page.evaluate(() => window.__patchFixture!);
  expect(starts).toEqual([start]);
  expect(changes.map((change) => change.operation)).toEqual(operation === undefined ? [] : [operation]);
  if (operation !== undefined) {
    expect(Object.fromEntries(changes[0]!.orders.map((order) => [order.areaId, order.itemIds]))).toEqual(orders);
  }
  for (const [areaId, ids] of Object.entries(orders)) expect(await domIds(page, areaId)).toEqual(ids);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
}

test.describe('board whose columns and cards use different groups', () => {
  test('a card reorders inside its column', async ({ page }) => {
    const errors = await openVanilla(page, 'case=board');
    const drag = await beginDrag(page, 'todo', 'c');
    await drag.moveBefore('todo', 'a');
    await drag.drop();
    await expectDrop(page, errors, 'todo/c', { todo: ['c', 'a', 'b'] }, 'reorder');
  });

  test('a card transfers to another column', async ({ page }) => {
    const errors = await openVanilla(page, 'case=board');
    const drag = await beginDrag(page, 'todo', 'a');
    await drag.moveBefore('done', 'y');
    await drag.drop();
    await expectDrop(page, errors, 'todo/a', { todo: ['b', 'c'], done: ['x', 'a', 'y', 'z'] }, 'transfer');
    expect(await domIds(page, 'board')).toEqual(['todo', 'done']);
  });

  for (const [source, target, card, side] of [['todo', 'done', 'y', 0.9], ['done', 'todo', 'b', 0.1]] as const) {
    test(`column ${source} moves while the pointer is over a card of ${target}`, async ({ page }) => {
      const errors = await openVanilla(page, 'case=board');
      const drag = await beginDrag(page, 'board', source, { handle: '[data-column-header]' });
      const box = (await item(page, target, card).boundingBox())!;
      const point = { x: box.x + box.width * side, y: box.y + box.height / 2 };
      // The columns trade places as soon as the move is accepted, so record what is
      // under the pointer when it arrives instead of looking after the layout changed.
      await page.evaluate(() => document.addEventListener('pointermove', (event) => {
        document.documentElement.dataset.testHitCard = document.elementFromPoint(event.clientX, event.clientY)
          ?.closest('[data-card]')?.getAttribute('data-sortable-id') ?? '';
      }, { capture: true, once: true }));
      await page.mouse.move(point.x, point.y);
      await expect(page.locator('html')).toHaveAttribute('data-test-hit-card', card);
      await expect.poll(() => page.evaluate(() => Array.from(
        document.querySelectorAll('[data-comins-sortable-area="board"] > :not([data-comins-sortable-dragging])'),
        (element) => element.getAttribute('data-sortable-id') ?? 'placeholder',
      ))).toEqual(source === 'todo' ? ['done', 'placeholder'] : ['placeholder', 'todo']);
      await expect(page.locator('[data-comins-sortable-rejection]')).toHaveCount(0);
      await drag.drop();
      await expectDrop(page, errors, `board/${source}`, { board: ['done', 'todo'] }, 'reorder');
      expect(await domIds(page, 'todo')).toEqual(['a', 'b', 'c']);
      expect(await domIds(page, 'done')).toEqual(['x', 'y', 'z']);
    });
  }
});

test('a card list that takes every group can still refuse a column', async ({ page }) => {
  const errors = await openVanilla(page, 'case=board&reject-columns');
  const drag = await beginDrag(page, 'board', 'todo', { handle: '[data-column-header]' });
  const box = (await item(page, 'done', 'y').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await expect(page.locator('[data-comins-sortable-rejection="not-accepted"]')).not.toHaveCount(0);
  await drag.drop();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['rejected/not-accepted']);
  expect(await page.evaluate(() => window.__patchFixture!.changes)).toEqual([]);
  expect(await domIds(page, 'board')).toEqual(['todo', 'done']);
  await expect(page.locator(markers)).toHaveCount(0);

  const card = await beginDrag(page, 'todo', 'a');
  await card.moveBefore('done', 'y');
  await card.drop();
  await expect.poll(() => domIds(page, 'done')).toEqual(['x', 'a', 'y', 'z']);
  expect(errors).toEqual([]);
});

for (const contained of [false, true]) {
  test(`positions written by the application during a drag survive later moves (contained=${contained})`, async ({ page }) => {
    const errors = await openVanilla(page, 'case=list');
    if (contained) await page.addStyleTag({ content: 'main { transform: translateX(10px); }' });
    const source = item(page, 'list', 'a');
    await source.evaluate((element) => { (element as HTMLElement).style.top = '5px'; });
    const drag = await beginDrag(page, 'list', 'a');
    // The values must differ from the ones that the drag wrote, or nobody can tell them apart.
    const dragged = await source.evaluate((element) => {
      const { style } = element as HTMLElement;
      const before = [style.left, style.top];
      style.left = '71px';
      style.top = '73px';
      return before;
    });
    expect(dragged).not.toContain('71px');
    expect(dragged).not.toContain('73px');
    await drag.moveBefore('list', 'd');
    await drag.drop();
    await expectDrop(page, errors, 'list/a', { list: ['b', 'c', 'a', 'd', 'e'] }, 'reorder');
    expect(await source.evaluate((element) => {
      const { left, top, transform, position, width } = (element as HTMLElement).style;
      return { left, top, transform, position, width };
    })).toEqual({ left: '71px', top: '73px', transform: '', position: '', width: '' });
  });
}

for (const ending of ['drop', 'escape']) {
  test(`styles that drag callbacks write last only for the drag (${ending})`, async ({ page }) => {
    const errors = await openVanilla(page, 'case=list');
    const source = item(page, 'list', 'a');
    await source.evaluate((element) => { (element as HTMLElement).style.cssText = 'z-index: 2; transform: scale(1);'; });
    await page.evaluate(() => {
      const dragged = () => document.querySelector<HTMLElement>('[data-sortable-id="a"][data-comins-sortable-dragging]')!;
      window.__patchFixture!.onDragStart = () => {
        Object.assign(dragged().style, { transform: 'rotate(2deg)', zIndex: '50', width: '120px', transition: 'opacity 1s' });
      };
      window.__patchFixture!.onDrag = () => { dragged().style.transform += ' rotate(2deg)'; };
    });
    const drag = await beginDrag(page, 'list', 'a');
    await drag.moveBefore('list', 'd');
    // Placing the item writes the position again after onDrag, so end with a move that does not.
    const box = (await page.locator('[data-comins-sortable-placeholder]').boundingBox())!;
    await page.mouse.move(box.x + 12, box.y + box.height / 2);
    await waitForFrameworkRender(page);
    expect(await source.evaluate((element) => (element as HTMLElement).style.transform)).toContain('rotate(2deg)');
    expect(await source.evaluate((element) => (element as HTMLElement).style.zIndex)).toBe('50');
    if (ending === 'escape') await page.keyboard.press('Escape');
    await drag.drop();
    await expect.poll(() => page.evaluate(() => window.__patchFixture!.after.length)).toBe(1);
    expect(errors).toEqual([]);
    expect(await source.evaluate((element) => {
      const { transform, zIndex, width, transition } = (element as HTMLElement).style;
      return { transform, zIndex, width, transition };
    })).toEqual({ transform: 'scale(1)', zIndex: '2', width: '', transition: '' });
  });
}

/** Starts a drag where beginDrag cannot: on a link, or with an overlay that only hides the item. */
async function pressAndMove(page: Page, id: string): Promise<void> {
  const box = (await item(page, 'list', id).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 2 });
  await expect(page.locator('[data-comins-sortable-dragging]')).toHaveCount(1);
}

async function moveBefore(page: Page, id: string): Promise<void> {
  const box = (await item(page, 'list', id).boundingBox())!;
  await movePointerToDropTarget(page, { x: box.x + 4, y: box.y + 4 }, 'list', id);
}

for (const [query, time] of [
  ['case=list', 'drag'], ['case=list', 'change'], ['case=list&overlay', 'drag'], ['case=list&overlay', 'change'],
] as const) {
  for (const [name, before, during, after] of [
    ['one part', 'margin-bottom: 8px; transition-duration: 2s;', {}, { marginTop: '', marginBottom: '8px', transitionDuration: '2s', transitionProperty: '' }],
    ['a shorthand', 'margin: 4px; transition: opacity 2s linear;', {}, { margin: '4px', transition: 'opacity 2s linear' }],
    ['a shorthand with a variable', '--gap: 6px; margin: var(--gap);', {}, { margin: 'var(--gap)' }],
    ['one part that the application changes', 'margin-top: 3px; margin-bottom: 8px;', { marginBottom: '12px' }, { marginTop: '3px', marginRight: '', marginBottom: '12px' }],
    ['one part that the application sets to zero', 'margin-bottom: 8px;', { marginBottom: '0px' }, { marginTop: '', marginBottom: '0px' }],
    ['one part that the application removes', 'margin-top: 3px; margin-bottom: 8px;', { marginBottom: '' }, { marginTop: '3px', marginBottom: '' }],
    ['a variable of which the application changes one part', '--gap: 6px; margin: var(--gap);', { marginBottom: '12px' }, { computed: '6px 6px 12px', marginBottom: '12px' }],
    ['a shorthand that the application replaces', 'margin: 0px 8px; transition: transform 2s linear;', { margin: '0px 5px', transition: 'opacity 2s' }, { margin: '0px 5px', transition: 'opacity 2s' }],
    ['a shorthand that the application turns off', 'margin: 8px; transition: transform 2s linear;', { margin: '0px', transition: 'none' }, { margin: '0px', transition: 'none' }],
    ['a delayed shorthand that the application replaces without a delay', 'transition: transform 2s linear 1s;', { transition: 'opacity 2s linear 0ms' }, { transitionProperty: 'opacity', transitionDuration: '2s', transitionTimingFunction: 'linear', transitionDelay: '0s' }],
    ['a shorthand that the application replaces without a duration', 'transition: transform 2s linear 1s;', { transition: 'opacity 0ms' }, { transitionProperty: 'opacity', transitionDuration: '0s', transitionDelay: '0s' }],
    ['nothing until the application writes a shorthand', '', { margin: '0px', transition: 'opacity 2s' }, { margin: '0px', transition: 'opacity 2s' }],
    ['a shorthand that the application removes', '--gap: 6px; margin: var(--gap); transition: opacity 2s;', { margin: '', transition: '' }, { margin: '', marginTop: '', transition: '', transitionDuration: '' }],
    ['a shorthand that the application replaces with a variable', '--gap: 6px; margin: 8px;', { margin: 'var(--gap)' }, { margin: 'var(--gap)' }],
  ] as const) {
    test(`margin and transition written as ${name} survive a drag (${query}, written at ${time})`, async ({ page }) => {
      const errors = await openVanilla(page, query);
      const source = item(page, 'list', 'a');
      await source.evaluate((element, css) => { (element as HTMLElement).style.cssText = css; }, before);
      await pressAndMove(page, 'a');
      await source.evaluate((element, [styles, when]) => {
        const write = (): void => { Object.assign((element as HTMLElement).style, styles); };
        if (when === 'drag') write();
        else window.__patchFixture!.onChange = write;
      }, [during, time] as const);
      await moveBefore(page, 'd');
      await page.mouse.up();
      await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['dropped/drop']);
      expect(errors).toEqual([]);
      expect(await source.evaluate((element, names) => Object.fromEntries(names.map((property) => [
        property,
        // Browsers keep or change the unit of a zero time.
        property === 'computed' ? getComputedStyle(element).margin : (element as HTMLElement).style[property as 'margin'].replace(/^0ms$/, '0s'),
      ])), Object.keys(after))).toEqual(after);
    });
  }
}

const block = 'display: block; padding: 12px;';
const inlineBlock = 'display: inline-block; box-sizing: border-box; width: 60px; padding: 12px 0;';
for (const [name, query] of [
  ['links styled as blocks', { tag: 'a', css: block }],
  ['spans styled as flex rows', { tag: 'span', css: block.replace('block', 'flex') }],
  ['blocks', { css: block }],
  ['links with a placeholder that the application shows', { tag: 'a', css: block, placeholder: 'display: grid;' }],
  ['links in a row', { tag: 'a', css: inlineBlock }],
  ['blocks styled as inline blocks', { css: inlineBlock }],
  ['aligned inline blocks', { css: `${inlineBlock} vertical-align: middle;` }],
  ['links in a flex row', { row: '', tag: 'a', css: 'padding: 12px;' }],
] as const) {
  test(`the other items make room for a dragged item among ${name}`, async ({ page }) => {
    const errors = await openVanilla(page, new URLSearchParams({ case: 'list', ...query }).toString());
    // The items around the dragged one, in the order of their places.
    const boxes = (ids: readonly string[]) => page.evaluate((names) => names.map((id) => {
      const { x, y } = document.querySelector(`[data-sortable-id="${id}"]`)!.getBoundingClientRect();
      return [Math.round(x), Math.round(y)];
    }), ids);
    const places = await boxes(['a', 'b', 'c', 'd', 'e']);
    const height = () => page.evaluate(() => document.querySelector('[data-comins-sortable-area="list"]')!.getBoundingClientRect().height);
    const initialHeight = await height();
    await pressAndMove(page, 'c');
    expect(await boxes(['a', 'b', 'd', 'e'])).toEqual([places[0], places[1], places[3], places[4]]);
    await moveBefore(page, 'a');
    expect(await boxes(['a', 'b', 'd', 'e'])).toEqual([places[1], places[2], places[3], places[4]]);
    expect(await height()).toBeCloseTo(initialHeight, 1);
    const shown = await page.locator('[data-comins-sortable-placeholder]').evaluate((element) => getComputedStyle(element).display);
    if ('placeholder' in query) expect(shown).toBe('grid');
    await page.mouse.up();
    await expectDrop(page, errors, 'list/c', { list: ['c', 'a', 'b', 'd', 'e'] }, 'reorder');
  });
}

for (const tag of ['a', 'div']) test(`a placeholder class that the application shows as a block stays a block (${tag})`, async ({ page }) => {
  await openVanilla(page, new URLSearchParams({ case: 'list', tag, css: inlineBlock, placeholder: 'display: block;' }).toString());
  await pressAndMove(page, 'c');
  await expect(page.locator('[data-comins-sortable-placeholder]')).toHaveCSS('display', 'block');
  await page.mouse.up();
});

// Keeps the edges of the list on whole pixels, as mouse events can round their coordinates.
const wholePixels = 'list=position:absolute;margin:0;left:100px;top:100px;width:400px;height:300px';

for (const [name, query, id, edge, offset, beside, order] of [
  ['5px above a list', '', 'c', 'top', 5, false, 'cabde'],
  ['30px above a list', '', 'c', 'top', 30, false, 'cabde'],
  ['36px above a list', '', 'c', 'top', 36, false, null],
  ['30px below a list', '', 'c', 'bottom', 30, false, 'abdec'],
  ['36px below a list', '', 'c', 'bottom', 36, false, null],
  ['above and beside a list', '', 'c', 'top', 5, true, null],
  ['30px left of a row', 'row', 'c', 'left', 30, false, 'cabde'],
  ['30px right of a row', 'row', 'c', 'right', 30, false, 'abdec'],
  ['36px left of a row', 'row', 'c', 'left', 36, false, null],
  ['above a row', 'row', 'c', 'top', 5, false, null],
  ['above a list that refuses the first place', 'refuse-first', 'c', 'top', 5, false, null],
  ['above a list whose first item is hidden', 'hidden=a', 'c', 'top', 5, false, 'acbde'],
  ['between two lists', 'above', 'c', 'top', 8, false, 'cabde'],
  ['exactly 32px above a list', `${wholePixels}`, 'c', 'top', 32, false, 'cabde'],
  ['33px above a list', `${wholePixels}`, 'c', 'top', 33, false, null],
  ['exactly 32px below a list', `${wholePixels}`, 'c', 'bottom', 32, false, 'abdec'],
  ['33px below a list', `${wholePixels}`, 'c', 'bottom', 33, false, null],
  ['exactly 32px left of a row', `row&${wholePixels}`, 'c', 'left', 32, false, 'cabde'],
  ['33px left of a row', `row&${wholePixels}`, 'c', 'left', 33, false, null],
  ['exactly 32px right of a row', `row&${wholePixels}`, 'c', 'right', 32, false, 'abdec'],
  ['33px right of a row', `row&${wholePixels}`, 'c', 'right', 33, false, null],
] as const) {
  for (const steps of [1, 12]) {
    test(`releasing ${name} ends as the placeholder shows (${steps} steps)`, async ({ page }) => {
      const errors = await openVanilla(page, `case=list&${query}`);
      // Firefox sends no mouse events for points outside the viewport.
      await page.addStyleTag({ content: 'body { padding-top: 60px }' });
      const drag = await beginDrag(page, 'list', id);
      const list = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
      const isVertical = edge === 'top' || edge === 'bottom';
      const past = edge === 'top' ? list.y - offset
        : edge === 'bottom' ? list.y + list.height + offset
          : edge === 'left' ? list.x - offset : list.x + list.width + offset;
      const across = isVertical ? (beside ? list.x - 5 : list.x + 40) : list.y + list.height / 2;
      const placeholder = page.locator('[data-comins-sortable-placeholder]');
      const shown = () => placeholder.evaluate((element) => Array.from(element.parentElement!.children)
        .filter((child) => !child.hasAttribute('data-comins-sortable-dragging'))
        .map((child) => child === element ? 'c' : child.getAttribute('data-sortable-id')).join(''));
      // A move inside the list shows that it is the destination before the pointer leaves it.
      // The item is not at an end yet, so leaving the list has to move it.
      await drag.moveBefore('list', 'e');
      await expect(placeholder).toBeVisible();
      await expect.poll(shown).toBe('abdce');
      await page.evaluate(() => window.addEventListener('pointermove', ({ clientX, clientY }) => {
        document.documentElement.dataset.pointer = `${clientX},${clientY}`;
      }, true));
      const [x, y] = isVertical ? [across, past] : [past, across];
      await page.mouse.move(x, y, { steps });
      await waitForFrameworkRender(page);
      if (query.endsWith(wholePixels)) await expect(page.locator('html')).toHaveAttribute('data-pointer', `${x},${y}`);
      if (order === null) {
        await expect(placeholder).toBeHidden();
      } else {
        await expect(placeholder).toBeVisible();
        expect(await shown()).toBe(order);
      }
      await page.mouse.up();
      if (order === null) {
        await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual([
          query === 'refuse-first' ? expect.stringMatching(/outside|not-accepted/) : 'cancelled/outside',
        ]);
        expect(await domIds(page, 'list')).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(await page.evaluate(() => window.__patchFixture!.changes)).toEqual([]);
        await expect(page.locator(markers)).toHaveCount(0);
        expect(errors).toEqual([]);
      } else {
        await expectDrop(page, errors, 'list/c', { list: [...order] }, 'reorder');
      }
    });
  }
}

for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
  test(`stopping exactly on the ${edge} edge of a list does not end the drop there`, async ({ page }) => {
    const isVertical = edge === 'top' || edge === 'bottom';
    const errors = await openVanilla(page, `case=list${isVertical ? '' : '&row'}`);
    // Whole pixels, so that the pointer can stop on the edge itself.
    await page.locator('[data-comins-sortable-area="list"]').evaluate((list) => {
      (list as HTMLElement).style.cssText += 'box-sizing:border-box;position:absolute;left:300px;top:200px;width:600px;height:400px;align-content:start';
    });
    await beginDrag(page, 'list', 'c');
    const at = (offset: number): [number, number] => ({
      top: [340, 200 - offset], bottom: [340, 600 + offset], left: [300 - offset, 230], right: [900 + offset, 230],
    } as Record<string, [number, number]>)[edge]!;
    for (const offset of [-4, 0, 5]) {
      await page.mouse.move(...at(offset));
      await waitForFrameworkRender(page);
      await expect(page.locator('[data-comins-sortable-placeholder]')).toBeVisible();
    }
    await page.mouse.up();
    const isStart = edge === 'top' || edge === 'left';
    await expectDrop(page, errors, 'list/c', { list: isStart ? ['c', 'a', 'b', 'd', 'e'] : ['a', 'b', 'd', 'e', 'c'] }, 'reorder');
  });
}

for (const [name, query, id, edge, order] of [
  ['the end behind a hidden item', 'ids=abhs&hidden=h', 's', 'bottom', 'abhs'],
  ['the start before a hidden item', 'ids=shab&hidden=h', 's', 'top', 'shab'],
] as const) {
  test(`going past ${name} without passing a visible item changes nothing`, async ({ page }) => {
    const errors = await openVanilla(page, `case=list&${query}`);
    await beginDrag(page, 'list', id);
    const list = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
    await page.mouse.move(list.x + 40, edge === 'top' ? list.y - 5 : list.y + list.height + 5, { steps: 4 });
    await waitForFrameworkRender(page);
    await page.mouse.up();
    await expectDrop(page, errors, `list/${id}`, { list: [...order] });
  });
}

for (const [name, query, id, edge] of [
  ['bottom to top', 'ids=ab&list=display:flex;flex-direction:column-reverse', 'a', 'top'],
  ['bottom to top', 'ids=ab&list=display:flex;flex-direction:column-reverse', 'a', 'bottom'],
  ['right to left', 'row&ids=ab&list=direction:rtl', 'a', 'right'],
  ['right to left', 'row&ids=ab&list=direction:rtl', 'b', 'left'],
  ['line to line', 'row&list=flex-wrap:wrap;width:300px', 'c', 'right'],
  ['line to line with one item left on the last', 'row&ids=abc&list=flex-wrap:wrap;width:230px', 'c', 'right'],
  ['line to line with one item each', 'row&ids=abc&list=flex-wrap:wrap;width:150px', 'a', 'bottom'],
  ['line to line among tall inline blocks', 'ids=abcd&css=display:inline-block;width:80px;height:120px&list=width:220px', 'a', 'bottom'],
  ['line to line from right to left', 'ids=abcd&css=display:inline-block;width:80px;height:120px&list=width:220px;direction:rtl', 'a', 'bottom'],
  ['line to line at the right', 'ids=abcd&css=display:inline-block;width:80px;height:40px&list=width:200px;text-align:right', 'd', 'right'],
  ['column to column', 'ids=abcd&css=width:80px;height:40px&list=display:grid;grid-template-rows:auto auto;grid-auto-flow:column;justify-content:start;width:300px', 'd', 'right'],
  ['column to column', 'ids=abcd&css=width:80px;height:40px&list=display:grid;grid-template-rows:auto auto;grid-auto-flow:column;justify-content:start;width:300px', 'd', 'bottom'],
  ['line to line with one item left on each', 'ids=abc&css=display:inline-block;width:80px;height:40px&list=width:200px', 'b', 'top'],
  ['line to line with one item left on each', 'ids=abc&css=display:inline-block;width:80px;height:40px&list=width:200px', 'b', 'bottom'],
  ['line to line in a grid', 'ids=abc&css=width:80px;height:40px&list=display:grid;grid-template-columns:80px 80px;width:200px', 'b', 'bottom'],
  ['line to line around the center', 'ids=abc&css=display:inline-block;width:80px;height:40px&list=width:200px;text-align:center', 'a', 'bottom'],
  ['bottom to top with only this item', 'ids=a&list=display:flex;flex-direction:column-reverse', 'a', 'top'],
  ['right to left with only this item', 'ids=a&css=display:inline-block;width:80px&list=direction:rtl', 'a', 'top'],
] as const) {
  test(`going past the ${edge} of a list that runs from ${name} still cancels the move of ${id}`, async ({ page }) => {
    const errors = await openVanilla(page, `case=list&${query}`);
    const ids = await domIds(page, 'list');
    const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
    const source = (await item(page, 'list', id).boundingBox())!;
    await page.mouse.move(source.x + 20, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + 30, source.y + source.height / 2, { steps: 2 });
    // The frame that starts the drag does not look for a destination yet.
    await expect(page.locator('[data-comins-sortable-dragging]')).toHaveAttribute('data-sortable-id', id);
    await expect(page.locator('[data-comins-sortable-area="list"] > [data-comins-sortable-placeholder]')).toBeVisible();
    const y = source.y + source.height / 2;
    await page.mouse.move(...({
      top: [box.x + 40, box.y - 5], bottom: [box.x + 40, box.y + box.height + 5],
      left: [box.x - 5, y], right: [box.x + box.width + 5, y],
    } as Record<string, [number, number]>)[edge]!);
    await waitForFrameworkRender(page);
    await expect(page.locator('[data-comins-sortable-placeholder]')).toBeHidden();
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
    expect(await domIds(page, 'list')).toEqual(ids);
    await expect(page.locator(markers)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

for (const style of ['row&list=direction:rtl', 'row&list=flex-direction:row-reverse', 'css=display:inline-block;width:80px&list=direction:rtl',
  'css=width:80px&list=display:grid;grid-auto-flow:column;direction:rtl', 'row&list=']) {
  test(`going past another list with one item and ${style} still cancels the move`, async ({ page }) => {
    const errors = await openVanilla(page, `case=list&above&ids=a&${style};margin-top:60px`);
    // At full width the moved item would get a line of its own.
    await page.addStyleTag({ content: '.patch-above { display: block !important } .patch-above > * { display: inline-block; width: 80px }' });
    await beginDrag(page, 'above', 'x');
    const list = page.locator('[data-comins-sortable-area="list"]');
    const box = (await list.boundingBox())!;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height / 2, { steps: 4 });
    await waitForFrameworkRender(page);
    await expect(page.locator('[data-comins-sortable-area="list"] > [data-comins-sortable-placeholder]')).toBeVisible();
    // The first list got shorter, so this one moved up.
    await page.mouse.move(x, (await list.boundingBox())!.y - 5);
    await waitForFrameworkRender(page);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
    expect(await domIds(page, 'list')).toEqual(['a']);
    expect(await domIds(page, 'above')).toEqual(['x', 'y']);
    await expect(page.locator(markers)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

for (const style of ['row&list=direction:rtl', 'row&list=flex-direction:row-reverse', 'css=width:80px&list=display:grid;grid-auto-flow:column;direction:rtl']) {
  for (const edge of ['left', 'right'] as const) {
    test(`going past the ${edge} of another list with one item and ${style} still cancels the move`, async ({ page }) => {
      const errors = await openVanilla(page, `case=list&above&ids=a&${style};margin-top:60px`);
      await beginDrag(page, 'above', 'x');
      const list = page.locator('[data-comins-sortable-area="list"]');
      const box = (await list.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
      await expect(list.locator('> [data-comins-sortable-placeholder]')).toBeVisible();
      const now = (await list.boundingBox())!;
      await page.mouse.move(edge === 'left' ? now.x - 5 : now.x + now.width + 5, now.y + now.height / 2);
      await waitForFrameworkRender(page);
      await page.mouse.up();
      await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
      expect(await domIds(page, 'list')).toEqual(['a']);
      expect(await domIds(page, 'above')).toEqual(['x', 'y']);
      await expect(page.locator(markers)).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
}

for (const [name, query, edge, order] of [
  ['of different heights while they animate', 'ids=abc&animation=2000&first=height:120px', 'bottom', 'bca'],
  ['of one height while they animate', 'ids=abc&animation=2000', 'bottom', 'bca'],
  ['of different widths while they animate', 'row&ids=abc&animation=2000&first=width:240px', 'right', 'bca'],
  ['of different widths in a column', 'ids=abc&css=width:80px&list=display:flex;flex-direction:column;gap:8px;align-items:flex-start&first=width:300px', 'bottom', 'bca'],
] as const) {
  test(`the first item drops past the ${edge} of a list with items ${name}`, async ({ page }) => {
    const errors = await openVanilla(page, `case=list&${query}`);
    await beginDrag(page, 'list', 'a');
    const area = page.locator('[data-comins-sortable-area="list"]');
    const box = (await area.boundingBox())!;
    const at = (offset: number): [number, number] => (edge === 'bottom'
      ? [box.x + 40, box.y + box.height + offset] : [box.x + box.width + offset, box.y + box.height / 2]);
    if (query.includes('animation')) {
      // Put the placeholder at the end first, so that the other items are still on their way.
      await page.mouse.move(...at(-4));
      await expect.poll(() => area.evaluate((list) => list.lastElementChild!.hasAttribute('data-comins-sortable-placeholder'))).toBe(true);
      expect(await area.evaluate((list) => list.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
    }
    await page.mouse.move(...at(5));
    await waitForFrameworkRender(page);
    await page.mouse.up();
    await expectDrop(page, errors, 'list/a', { list: [...order] }, 'reorder');
  });
}

for (const [selected, dragged, edge] of [['b', 'c', 'top'], ['c', 'a', 'right']] as const) {
  test(`going past the ${edge} of a list with two lines still cancels the move of ${selected} and ${dragged} together`, async ({ page }) => {
    const errors = await openVanilla(page, 'case=list&multi&ids=abc&css=display:inline-block;width:80px;height:40px&list=width:200px');
    for (const id of [selected, dragged]) await item(page, 'list', id).click({ modifiers: ['ControlOrMeta'] });
    await beginDrag(page, 'list', dragged);
    const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
    const line = (await item(page, 'list', 'b').boundingBox())!;
    expect(await page.evaluate(() => Array.from(document.querySelectorAll('[data-comins-sortable-selected]'), (element) => element.getAttribute('data-sortable-id')).sort()))
      .toEqual([selected, dragged].sort());
    await page.mouse.move(...(edge === 'top' ? [box.x + 40, box.y - 5] : [box.x + box.width + 5, line.y + 20]) as [number, number]);
    await waitForFrameworkRender(page);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
    expect(await domIds(page, 'list')).toEqual(['a', 'b', 'c']);
    await expect(page.locator('[data-comins-sortable-placeholder], [data-comins-sortable-dragging]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('an SVG item that is shown as a block drops past the end of a list', async ({ page }) => {
  const errors = await openVanilla(page, 'case=list&ids=ab');
  await page.addStyleTag({ content: 'svg { display: block }' });
  await item(page, 'list', 'a').evaluate((first) => first.insertAdjacentHTML('beforebegin', '<svg data-sortable-id="s" width="80" height="40"></svg>'));
  await beginDrag(page, 'list', 's');
  const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height + 5);
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expectDrop(page, errors, 'list/s', { list: ['a', 'b', 's'] }, 'reorder');
});

async function expectTwoLines(page: Page): Promise<void> {
  expect(await page.locator('[data-comins-sortable-area="list"] > *').evaluateAll((elements) => {
    const [first, last] = [elements[0]!, elements[elements.length - 1]!].map((element) => element.getBoundingClientRect());
    return last!.top >= first!.top + 10;
  })).toBe(true);
}

for (const [tag, edge] of [['span', 'right'], ['div', 'bottom'], ['div', 'top']] as const) test(`going past the ${edge} of two lines of inline ${tag} items still cancels the move`, async ({ page }) => {
  const errors = await openVanilla(page, `case=list&ids=abc&tag=${tag}&css=display:inline;padding:0 40px&list=display:block;width:220px`);
  // Lines break at the spaces between inline items.
  await page.locator('[data-comins-sortable-area="list"]').evaluate((list) => { for (const child of Array.from(list.children)) child.after(' '); });
  await expectTwoLines(page);
  await beginDrag(page, 'list', 'b');
  const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  await page.mouse.move(...({
    right: [box.x + box.width + 5, box.y + 20], bottom: [box.x + 40, box.y + box.height + 5], top: [box.x + 40, box.y - 5],
  } as Record<string, [number, number]>)[edge]!);
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
  expect(await domIds(page, 'list')).toEqual(['a', 'b', 'c']);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const display of ['inline-block', 'inline']) test(`going past the end of a row whose placeholder is ${display} ends as it shows`, async ({ page }) => {
  const errors = await openVanilla(page, new URLSearchParams({
    case: 'list', ids: 'abc', css: 'display:inline-block;width:80px;height:40px', list: 'display:block;width:320px', placeholder: `display: ${display};`,
  }).toString());
  await beginDrag(page, 'list', 'b');
  const placeholder = page.locator('[data-comins-sortable-placeholder]');
  await expect(placeholder).toHaveCSS('display', display);
  await expect(placeholder).toBeVisible();
  const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  await page.mouse.move(box.x + box.width + 5, box.y + 20);
  await waitForFrameworkRender(page);
  if (display === 'inline') {
    await expect(placeholder).toBeHidden();
  } else {
    await expect(placeholder).toBeVisible();
    expect(await placeholder.evaluate((element) => Array.from(element.parentElement!.children)
      .filter((child) => !child.hasAttribute('data-comins-sortable-dragging'))
      .map((child) => child === element ? 'b' : child.getAttribute('data-sortable-id')).join(''))).toBe('acb');
  }
  await page.mouse.up();
  if (display === 'inline-block') {
    await expectDrop(page, errors, 'list/b', { list: ['a', 'c', 'b'] }, 'reorder');
    return;
  }
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
  expect(await domIds(page, 'list')).toEqual(['a', 'b', 'c']);
  expect(await page.evaluate(() => window.__patchFixture!.changes)).toEqual([]);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('going past the end of a list still cancels the move of all its visible items', async ({ page }) => {
  const errors = await openVanilla(page, 'case=list&multi&ids=ahb&hidden=h');
  for (const id of ['b', 'a']) await item(page, 'list', id).click({ modifiers: ['ControlOrMeta'] });
  await beginDrag(page, 'list', 'a');
  const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height + 5);
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
  expect(await domIds(page, 'list')).toEqual(['a', 'h', 'b']);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const [id, layout, edge] of [
  ['a', 'css=width:80px;height:40px&list=display:grid;grid-template-columns:80px 80px;width:200px', 'bottom'],
  ['s', 'css=display:inline-block;width:80px;height:40px;padding:0&list=width:190px', 'right'],
] as const) test(`going past the end of two lines with an SVG item still cancels the move of ${id}`, async ({ page }) => {
  const errors = await openVanilla(page, `case=list&ids=ab&${layout}`);
  await item(page, 'list', 'a').evaluate((first) => first.insertAdjacentHTML('afterend', '<svg data-sortable-id="s" width="80" height="40"></svg>'));
  await expectTwoLines(page);
  await beginDrag(page, 'list', id);
  const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  if (edge === 'bottom') await page.mouse.move(box.x + 40, box.y + box.height + 5);
  else await page.mouse.move(box.x + box.width + 5, box.y + 20);
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
  expect(await domIds(page, 'list')).toEqual(['a', 's', 'b']);
  await expect(page.locator(markers)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('going past another list whose placeholder is on a second line still cancels the move', async ({ page }) => {
  const errors = await openVanilla(page, 'case=list&above&ids=ab&css=display:inline-block;width:80px;height:40px&list=width:200px;margin-top:60px');
  await beginDrag(page, 'above', 'x');
  const box = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  const b = (await item(page, 'list', 'b').boundingBox())!;
  await page.mouse.move(b.x + b.width - 4, b.y + b.height / 2, { steps: 4 });
  await waitForFrameworkRender(page);
  const lines = () => page.locator('[data-comins-sortable-area="list"] > :not([data-comins-sortable-dragging])')
    .evaluateAll((elements) => new Set(elements.map((element) => Math.round(element.getBoundingClientRect().top))).size);
  await expect.poll(lines).toBe(2);
  await page.mouse.move(box.x + box.width + 5, (await item(page, 'list', 'a').boundingBox())!.y + 20);
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
  expect(await domIds(page, 'list')).toEqual(['a', 'b']);
  expect(await domIds(page, 'above')).toEqual(['x', 'y']);
  expect(errors).toEqual([]);
});

test('a placeholder follows the display that the application sets for each area', async ({ page }) => {
  await openVanilla(page, new URLSearchParams({ case: 'list', tag: 'a', css: 'display: block; padding: 12px;', above: 'display: grid;' }).toString());
  await pressAndMove(page, 'c');
  const display = () => page.locator('[data-comins-sortable-placeholder]').evaluate((element) => getComputedStyle(element).display);
  expect(await display()).toBe('block');
  const above = (await page.locator('[data-comins-sortable-area="above"]').boundingBox())!;
  await page.mouse.move(above.x + 40, above.y + above.height / 2, { steps: 4 });
  await waitForFrameworkRender(page);
  expect(await display()).toBe('grid');
  await moveBefore(page, 'a');
  expect(await display()).toBe('block');
  await page.mouse.up();
});

for (const [name, query, scrollTop, edge] of [
  ['that scrolls itself', 'list=height:120px;overflow:auto', 60, 'top'],
  ['whose items run from right to left', 'row&list=direction:rtl', 0, 'right'],
  ['whose items run from bottom to top', 'list=display:flex;flex-direction:column-reverse', 0, 'top'],
  ['that copies its items', 'copy', 0, 'top'],
] as const) {
  test(`going past the end of a list ${name} still cancels the move`, async ({ page }) => {
    const errors = await openVanilla(page, `case=list&${query}`);
    const area = page.locator('[data-comins-sortable-area="list"]');
    await area.evaluate((list, top) => { list.scrollTop = top; }, scrollTop);
    const box = (await area.boundingBox())!;
    const source = (await item(page, 'list', 'c').boundingBox())!;
    await page.mouse.move(source.x + 20, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + 30, source.y + source.height / 2, { steps: 2 });
    // The frame that starts the drag does not look for a destination yet.
    await expect(page.locator('[data-comins-sortable-dragging]')).toHaveCount(1);
    if (edge === 'top') await page.mouse.move(box.x + 40, box.y - 5);
    else await page.mouse.move(box.x + box.width + 5, box.y + box.height / 2);
    await waitForFrameworkRender(page);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
    expect(await domIds(page, 'list')).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(errors).toEqual([]);
  });
}

test('going past the end of another list with swapThreshold drops at that end', async ({ page }) => {
  const errors = await openVanilla(page, 'case=list&above&threshold=1&list=padding:0;border:0');
  await page.locator('[data-comins-sortable-area="above"]').evaluate((list) => { (list as HTMLElement).style.marginBottom = '60px'; });
  await beginDrag(page, 'above', 'x');
  const first = (await item(page, 'list', 'a').boundingBox())!;
  await page.mouse.move(first.x + 40, first.y + first.height - 3, { steps: 6 });
  await waitForFrameworkRender(page);
  const list = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  await page.mouse.move(first.x + 40, list.y - 5, { steps: 1 });
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expectDrop(page, errors, 'above/x', { above: ['y'], list: ['x', 'a', 'b', 'c', 'd', 'e'] }, 'transfer');
});

test('entering another list next to the end moves the item there', async ({ page }) => {
  const errors = await openVanilla(page, 'case=list&above');
  await beginDrag(page, 'list', 'c');
  const list = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  const above = (await page.locator('[data-comins-sortable-area="above"]').boundingBox())!;
  await page.mouse.move(list.x + 40, list.y - 8, { steps: 8 });
  await page.mouse.move(above.x + 40, above.y + above.height - 3, { steps: 8 });
  await waitForFrameworkRender(page);
  await page.mouse.up();
  await expectDrop(page, errors, 'list/c', { above: ['x', 'y', 'c'], list: ['a', 'b', 'd', 'e'] }, 'transfer');
});

test('the padding of a scrolling box around a list still cancels the move', async ({ page }) => {
  await openVanilla(page, 'case=list');
  await page.locator('[data-comins-sortable-area="list"]').evaluate((list) => {
    const box = document.createElement('div');
    box.style.cssText = 'height:200px;overflow:auto;padding:40px 0';
    list.replaceWith(box);
    box.append(list);
  });
  await beginDrag(page, 'list', 'c');
  const list = (await page.locator('[data-comins-sortable-area="list"]').boundingBox())!;
  await page.mouse.move(list.x + 40, list.y - 5, { steps: 8 });
  await waitForFrameworkRender(page);
  await expect(page.locator('[data-comins-sortable-placeholder]')).toBeHidden();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual(['cancelled/outside']);
});

test('a column header above a card list is not an end of the list', async ({ page }) => {
  await openVanilla(page, 'case=board');
  await beginDrag(page, 'todo', 'b');
  const header = (await page.locator('[data-column-header]').first().boundingBox())!;
  await page.mouse.move(header.x + 40, header.y + header.height - 3, { steps: 8 });
  await waitForFrameworkRender(page);
  await expect(page.locator('[data-comins-sortable-placeholder]')).toBeHidden();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__patchFixture!.after.length)).toBe(1);
  expect(await domIds(page, 'todo')).toEqual(['a', 'b', 'c']);
});

for (const ending of ['drop', 'escape', 'elsewhere']) {
  test(`focus that the application moves into the dragged item during the drag survives (${ending})`, async ({ page }) => {
    const errors = await openVanilla(page, 'case=list');
    const source = item(page, 'list', 'a');
    await source.evaluate((element) => {
      element.insertAdjacentHTML('beforeend', '<input id="inside">');
      document.body.insertAdjacentHTML('beforeend', '<input id="outside">');
    });
    const drag = await beginDrag(page, 'list', 'a');
    await drag.moveBefore('list', 'd');
    // Nothing moves the pointer between this focus change and the end of the drag.
    await page.locator('#inside').evaluate((input) => (input as HTMLElement).focus());
    await expect(page.locator('#inside')).toBeFocused();
    if (ending === 'elsewhere') await page.locator('#outside').evaluate((input) => (input as HTMLElement).focus());
    if (ending === 'escape') await page.keyboard.press('Escape');
    await drag.drop();
    await expect.poll(() => page.evaluate(() => window.__patchFixture!.after)).toEqual([ending === 'escape' ? 'cancelled/escape' : 'dropped/drop']);
    expect(await domIds(page, 'list')).toEqual(ending === 'escape' ? ['a', 'b', 'c', 'd', 'e'] : ['b', 'c', 'a', 'd', 'e']);
    await expect(page.locator(ending === 'elsewhere' ? '#outside' : '#inside')).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test.describe('items hidden with display: none', () => {
  const all = ['a', 'b', 'c', 'd', 'e'];
  for (const layout of ['column', 'row']) {
    for (const hidden of [['a'], ['b'], ['c'], ['a', 'b']]) {
      test(`${layout}: dragging e to the front with ${hidden.join(', ')} hidden`, async ({ page }) => {
        const errors = await openVanilla(page, `case=hidden&hidden=${hidden.join(',')}${layout === 'row' ? '&row' : ''}`);
        for (const id of hidden) await expect(item(page, 'list', id)).toBeHidden();
        const visible = all.filter((id) => !hidden.includes(id));
        const drag = await beginDrag(page, 'list', 'e');
        await drag.moveBefore('list', visible[0]!);
        await drag.drop();
        const first = all.indexOf(visible[0]!);
        await expectDrop(page, errors, 'list/e', {
          list: [...all.slice(0, first), 'e', ...all.slice(first, -1)],
        }, 'reorder');
        for (const id of hidden) await expect(item(page, 'list', id)).toBeHidden();
      });
    }
  }

  test('releasing in place next to a hidden item reports no change', async ({ page }) => {
    const errors = await openVanilla(page, 'case=hidden&hidden=d');
    const drag = await beginDrag(page, 'list', 'e');
    await drag.drop();
    await expectDrop(page, errors, 'list/e', { list: all });
  });
});

for (const mode of ['runes', 'legacy']) {
  test.describe(`Svelte ${mode} component with inline action options`, () => {
    async function open(page: Page): Promise<string[]> {
      const errors = collectErrors(page);
      await page.goto(`/svelte/?inline=${mode}`);
      await page.waitForFunction(() => window.__inlineOptions !== undefined);
      return errors;
    }
    async function expectState(page: Page, errors: string[], todo: string[], done: string[], changes: string[]): Promise<void> {
      await expect.poll(() => page.evaluate(() => window.__inlineOptions!.state())).toEqual({
        areas: { todo, done }, changes, after: changes.map(() => 'dropped/drop'),
      });
      await waitForFrameworkRender(page);
      expect(await domIds(page, 'todo')).toEqual(todo);
      expect(await domIds(page, 'done')).toEqual(done);
      await expect(page.locator(markers)).toHaveCount(0);
      expect(errors).toEqual([]);
    }

    test('transfers in both directions and reorders afterwards', async ({ page }) => {
      const errors = await open(page);
      const steps = [
        ['todo', 'a', 'done', 'd', ['b'], ['c', 'a', 'd'], 'transfer'],
        ['done', 'c', 'todo', 'b', ['c', 'b'], ['a', 'd'], 'transfer'],
        ['done', 'd', 'done', 'a', ['c', 'b'], ['d', 'a'], 'reorder'],
      ] as const;
      const changes: string[] = [];
      for (const [from, id, to, before, todo, done, operation] of steps) {
        const drag = await beginDrag(page, from, id);
        await drag.moveBefore(to, before);
        await drag.drop();
        changes.push(operation);
        await expectState(page, errors, [...todo], [...done], changes);
      }
    });

    test('items exchanged by the application stay draggable', async ({ page }) => {
      const errors = await open(page);
      await page.locator('[data-test-exchange]').click();
      await expectState(page, errors, ['b', 'c'], ['d', 'a'], []);
      const drag = await beginDrag(page, 'todo', 'c');
      await drag.moveBefore('done', 'a');
      await drag.drop();
      await expectState(page, errors, ['b'], ['d', 'c', 'a'], ['transfer']);
    });

    test('an unrelated update during a drag keeps the drag', async ({ page }) => {
      const errors = await open(page);
      const drag = await beginDrag(page, 'todo', 'a');
      await page.locator('[data-test-render]').evaluate((button) => (button as HTMLButtonElement).click());
      await expect(page.locator('[data-test-render]')).toHaveText('Rendered 1');
      await drag.moveBefore('done', 'd');
      // The accept that ran belongs to the options of the latest render, so the action updated.
      expect(await page.evaluate(() => window.__inlineOptions!.acceptedBy())).toBe(1);
      await drag.drop();
      await expectState(page, errors, ['b'], ['c', 'a', 'd'], ['transfer']);
    });
  });
}

declare global {
  interface Window {
    __patchFixture?: { changes: { operation: string; orders: { areaId: string; itemIds: string[] }[] }[]; starts: string[]; after: string[]; onDragStart?: () => void; onDrag?: () => void; onChange?: () => void };
    __inlineOptions?: { acceptedBy(): number; state(): { areas: Record<'todo' | 'done', string[]>; changes: string[]; after: string[] } };
  }
}
