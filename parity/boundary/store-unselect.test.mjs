// `unselectNodesAndEdges` and `resetSelectedElements`, entered from
// JavaScript, against upstream. Each works out its node changes and its edge
// changes first, then calls `triggerNodeChanges` and `triggerEdgeChanges` in
// turn. In an uncontrolled flow, each trigger applies its changes with its
// own `set` before its callback, so the store notifies once per kind, and
// `onNodesChange` still reads the edges as they were. The edge trigger
// applies its changes to the edges it reads when it runs, after
// `onNodesChange`.
//
// Each check runs the same consumer code over both libraries and compares
// the order of what it observed. A server render mounts each flow and hands
// the probe the store, and an uncontrolled flow is seeded with
// `setDefaultNodesAndEdges`, as `StoreUpdater` seeds it on mount.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as upstream from '@xyflow/react';
import * as psflow from '../../index.js';

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const sides = [upstream, psflow];

const graph = () => ({
  nodes: ['a', 'b', 'c'].map((id, i) => ({
    id,
    position: { x: i * 100, y: 0 },
    data: { label: id },
    measured: { width: 40, height: 20 },
    ...(id !== 'b' ? { selected: true } : {}),
  })),
  edges: [
    { id: 'ab', source: 'a', target: 'b', selected: true },
    { id: 'bc', source: 'b', target: 'c', selected: true },
    { id: 'ca', source: 'c', target: 'a' },
  ],
});

function mount(library, { uncontrolled }) {
  const flow = {};
  function Probe() {
    flow.api = library.useStoreApi();
    return null;
  }
  const { nodes, edges } = graph();
  const props = uncontrolled ? { defaultNodes: nodes, defaultEdges: edges } : { nodes, edges };
  renderToStaticMarkup(createElement(library.ReactFlow, { ...props, children: createElement(Probe) }));
  if (uncontrolled) flow.api.getState().setDefaultNodesAndEdges(nodes, edges);
  return flow;
}

// What a callback or a listener reads: the selected internal nodes, and the
// selected edges in `edges` and in the lookup.
const selection = (state) => ({
  internalNodes: [...state.nodeLookup.values()].filter((node) => node.selected).map((node) => node.id),
  edges: state.edges.filter((edge) => edge.selected).map((edge) => edge.id),
  edgeLookup: [...state.edgeLookup.values()].filter((edge) => edge.selected).map((edge) => edge.id),
});

const changes = (list) => list.map((change) => [change.type, change.id, change.selected]);

// `onNodesChange` may do more than record, such as write the edges.
function observe(api, { duringNodesChange = () => {} } = {}) {
  const calls = [];
  api.setState({
    onNodesChange: (list) => {
      calls.push(['onNodesChange', changes(list), selection(api.getState())]);
      duringNodesChange(api);
    },
    onEdgesChange: (list) => calls.push(['onEdgesChange', changes(list), selection(api.getState())]),
  });
  api.subscribe((state) => calls.push(['listener', selection(state)]));
  return calls;
}

const both = (run) => {
  const [up, ps] = sides.map((library) => run(library));
  return { up, ps };
};

const actions = [
  ['unselectNodesAndEdges()', (state) => state.unselectNodesAndEdges()],
  [
    'unselectNodesAndEdges with nodes and edges',
    (state) => state.unselectNodesAndEdges({ nodes: [state.nodes[2]], edges: [state.edges[0]] }),
  ],
  ['resetSelectedElements()', (state) => state.resetSelectedElements()],
];

const modes = [
  ['controlled', false],
  ['uncontrolled', true],
];

for (const [mode, uncontrolled] of modes) {
  for (const [name, act] of actions) {
    test(`${mode}: ${name} triggers its node changes, then its edge changes`, () => {
      const { up, ps } = both((library) => {
        const { api } = mount(library, { uncontrolled });
        const calls = observe(api);
        act(api.getState());
        return calls;
      });
      assert.deepEqual(ps, up);
      assert.deepEqual(
        up.filter(([name]) => name !== 'listener').map(([name]) => name),
        ['onNodesChange', 'onEdgesChange']
      );
    });
  }

  // The edge changes were worked out before `onNodesChange` ran, and the edge
  // trigger applies them to the edges as they are when it runs.
  test(`${mode}: the edge changes apply to the edges onNodesChange wrote`, () => {
    const { up, ps } = both((library) => {
      const { api } = mount(library, { uncontrolled });
      const calls = observe(api, {
        duringNodesChange: (store) =>
          store.setState({
            edges: [...store.getState().edges, { id: 'cb', source: 'c', target: 'b', selected: true }],
          }),
      });
      api.getState().unselectNodesAndEdges();
      calls.push(['after', selection(api.getState())]);
      return calls;
    });
    assert.deepEqual(ps, up);
  });
}

test('upstream notifies once per kind in an uncontrolled flow', () => {
  const { api } = mount(upstream, { uncontrolled: true });
  const calls = observe(api);
  api.getState().unselectNodesAndEdges();
  assert.deepEqual(
    calls.map(([name]) => name),
    ['listener', 'onNodesChange', 'listener', 'onEdgesChange']
  );
});
