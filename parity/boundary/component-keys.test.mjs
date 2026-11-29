// The props consumer components receive, and the objects the instance and
// the hooks hand over, key for key and in upstream's order.
//
// Upstream hands a component its props as JSX attributes, so the props
// object lists them in the order the attributes are written:
// `<NodeWrapper />` writes `id`, `data`, `type`, `positionAbsoluteX`, … and
// spreads `width` and `height` last, `<EdgeWrapper />` writes `id`,
// `source`, `target`, `type`, …, and `<ConnectionLine />` starts with
// `connectionLineType`. `useReactFlow` builds its instance as `{
// ...generalHelper, ...viewportHelper, viewportInitialized }`.
//
// `assert.deepEqual` does not compare key order, so both sides go through
// `inOrder` first. The cases run through `browser/harness.mjs` with
// `component-keys.cases.mjs`.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { open } from './browser/harness.mjs';
import cases from './component-keys.cases.mjs';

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
  harness = await open(fileURLToPath(new URL('./component-keys.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

// What upstream must hand over in each case, so that a case whose probe
// stopped rendering fails rather than comparing two empty objects.
const expectations = {
  'a mount hands its components their props': (up) => {
    assert.deepEqual(Object.keys(up.node.a).slice(0, 5), ['id', 'data', 'type', 'positionAbsoluteX', 'positionAbsoluteY']);
    assert.deepEqual(Object.keys(up.node.a).slice(-2), ['width', 'height']);
    assert.deepEqual(Object.keys(up.edge['a-b']).slice(0, 4), ['id', 'source', 'target', 'type']);
    assert.deepEqual(up.instance.slice(0, 6), ['getNodes', 'getNode', 'getInternalNode', 'getEdges', 'getEdge', 'setNodes']);
    assert.ok(up.getHandleConnections.length > 0 && up.nodeConnections.b.length > 0);
  },
  'a connection hands the connection line its props': (up) => {
    const line = up.calls.find(({ name }) => name === 'connection line');
    assert.deepEqual(Object.keys(line.args[0]).slice(0, 2), ['connectionLineType', 'connectionLineStyle']);
  },
};

test('every case names what upstream must hand over', () => {
  assert.deepEqual(Object.keys(expectations).sort(), cases.map((c) => c.name).sort());
});

for (const { name } of cases) {
  test(`after mount: ${name} in upstream's key order`, async () => {
    const { upstream: up, psflow: ps } = await harness.run(name);
    expectations[name](name.startsWith('a mount') ? up.driven : up);
    assert.deepEqual(inOrder(ps), inOrder(up));
  });
}
