// The change objects `onNodesChange` and `onEdgesChange` receive, key for key
// and in upstream's order.
//
// Upstream writes each change as an object literal at the place it makes it,
// so the order of its keys is the order that literal names them, and it
// differs between producers: `createSelectionChange` writes `{ id, type,
// selected }`, `getElementsDiffChanges` writes `{ item, type, index }`, and
// the resizer spreads each child as `{ ...childChange, type: 'position' }`,
// which brings the child's `extent` key along whether it is set or not.
// `Object.keys`, `JSON.stringify` and a console print all show that order.
//
// `assert.deepEqual` does not compare key order, so both sides' calls go
// through `inOrder` first, which writes each object as its entries.
//
// The store's own actions run in a server render, as the other store tests
// run them. A measurement, a drag, a resize and the batch queue need a mounted
// flow, and run through `browser/harness.mjs` with the cases in
// `change-keys.cases.mjs`.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as upstream from '@xyflow/react';
import * as psflow from '../../index.js';
import { serializeValue } from '../system/harness/serialize.mjs';
import { open } from './browser/harness.mjs';
import cases from './change-keys.cases.mjs';

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const sides = [upstream, psflow];

const inOrder = (value) =>
  Array.isArray(value)
    ? value.map(inOrder)
    : value !== null && typeof value === 'object'
      ? { entries: Object.keys(value).map((key) => [key, inOrder(value[key])]) }
      : value;

const changeCallbacks = ['onNodesChange', 'onEdgesChange'];

// The keys of every change in `calls`, as `[callback, keys]` pairs.
const keyLists = (calls) =>
  calls
    .filter(({ name }) => changeCallbacks.includes(name))
    .flatMap(({ name, args }) => args[0].map((change) => [name, Object.keys(change)]));

const assertProduces = (calls, expected) => {
  const produced = keyLists(calls).map((pair) => JSON.stringify(pair));
  for (const pair of expected) {
    assert.ok(produced.includes(JSON.stringify(pair)), `upstream produced no ${JSON.stringify(pair)}: ${produced.join(', ')}`);
  }
};

test('inOrder tells two key orders apart', () => {
  assert.notDeepEqual(inOrder({ id: 'a', type: 'select' }), inOrder({ type: 'select', id: 'a' }));
  assert.deepEqual(inOrder([{ id: 'a', type: 'select' }]), inOrder([{ id: 'a', type: 'select' }]));
});

// ── The store's own actions, in a server render ────────────────────────

const graph = () => ({
  nodes: [
    { id: 'a', position: { x: 0, y: 0 }, data: { label: 'a' }, measured: { width: 40, height: 20 }, selected: true },
    { id: 'b', position: { x: 100, y: 100 }, data: { label: 'b' }, measured: { width: 40, height: 20 } },
    { id: 'c', position: { x: 200, y: 0 }, data: { label: 'c' }, measured: { width: 40, height: 20 } },
  ],
  edges: [
    { id: 'ab', source: 'a', target: 'b', selected: true },
    { id: 'bc', source: 'b', target: 'c' },
  ],
});

function mount(library, { uncontrolled = false } = {}) {
  const flow = {};
  function Probe() {
    flow.api = library.useStoreApi();
    flow.instance = library.useReactFlow();
    return null;
  }
  const { nodes, edges } = graph();
  const props = uncontrolled ? { defaultNodes: nodes, defaultEdges: edges } : { nodes, edges };
  renderToStaticMarkup(createElement(library.ReactFlow, { ...props, children: createElement(Probe) }));
  if (uncontrolled) flow.api.getState().setDefaultNodesAndEdges(nodes, edges);
  return flow;
}

async function observed(library, options, step) {
  const flow = mount(library, options);
  const calls = [];
  const record = (name) => (changes) => calls.push(serializeValue({ name, args: [changes] }));
  flow.api.setState({ onNodesChange: record('onNodesChange'), onEdgesChange: record('onEdgesChange') });
  await step(flow);
  return calls;
}

const select = ['id', 'type', 'selected'];
const remove = ['id', 'type'];

const steps = [
  ['addSelectedNodes', ({ api }) => api.getState().addSelectedNodes(['b']), [['onNodesChange', select], ['onEdgesChange', select]]],
  ['addSelectedEdges', ({ api }) => api.getState().addSelectedEdges(['bc']), [['onEdgesChange', select], ['onNodesChange', select]]],
  [
    'addSelectedNodes under multi-selection',
    ({ api }) => {
      api.setState({ multiSelectionActive: true });
      api.getState().addSelectedNodes(['b']);
    },
    [['onNodesChange', select]],
  ],
  ['unselectNodesAndEdges', ({ api }) => api.getState().unselectNodesAndEdges(), [['onNodesChange', select], ['onEdgesChange', select]]],
  ['resetSelectedElements', ({ api }) => api.getState().resetSelectedElements(), [['onNodesChange', select], ['onEdgesChange', select]]],
  [
    "the instance's deleteElements",
    ({ instance }) => instance.deleteElements({ nodes: [{ id: 'b' }] }),
    [['onNodesChange', remove], ['onEdgesChange', remove]],
  ],
  [
    'a change the consumer wrote, keys in its own order',
    ({ api }) => {
      api.getState().triggerNodeChanges([{ selected: false, type: 'select', id: 'a', extra: 1 }]);
      api.getState().triggerEdgeChanges([{ type: 'remove', id: 'bc' }]);
    },
    [['onNodesChange', ['selected', 'type', 'id', 'extra']], ['onEdgesChange', ['type', 'id']]],
  ],
];

for (const [mode, options] of [['controlled', {}], ['uncontrolled', { uncontrolled: true }]]) {
  for (const [name, step, expected] of steps) {
    test(`${mode}: ${name} hands over upstream's keys in upstream's order`, async () => {
      const [up, ps] = await Promise.all(sides.map((library) => observed(library, options, step)));
      assertProduces(up, expected);
      assert.deepEqual(inOrder(ps), inOrder(up));
    });
  }
}

// ── After mount, in a browser ──────────────────────────────────────────

let harness;

before(async () => {
  harness = await open(fileURLToPath(new URL('./change-keys.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

const position = ['id', 'type', 'position'];
const dimensions = ['id', 'type', 'dimensions'];

// What each browser case must show upstream producing, so that a case that
// stopped driving its producer fails rather than comparing two empty lists.
const expectations = {
  'a mount measures its nodes': [['onNodesChange', dimensions]],
  'a node drag moves the node': [['onNodesChange', [...position, 'dragging']]],
  'an arrow key moves the selected node': [['onNodesChange', [...position, 'dragging']]],
  'a child dragged past its parent expands it to the bottom right': [
    ['onNodesChange', [...position, 'dragging']],
    ['onNodesChange', ['id', 'type', 'setAttributes', 'dimensions']],
  ],
  'a child dragged past its parent expands it to the top left': [
    ['onNodesChange', [...position, 'dragging']],
    ['onNodesChange', position],
    ['onNodesChange', ['id', 'type', 'setAttributes', 'dimensions']],
  ],
  'a resize from the top left moves the node and its children': [
    ['onNodesChange', position],
    ['onNodesChange', ['id', 'type', 'resizing', 'setAttributes', 'dimensions']],
    ['onNodesChange', ['id', 'position', 'extent', 'type']],
    ['onNodesChange', ['id', 'type', 'resizing', 'dimensions']],
  ],
  'a resize from the bottom right changes only the dimensions': [
    ['onNodesChange', ['id', 'type', 'resizing', 'setAttributes', 'dimensions']],
    ['onNodesChange', ['id', 'type', 'resizing', 'dimensions']],
  ],
  "the instance's setNodes and setEdges add, replace and remove": [
    ['onNodesChange', ['id', 'item', 'type']],
    ['onNodesChange', ['item', 'type', 'index']],
    ['onNodesChange', remove],
    ['onEdgesChange', ['id', 'item', 'type']],
    ['onEdgesChange', ['item', 'type', 'index']],
    ['onEdgesChange', remove],
  ],
  'a node click selects it': [['onNodesChange', select]],
};

test('every browser case names what upstream must produce', () => {
  assert.deepEqual(Object.keys(expectations).sort(), cases.map((c) => c.name).sort());
});

for (const { name } of cases) {
  test(`after mount: ${name} hands over upstream's keys in upstream's order`, async () => {
    const { upstream: up, psflow: ps } = await harness.run(name);
    assertProduces(up, expectations[name]);
    assert.deepEqual(inOrder(ps), inOrder(up));
  });
}

test("after mount: an added or replaced item is the consumer's own object", async () => {
  const { upstream: up, psflow: ps } = await harness.run("the instance's setNodes and setEdges add, replace and remove");
  const identities = (calls) => calls.filter(({ name }) => name === 'consumer items').flatMap(({ args }) => args[0]);
  assert.deepEqual(identities(up).filter((same) => same !== null), [true, true, true, true]);
  assert.deepEqual(identities(ps), identities(up));
});
