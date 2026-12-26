import { useMemo, useState } from 'react';
import { SortableArea, SortableRoot } from '../../src/react.js';
import type { AfterDragResult, FrameworkSortableChange } from '../../src/core.js';

/**
 * Regression fixture: two areas committed together while their options are
 * recreated on every render. No onError is passed, so an adapter error reaches
 * React and unmounts the root exactly as it does in an application.
 */
type Item = { id: string };
type AreaId = 'a' | 'b';
type Areas = Record<AreaId, Item[]>;
interface CommitOrderState {
  areas: Record<AreaId, string[]>;
  changes: string[];
  after: string[];
}

const query = new URLSearchParams(location.search);
const mode = query.get('mode') ?? 'commit';
const pull = query.get('pull') === 'move' ? 'move' : 'copy';
const stableOptions = query.has('stable-options');
const order: readonly AreaId[] = query.has('destination-first') ? ['b', 'a'] : ['a', 'b'];
const initial: Areas = {
  a: [{ id: 't1' }],
  b: query.has('filled') ? [{ id: 'x1' }, { id: 'x2' }] : [],
};
// Kept outside React so the evidence survives an unmounted root.
const record: CommitOrderState = { areas: { a: [], b: [] }, changes: [], after: [] };
let copies = 0;
let setterErrors = 0;
const copyItem = (item: Item): Item => {
  copies += 1;
  return { id: copies === 1 ? `${item.id}-copy` : `${item.id}-copy-${copies}` };
};

export function CommitOrderFixture() {
  const [areas, setAreas] = useState(initial);
  record.areas = { a: areas.a.map((item) => item.id), b: areas.b.map((item) => item.id) };
  const [groupName, setGroupName] = useState('g');
  const stableGroup = useMemo(() => ({ name: 'g', pull } as const), []);
  const setItems = (areaId: AreaId, items: readonly Item[]): void => {
    if (mode === 'ignore') return;
    setAreas((current) => ({ ...current, [areaId]: [...items] }));
    // Fail the drop only; the rollback setter must still be able to restore.
    if (mode === 'throw' && items.length > initial[areaId].length) {
      // WebKit merges consecutive identical page errors, so number them.
      setterErrors += 1;
      throw new Error(`fixture setter error ${setterErrors}`);
    }
  };
  const append = (): void => setAreas((current) => ({ ...current, b: [...current.b, { id: 'added' }] }));
  return (
    <SortableRoot<Item>
      onChange={(change: FrameworkSortableChange<Item>) => { record.changes.push(change.operation); }}
      onAfterDrag={(result: AfterDragResult) => { record.after.push(`${result.status}/${result.reason}`); }}
    >
      <button type="button" data-test-append="" onClick={append}>Append to b</button>
      <button type="button" data-test-regroup="" onClick={() => { append(); setGroupName('renamed'); }}>Append to b and rename the group</button>
      {order.map((areaId) => (
        <section key={areaId}>
          <h2>{areaId}</h2>
          <SortableArea<Item>
            areaId={areaId}
            group={stableOptions ? stableGroup : { name: groupName, pull }}
            items={areas[areaId]}
            itemKey="id"
            handle="[data-test-handle]"
            copyItem={copyItem}
            onItemsChange={(items) => setItems(areaId, items)}
            areaProps={{ style: { minHeight: 80 } }}
          >
            {(item) => <div data-sortable-id={item.id}><span data-test-handle="">::</span> {item.id}</div>}
          </SortableArea>
        </section>
      ))}
    </SortableRoot>
  );
}

declare global {
  interface Window { __commitOrder?: CommitOrderState }
}
window.__commitOrder = record;
