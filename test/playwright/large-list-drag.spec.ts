import { expect, test } from '@playwright/test';
import { beginDrag, fixtureState, waitForFixture } from './helpers/drag.js';

const itemCounts = [100, 1_000, 3_000, 5_000];

for (const adapter of ['react', 'vue', 'svelte'] as const) {
  test(`${adapter} avoids reading the entire sortable list for every item in a move`, async ({ page, browserName }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Frame timing is measured in Chromium');
    test.setTimeout(180_000);

    const measurements = [];
    for (const count of itemCounts) {
      await page.goto(`/${adapter}/?items=${count}`);
      await waitForFixture(page);
      await expect(page.locator('[data-comins-sortable-area="todo"] > [data-sortable-id]')).toHaveCount(count);
      await beginDrag(page, 'todo', 'a');

      const probe = await page.evaluateHandle(() => {
        const area = document.querySelector('[data-comins-sortable-area="todo"]')!;
        const rect = area.querySelector('[data-sortable-id="b"]')!.getBoundingClientRect();
        const nativeRequest = window.requestAnimationFrame;
        const nativeQuery = area.querySelectorAll;
        let listReads = 0;
        const callbacks: number[] = [];
        Object.defineProperty(area, 'children', {
          configurable: true,
          get() {
            listReads++;
            return Reflect.get(Element.prototype, 'children', area);
          },
        });
        area.querySelectorAll = function (selector: string) {
          listReads++;
          return nativeQuery.call(this, selector);
        };
        window.requestAnimationFrame = (callback) => nativeRequest.call(window, (time) => {
          const start = performance.now();
          callback(time);
          callbacks.push(performance.now() - start);
        });
        const dragCount = () => window.__sortableFixture!.state().events.filter((event) => event === 'drag').length;
        return {
          point(index: number) {
            const x = rect.left + 20 + index * 2;
            const y = rect.top + 9 + (index % 2) * 18;
            if (document.elementFromPoint(x, y)?.closest('[data-comins-sortable-area]') !== area) {
              throw new Error('The measured pointer move must hit the large list');
            }
            listReads = 0;
            callbacks.length = 0;
            return { x, y, previousDragCount: dragCount() };
          },
          async sample() {
            await new Promise<void>((resolve) => nativeRequest.call(window, () => resolve()));
            await new Promise<void>((resolve) => nativeRequest.call(window, () => resolve()));
            return { ms: Math.max(...callbacks), listReads, dragCount: dragCount(), callbacks: callbacks.length };
          },
          restore() {
            window.requestAnimationFrame = nativeRequest;
            Reflect.deleteProperty(area, 'children');
            area.querySelectorAll = nativeQuery;
          },
        };
      });
      const frames = [];
      try {
        for (let index = 0; index < 12; index++) {
          const point = await probe.evaluate((instrument, index) => instrument.point(index), index);
          await page.mouse.move(point.x, point.y);
          const frame = await probe.evaluate((instrument) => instrument.sample());
          expect(frame.dragCount, `${count} items, movement ${index}`).toBe(point.previousDragCount + 1);
          expect(frame.callbacks).toBeGreaterThan(0);
          if (index >= 3) frames.push(frame);
        }
      } finally {
        await probe.evaluate((instrument) => instrument.restore());
        await probe.dispose();
      }
      await page.keyboard.press('Escape');
      await page.mouse.up();
      expect((await fixtureState(page)).events).toContain('after:cancelled:escape');

      const times = frames.map(({ ms }) => ms).sort((a, b) => a - b);
      measurements.push({ count, medianMs: times[Math.floor(times.length / 2)], p95Ms: times[Math.ceil(times.length * 0.95) - 1], maxListReads: Math.max(...frames.map((frame) => frame.listReads)) });
    }
    await testInfo.attach('movement-frames', { body: JSON.stringify(measurements), contentType: 'application/json' });
    for (const row of measurements) {
      expect.soft(row.maxListReads, `${row.count} items`).toBeLessThanOrEqual(20);
    }
    expect(measurements.find((row) => row.count === 1_000)?.medianMs).toBeLessThanOrEqual(16);
  });
}
