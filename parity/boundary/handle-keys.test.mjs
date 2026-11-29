// Handles, internal nodes and connections, key for key and in upstream's
// order.
//
// Upstream builds each of these once, as an object literal, and copies them
// only by spreading, so a copy keeps the original's order:
//
// - `adoptUserNodes` writes `internals` as `{ positionAbsolute, handleBounds,
//   z, userNode }`, `handleBounds` included while it is `undefined`, and
//   `updateChildNode` adds `rootParentIndex` to a parent's `internals`
//   afterwards.
// - `getHandleBounds` writes a measured handle as `{ id, type, nodeId,
//   position, x, y, width, height }`, and `parseHandles` writes a handle the
//   node declares as `{ id, width, height, nodeId, x, y, position, type }`.
// - `XYHandle` writes a connection as `{ source, sourceHandle, target,
//   targetHandle }`.
//
// `assert.deepEqual` does not compare key order, so both sides go through
// `inOrder` first. Declared handles and `rootParentIndex` are read in a server
// render, where no measurement replaces what adoption wrote. Measured handles
// and connections run through `browser/harness.mjs` with the cases in
// `handle-keys.cases.mjs`.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as upstream from '@xyflow/react';
import * as psflow from '../../index.js';
import { serializeValue } from '../system/harness/serialize.mjs';
import { open } from './browser/harness.mjs';
import cases from './handle-keys.cases.mjs';

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const sides = [upstream, psflow];

const inOrder = (value) =>
  Array.isArray(value)
    ? value.map(inOrder)
    : value !== null && typeof value === 'object'
      ? { entries: Object.keys(value).map((key) => [key, inOrder(value[key])]) }
      : value;

// Every object's keys in `value`, by path, so a test can say what upstream
// wrote without restating the values.
const keysAt = (value, path = '') =>
  Array.isArray(value)
    ? value.flatMap((item, i) => keysAt(item, `${path}/${i}`))
    : value !== null && typeof value === 'object'
      ? [[path, Object.keys(value)], ...Object.keys(value).flatMap((key) => keysAt(value[key], `${path}/${key}`))]
      : [];

const keysOf = (value, path) => keysAt(value).find(([at]) => at === path)?.[1];

test('inOrder tells two key orders apart', () => {
  assert.notDeepEqual(inOrder({ source: 'a', target: 'b' }), inOrder({ target: 'b', source: 'a' }));
});

// ── Adoption, in a server render ───────────────────────────────────────

const declared = {
  id: 'declared',
  position: { x: 0, y: 0 },
  data: { label: 'declared' },
  measured: { width: 100, height: 40 },
  handles: [
    { id: 'out', type: 'source', position: 'right', x: 100, y: 20, width: 6, height: 6 },
    { type: 'target', position: 'left', x: 0, y: 20 },
  ],
};
const unmeasured = { id: 'unmeasured', position: { x: 200, y: 0 }, data: { label: 'unmeasured' } };
const parent = { id: 'parent', position: { x: 0, y: 200 }, data: { label: 'parent' }, measured: { width: 300, height: 200 } };
const child = { id: 'child', parentId: 'parent', position: { x: 10, y: 10 }, data: { label: 'child' }, measured: { width: 50, height: 20 } };

function adopted(library, props) {
  const flow = {};
  function Probe() {
    flow.api = library.useStoreApi();
    flow.instance = library.useReactFlow();
    return null;
  }
  renderToStaticMarkup(createElement(library.ReactFlow, { ...props, children: createElement(Probe) }));
  const state = flow.api.getState();
  return serializeValue({
    lookup: Object.fromEntries([...state.nodeLookup].map(([id, node]) => [id, node.internals])),
    instance: state.nodes.map((node) => flow.instance.getInternalNode(node.id).internals),
  });
}

const adoptions = [
  [
    'a node that declares its handles',
    { nodes: [declared] },
    (up) => {
      assert.deepEqual(keysOf(up, '/lookup/declared'), ['positionAbsolute', 'handleBounds', 'z', 'userNode']);
      assert.deepEqual(keysOf(up, '/lookup/declared/handleBounds/source/0'), ['id', 'width', 'height', 'nodeId', 'x', 'y', 'position', 'type']);
    },
  ],
  [
    'a node not yet measured',
    { nodes: [unmeasured] },
    (up) => assert.deepEqual(keysOf(up, '/lookup/unmeasured'), ['positionAbsolute', 'handleBounds', 'z', 'userNode']),
  ],
  [
    'a parent under zIndexMode auto',
    { nodes: [parent, child], zIndexMode: 'auto' },
    (up) => assert.deepEqual(keysOf(up, '/lookup/parent'), ['positionAbsolute', 'handleBounds', 'z', 'userNode', 'rootParentIndex']),
  ],
];

for (const [name, props, expect] of adoptions) {
  test(`adoption: ${name} has upstream's internals, in upstream's order`, () => {
    const [up, ps] = sides.map((library) => adopted(library, props));
    expect(up);
    assert.deepEqual(inOrder(ps), inOrder(up));
  });
}

// ── After mount, in a browser ──────────────────────────────────────────

let harness;

before(async () => {
  harness = await open(fileURLToPath(new URL('./handle-keys.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

const measured = ['id', 'type', 'nodeId', 'position', 'x', 'y', 'width', 'height'];
const connection = ['source', 'sourceHandle', 'target', 'targetHandle'];

// What upstream must write in each case, so that a case that stopped
// reaching its object fails rather than comparing two empty lists.
const expectations = {
  'a mount measures each node and its handles': (up) => {
    assert.deepEqual(keysOf(up.driven, '/0/internals'), ['positionAbsolute', 'handleBounds', 'z', 'userNode']);
    assert.deepEqual(keysOf(up.driven, '/0/internals/handleBounds/source/0'), measured);
    assert.deepEqual(keysOf(up.driven, '/1/internals/handleBounds/target/0'), measured);
  },
  'a connection from a source handle to a target handle': (up) => {
    assert.deepEqual(keysOf(up.driven, '/fromHandle'), measured);
    assert.deepEqual(keysOf(up.driven, '/toHandle'), measured);
    const onConnect = up.calls.find(({ name }) => name === 'onConnect');
    assert.deepEqual(Object.keys(onConnect.args[0]), connection);
    const isValid = up.calls.find(({ name }) => name === 'isValidConnection');
    assert.deepEqual(Object.keys(isValid.args[0]), connection);
    const end = up.calls.find(({ name }) => name === 'onConnectEnd');
    assert.deepEqual(keysOf(end.args, '/0/fromHandle'), measured);
    assert.deepEqual(keysOf(end.args, '/0/fromNode/internals'), ['positionAbsolute', 'handleBounds', 'z', 'userNode']);
  },
};

test('every browser case names what upstream must write', () => {
  assert.deepEqual(Object.keys(expectations).sort(), cases.map((c) => c.name).sort());
});

for (const { name } of cases) {
  test(`after mount: ${name} hands over upstream's keys in upstream's order`, async () => {
    const { upstream: up, psflow: ps } = await harness.run(name);
    expectations[name](up);
    assert.deepEqual(inOrder(ps), inOrder(up));
  });
}
