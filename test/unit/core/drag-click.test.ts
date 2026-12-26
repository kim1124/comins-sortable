import assert from 'node:assert/strict';
import test from 'node:test';

import { pointer } from '../helpers/core-fixtures.js';
import { scopeFixture, type ScopeFixture } from '../helpers/scope-fixtures.js';

const now = (fixture: ScopeFixture): number => fixture.platform.window.performance.now();

/** Dispatches a click on an area and reports whether the sortable stopped it. */
function clickStopped(fixture: ScopeFixture, event: { isTrusted?: boolean; detail?: number; timeStamp?: number; pointerId?: number } = {}, areaId: 'todo' | 'done' = 'todo'): boolean {
  const calls: string[] = [];
  fixture.area(areaId).dispatch('click', {
    isTrusted: true, detail: 1, timeStamp: now(fixture), ...event,
    preventDefault: () => calls.push('prevent'),
    stopImmediatePropagation: () => calls.push('stop'),
  });
  assert.ok(calls.length === 0 || calls.join() === 'prevent,stop');
  return calls.length > 0;
}

test('only the click that ends a drag is stopped', () => {
  const fixture = scopeFixture();
  assert.equal(clickStopped(fixture), false);
  fixture.drop('todo', 0, 'todo', 1);
  assert.equal(clickStopped(fixture), true);
  assert.equal(clickStopped(fixture), false);
  fixture.scope.destroy();
});

test('the click is stopped in the destination area as well', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'done', 0);
  assert.equal(clickStopped(fixture, {}, 'done'), true);
  fixture.scope.destroy();
});

test('a scripted click passes without using up the guard', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'todo', 1);
  assert.equal(clickStopped(fixture, { isTrusted: false }), false);
  assert.equal(clickStopped(fixture), true);
  fixture.scope.destroy();
});

test('a drag click without a click count is stopped', () => {
  // A platform can reset the click count once the mouse moved between press and release.
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'todo', 1);
  assert.equal(clickStopped(fixture, { detail: 0 }), true);
  fixture.scope.destroy();
});

for (const [key, stopped] of [['Enter', false], [' ', false], ['Escape', true], ['Control', true]] as const) {
  test(`pressing ${JSON.stringify(key)} after a drag ${stopped ? 'keeps' : 'ends'} the guard`, () => {
    const fixture = scopeFixture();
    fixture.drop('todo', 0, 'todo', 1);
    fixture.area('todo').dispatch('keydown', { key });
    assert.equal(clickStopped(fixture, { detail: 0 }), stopped);
    fixture.scope.destroy();
  });
}

test('a key that goes down during a drag and up after it keeps its click', () => {
  const fixture = scopeFixture();
  fixture.begin('todo', 0);
  fixture.area('todo').dispatch('keydown', { key: ' ' });
  fixture.release();
  fixture.area('todo').dispatch('keyup', { type: 'keyup', key: ' ' });
  assert.equal(clickStopped(fixture, { detail: 0, pointerId: -1 }), false);
  fixture.scope.destroy();
});

test('releasing Enter does not end the guard, because it clicks when it goes down', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'todo', 1);
  fixture.area('todo').dispatch('keyup', { type: 'keyup', key: 'Enter' });
  assert.equal(clickStopped(fixture), true);
  fixture.scope.destroy();
});

test('a new press before the change is verified ends the guard', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'done', 0);
  assert.equal(fixture.results.length, 0);
  fixture.area('todo').dispatch('pointerdown', pointer({ target: fixture.item('todo', 0) }));
  assert.equal(clickStopped(fixture), false);
  fixture.platform.flushFrame();
  assert.equal(fixture.results[0]?.reason, 'drop');
  fixture.scope.destroy();
});

test('a second pointer during a drag does not end the guard', () => {
  const fixture = scopeFixture();
  fixture.begin('todo', 0);
  fixture.area('todo').dispatch('pointerdown', pointer({ pointerId: 2, isPrimary: false, target: fixture.item('todo', 1) }));
  fixture.release();
  assert.equal(clickStopped(fixture), true);
  fixture.scope.destroy();
});

test('a click that arrives long after the drop is not part of the drag', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'todo', 1);
  assert.equal(clickStopped(fixture, { timeStamp: now(fixture) + 101 }), false);
  fixture.scope.destroy();
});

test('a slow change callback does not let the click of the drag through', () => {
  const fixture = scopeFixture({ onChange: () => fixture.platform.advanceTime(5_000) });
  fixture.drop('todo', 0, 'todo', 2);
  assert.equal(now(fixture) >= 5_000, true);
  assert.equal(clickStopped(fixture), true);
  fixture.platform.flushFrame();
  assert.equal(fixture.results[0]?.reason, 'drop');
  fixture.scope.destroy();
});

test('after Escape the pointer can stay down, and a new press ends the guard', () => {
  const released = scopeFixture();
  released.begin('todo', 0);
  released.terminate('escape');
  released.platform.advanceTime(5_000);
  released.area('todo').dispatch('pointerup', pointer({ target: released.item('todo', 0) }));
  assert.equal(clickStopped(released), true);
  released.scope.destroy();

  const pressed = scopeFixture();
  pressed.begin('todo', 0);
  pressed.terminate('escape');
  const target = pressed.item('todo', 0);
  pressed.area('todo').dispatch('pointerdown', pointer({ target }));
  pressed.platform.dispatchDocument('pointerup', pointer({ target }));
  assert.equal(clickStopped(pressed), false);
  pressed.scope.destroy();
});

test('after Escape another pointer that goes up in the area does not lose its click', () => {
  const fixture = scopeFixture();
  fixture.begin('todo', 0);
  const target = fixture.item('todo', 1);
  fixture.area('todo').dispatch('pointerdown', pointer({ pointerId: 2, isPrimary: false, target }));
  fixture.terminate('escape');
  fixture.area('todo').dispatch('pointerup', pointer({ pointerId: 2, isPrimary: false, target }));
  assert.equal(clickStopped(fixture), false);
  fixture.scope.destroy();
});

test('a click after Escape without a release in the area is not part of the drag', () => {
  const fixture = scopeFixture();
  fixture.begin('todo', 0);
  fixture.terminate('escape');
  // The pointer went up outside every area. A label out there can still click a control inside.
  assert.equal(clickStopped(fixture), false);
  fixture.scope.destroy();
});

for (const [name, click] of [
  ['a keyboard click', { detail: 0, pointerId: -1 }],
  ['a click of another pointer', { pointerId: 2 }],
  ['a click without a pointer ID', { detail: 0 }],
] as const) {
  test(`${name} during a drag runs and keeps the guard for the drop`, () => {
    const fixture = scopeFixture();
    fixture.begin('todo', 0);
    fixture.area('todo').dispatch('keydown', { key: 'Enter' });
    assert.equal(clickStopped(fixture, click), false);
    fixture.release();
    assert.equal(clickStopped(fixture, { pointerId: 1 }), true);
    fixture.scope.destroy();
  });
}

test('a click of another pointer right after the drop runs and keeps the guard', () => {
  const fixture = scopeFixture();
  fixture.begin('todo', 0);
  fixture.area('todo').dispatch('pointerdown', pointer({ pointerId: 2, isPrimary: false, target: fixture.item('todo', 1) }));
  fixture.release();
  assert.equal(clickStopped(fixture, { pointerId: 2 }), false);
  assert.equal(clickStopped(fixture, { pointerId: 1 }), true);
  fixture.scope.destroy();
});

for (const pointerId of [-1, 0, 7]) {
  test(`the drag click is stopped when a browser reports it with pointer ID ${pointerId}`, () => {
    const fixture = scopeFixture();
    fixture.drop('todo', 0, 'todo', 1);
    assert.equal(clickStopped(fixture, { pointerId }), true);
    fixture.scope.destroy();
  });
}

for (const [name, act] of [
  ['Enter', (fixture: ScopeFixture) => fixture.area('todo').dispatch('keydown', { key: 'Enter' })],
  ['another press', (fixture: ScopeFixture) => fixture.area('todo').dispatch('pointerdown', pointer({ pointerId: 2, isPrimary: false, target: fixture.item('todo', 1) }))],
  ['a keyboard click', (fixture: ScopeFixture) => { assert.equal(clickStopped(fixture, { detail: 0 }), false); }],
] as const) {
  test(`${name} while the pointer is still down after Escape keeps the guard`, () => {
    const fixture = scopeFixture();
    fixture.begin('todo', 0);
    fixture.terminate('escape');
    act(fixture);
    fixture.area('todo').dispatch('pointerup', pointer({ target: fixture.item('todo', 0) }));
    assert.equal(clickStopped(fixture), true);
    fixture.scope.destroy();
  });
}

for (const how of ['throws', 'cancels'] as const) {
  test(`the click is stopped when the last move ${how} while the pointer goes up`, () => {
    let armed = false;
    const fixture: ScopeFixture = scopeFixture({
      onDrag: () => {
        if (!armed) return;
        if (how === 'throws') throw new Error('last move');
        fixture.scope.cancel();
      },
    });
    fixture.begin('todo', 0);
    armed = true;
    const up = pointer({ clientX: 40, clientY: 40, target: fixture.item('todo', 0) });
    fixture.area('todo').dispatch('pointerup', up);
    fixture.platform.dispatchDocument('pointerup', up);
    assert.equal(fixture.results[0]?.status, 'cancelled');
    assert.equal(clickStopped(fixture), true);
    fixture.scope.destroy();
  });
}

for (const [name, options] of [
  ['a disabled area', { disabledTodo: true }],
  ['a start rejected by onBeforeDragStart', { onBeforeDragStart: () => false }],
] as const) {
  test(`${name} keeps its clicks because no drag started`, () => {
    const fixture = scopeFixture(options);
    fixture.begin('todo', 0);
    fixture.release();
    assert.equal(clickStopped(fixture), false);
    fixture.scope.destroy();
  });
}

test('an unregistered area no longer handles clicks', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'todo', 1);
  fixture.unregister.todo();
  assert.equal(clickStopped(fixture), false);
  fixture.scope.destroy();
});

test('a pointer pressed between two drags does not weaken the guard of the second one', () => {
  const fixture = scopeFixture();
  fixture.drop('todo', 0, 'todo', 1);
  fixture.platform.flushFrame();
  fixture.area('todo').dispatch('pointerdown', pointer({ pointerId: 5, isPrimary: false, target: fixture.item('todo', 1) }));
  fixture.area('todo').dispatch('pointerup', pointer({ pointerId: 5, isPrimary: false, target: fixture.item('todo', 1) }));
  fixture.drop('todo', 0, 'todo', 1);
  assert.equal(clickStopped(fixture, { pointerId: 5 }), true);
  fixture.scope.destroy();
});
