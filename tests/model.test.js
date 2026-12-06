import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLIST } from '../js/data.js';
import { slug, seedItems, acquiredQuantity, progressFor, validateItem, monthCells, dateKey, toLocalDateTime } from '../js/model.js';

test('preserves the original database identifier when extracting a name and target', () => {
  const item = seedItems(CHECKLIST)[0];
  assert.equal(item.item_id, 'rn-abril-2027-0-1-mes-body-manga-curta-minimo-4');
  assert.equal(item.name, 'Body manga curta');
  assert.equal(item.target_quantity, 4);
  const all = seedItems(CHECKLIST);
  assert.equal(new Set(all.map((row) => row.item_id)).size, all.length);
  assert.equal(all.length, Object.values(CHECKLIST).flat().length);
});

test('does not turn a reference to another item into a new quantity requirement', () => {
  const items = seedItems({ Grupo: ['Fraldas — 2 a 3 pacotes para começar', 'Panos — incluídos nas 12 fraldas/panos', 'Organizadores — conforme espaço'] });
  assert.deepEqual(items.map((item) => item.target_quantity), [2, 1, 1]);
  assert.equal(slug('Mamãe • recuperação'), 'mamae-recuperacao');
});

test('legacy checks preserve the full target and explicit quantities take priority', () => {
  const item = { target_quantity: 6 };
  assert.equal(acquiredQuantity(item, { checked: true }), 6);
  assert.equal(acquiredQuantity(item, { checked: false }), 0);
  assert.equal(acquiredQuantity(item, { checked: true, quantity: 2 }), 2);
  assert.equal(acquiredQuantity(item, { checked: true, quantity: 0 }), 0);
  assert.equal(acquiredQuantity(item), 0);
});

test('extra units of one item do not complete missing units of another', () => {
  const items = [{ item_id: 'a', target_quantity: 4 }, { item_id: 'b', target_quantity: 6 }];
  const statuses = new Map([['a', { quantity: 10 }], ['b', { quantity: 0 }]]);
  assert.deepEqual(progressFor(items, statuses), { acquired: 10, target: 10, total: 2, complete: 1, percent: 40 });
  assert.equal(progressFor([], new Map()).percent, 0);
});

test('renaming an item keeps quantities associated with its stable ID', () => {
  const original = seedItems(CHECKLIST)[0];
  const renamed = { ...original, name: 'Bodies verdes', category: 'Roupinhas', target_quantity: 8 };
  const statuses = new Map([[original.item_id, { quantity: 3, checked: false }]]);
  assert.equal(acquiredQuantity(renamed, statuses.get(renamed.item_id)), 3);
  assert.equal(progressFor([renamed], statuses).percent, 38);
});

test('item validation rejects fractional, empty and negative targets', () => {
  const valid = { name: '  Body  ', category: ' Roupas ', details: ' Azul ', target_quantity: '6' };
  assert.deepEqual(validateItem(valid), { name: 'Body', category: 'Roupas', details: 'Azul', target_quantity: 6 });
  for (const target_quantity of ['', 0, -1, 1.5, 100001, 'abc']) {
    assert.throws(() => validateItem({ ...valid, target_quantity }));
  }
});

test('calendar crosses years and leap days without duplicate or missing dates', () => {
  const january = monthCells(2027, 0);
  assert.equal(january.length, 42);
  assert.equal(january[0].key, '2026-12-27');
  assert.equal(january.at(-1).key, '2027-02-06');
  assert.equal(new Set(january.map((cell) => cell.key)).size, 42);
  assert.ok(monthCells(2028, 1).some((cell) => cell.key === '2028-02-29' && cell.inMonth));
});

test('local form dates retain clock time instead of using the UTC calendar day', () => {
  const previousTimezone = process.env.TZ;
  try {
    process.env.TZ = 'America/Sao_Paulo';
    const date = new Date('2026-12-06T01:30:00.000Z');
    assert.equal(dateKey(date), '2026-12-05');
    assert.equal(toLocalDateTime(date.toISOString()), '2026-12-05T22:30');
  } finally {
    if (previousTimezone == null) delete process.env.TZ; else process.env.TZ = previousTimezone;
  }
});
