// The nodes and edges ps-flow hands back after its store changed them, key
// for key and in upstream's order.
//
// Upstream's store holds the consumer's own objects, and every change it
// makes to one is a spread: `applyChanges` copies the node and sets what
// the change names, `updateNode` returns `{ ...node, ...update }`, and the
// drag hands its handlers `{ ...userNode, position, dragging }`. So a node
// keeps the consumer's key order, and a key the change adds comes after the
// keys the node had. The nodes and edges in these cases are written in an
// order ps-flow's own converters don't write, so a node ps-flow rebuilt
// instead of copying shows.
//
// `assert.deepEqual` does not compare key order, so both sides go through
// `inOrder` first. The cases run through `browser/harness.mjs` with
// `element-keys.cases.mjs`.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { open } from './browser/harness.mjs';
import cases from './element-keys.cases.mjs';

const inOrder = (value) =>
  Array.isArray(value)
    ? value.map(inOrder)
    : value !== null && typeof value === 'object'
      ? { entries: Object.keys(value).map((key) => [key, inOrder(value[key])]) }
      : value;

test('inOrder tells two key orders apart', () => {
  assert.notDeepEqual(inOrder({ id: 'a', data: {} }), inOrder({ data: {}, id: 'a' }));
});

let harness;

before(async () => {
  harness = await open(fileURLToPath(new URL('./element-keys.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

// Each case reads back nodes that start with the consumer's `id, data,
// position`, so a case whose read-back is empty or rebuilt fails here first.
const consumerOrder = (driven) => {
  assert.ok(driven.nodes.length > 0, 'the case read back no nodes');
  for (const n of driven.nodes) assert.deepEqual(Object.keys(n).slice(0, 3), ['id', 'data', 'position']);
};

for (const { name } of cases) {
  test(`after mount: ${name} hands back upstream's keys in upstream's order`, async () => {
    const { upstream: up, psflow: ps } = await harness.run(name);
    consumerOrder(up.driven);
    assert.deepEqual(inOrder(ps), inOrder(up));
  });
}
