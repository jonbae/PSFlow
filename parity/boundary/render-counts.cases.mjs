// How often a consumer's components render: the cases `render-counts.test.mjs`
// runs on both sides through `browser/harness.mjs`.
//
// A custom node or edge, and a component that reads the store through a
// hook, is the consumer's own code, and each render of it runs that code.
// Both sides run the same React, so for the same steps the counts are the
// library's doing. Each case counts renders by component and reads the
// counts after every step.
import { createElement as h, useCallback, useState } from 'react';

const element = (c, selector) => {
  const found = c.container.querySelector(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};

const center = (target) => {
  const box = target.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

const mouse = (target, type, { x, y }) =>
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === 'mouseup' ? 0 : 1,
    })
  );

// Each event's updates settle before the next event, so a count does not
// depend on whether two updates happened to land in one frame, which on a
// loaded machine they can on one side and not the other.
async function drag(c, target, from, dx, dy) {
  mouse(target, 'mousedown', from);
  await c.settle();
  for (let i = 1; i <= 4; i++) {
    mouse(window, 'mousemove', { x: from.x + (dx * i) / 4, y: from.y + (dy * i) / 4 });
    await c.settle();
  }
  mouse(window, 'mouseup', { x: from.x + dx, y: from.y + dy });
  await c.settle();
}

// The consumer's components, each counting its renders under its own name.
const components = (c) => {
  c.renders = {};
  const count = (name) => {
    c.renders[name] = (c.renders[name] ?? 0) + 1;
  };
  const { library } = c;
  function CountedNode(props) {
    count(`node ${props.id}`);
    return h(
      'div',
      null,
      h(library.Handle, { type: 'target', position: 'left' }),
      props.data.label,
      h(library.Handle, { type: 'source', position: 'right' })
    );
  }
  function CountedEdge(props) {
    count(`edge ${props.id}`);
    return h(library.BaseEdge, { path: `M${props.sourceX},${props.sourceY} L${props.targetX},${props.targetY}` });
  }
  function NodeCount() {
    count('useStore node count');
    library.useStore((s) => s.nodes.length);
    return null;
  }
  function Viewport() {
    count('useViewport');
    library.useViewport();
    return null;
  }
  function Nodes() {
    count('useNodes');
    library.useNodes();
    return null;
  }
  function CountedMiniMapNode(props) {
    count(`minimap node ${props.id}`);
    return h('rect', { x: props.x, y: props.y, width: props.width, height: props.height });
  }
  const onMiniMapNodeClick = () => {};
  return {
    nodeTypes: { counted: CountedNode },
    edgeTypes: { counted: CountedEdge },
    readers: [h(NodeCount, { key: 'count' }), h(Viewport, { key: 'viewport' }), h(Nodes, { key: 'nodes' })],
    // A minimap that draws each node with the consumer's component. A colour
    // given as a string, and a click handler, are props upstream's minimap
    // hands each node's `memo` wrapper.
    miniMap: (props) =>
      h(library.MiniMap, {
        key: 'minimap',
        nodeComponent: CountedMiniMapNode,
        nodeColor: 'red',
        onNodeClick: onMiniMapNodeClick,
        ...props,
      }),
  };
};

// With `dimensions`, each node gives its width and height, and with
// `handles`, its handles, which upstream reads instead of measuring the node
// first.
const nodes = ({ dimensions = false, handles = false } = {}) =>
  ['a', 'b', 'c'].map((id, i) => ({
    id,
    type: 'counted',
    data: { label: id },
    position: { x: i * 200, y: i * 80 },
    ...(dimensions ? { width: 150, height: 40 } : {}),
    ...(handles
      ? {
          handles: [
            { type: 'target', position: 'left', x: 0, y: 20 },
            { type: 'source', position: 'right', x: 150, y: 20 },
          ],
        }
      : {}),
  }));

const edges = () => [
  { id: 'a-b', type: 'counted', source: 'a', target: 'b' },
  { id: 'b-c', type: 'counted', source: 'b', target: 'c' },
];

// The steps every case drives, reading the counts after each.
async function steps(c) {
  const counts = [];
  const read = (label) => counts.push([label, { ...c.renders }]);
  read('mount');

  const b = element(c, '.react-flow__node[data-id="b"]');
  const at = center(b);
  mouse(b, 'mousedown', at);
  mouse(b, 'mouseup', at);
  b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
  await c.settle();
  read('click');

  // Node b sits away from the flow's edges. A drag near one autopans, and
  // the autopan moves the viewport once per frame while the pointer is down,
  // so its count would depend on how long the drag took.
  const dragged = element(c, '.react-flow__node[data-id="b"]');
  await drag(c, dragged, center(dragged), 40, 30);
  await c.settle();
  read('node drag');

  const box = c.container.getBoundingClientRect();
  await drag(c, element(c, '.react-flow__pane'), { x: box.left + 700, y: box.top + 500 }, -40, -40);
  await c.settle();
  read('pan');

  await c.seen.instance.zoomTo(1.5);
  await c.settle();
  read('zoomTo');

  c.container.style.width = '700px';
  await c.settle();
  read('container resize');
  c.container.style.width = '800px';
  return counts;
}

// An uncontrolled flow: the store holds the nodes and edges, seeded from
// `defaultNodes` and `defaultEdges`.
const uncontrolled = (c, options) => {
  const { nodeTypes, edgeTypes, readers, miniMap } = components(c);
  c.readers = readers;
  c.miniMap = miniMap;
  return {
    nodes: undefined,
    edges: undefined,
    defaultNodes: nodes(options),
    defaultEdges: edges(),
    nodeTypes,
    edgeTypes,
  };
};

const miniMapNodes = ['minimap node a', 'minimap node b', 'minimap node c'];

const cases = [
  {
    // Upstream's minimap subscribes to the node ids, and a `memo` wrapper per
    // node to that node's drawing, so a step re-renders only the minimap
    // nodes it changed.
    name: 'an uncontrolled flow with a minimap',
    alsoCounted: miniMapNodes,
    props: (c) => {
      const props = uncontrolled(c);
      c.readers = [...c.readers, c.miniMap()];
      return props;
    },
    children: (c) => c.readers,
    drive: steps,
    observe: (result) => result.driven,
  },
  {
    name: 'an uncontrolled flow',
    props: (c) => uncontrolled(c),
    children: (c) => c.readers,
    drive: steps,
    observe: (result) => result.driven,
  },
  {
    name: 'an uncontrolled flow whose nodes predefine their dimensions and handles',
    props: (c) => uncontrolled(c, { dimensions: true, handles: true }),
    children: (c) => c.readers,
    drive: steps,
    observe: (result) => result.driven,
  },
  {
    // The flow is given its nodes and edges and ignores each change, so the
    // nodes keep the dimensions and handles they predefine. Upstream draws
    // each edge from those handles at mount, and again once it measures
    // them.
    name: 'a flow that ignores its changes, whose nodes predefine their dimensions and handles',
    props: (c) => {
      const { nodeTypes, edgeTypes, readers } = components(c);
      c.readers = readers;
      return {
        nodes: nodes({ dimensions: true, handles: true }),
        edges: edges(),
        onNodesChange: () => {},
        onEdgesChange: () => {},
        nodeTypes,
        edgeTypes,
      };
    },
    children: (c) => c.readers,
    drive: steps,
    observe: (result) => result.driven,
  },
  {
    // The consumer's component re-renders with nothing new to give the flow:
    // the same nodes, edges, callbacks and types.
    name: 'a parent re-render that changes nothing the flow is given',
    props: (c) => {
      const { nodeTypes, edgeTypes, readers } = components(c);
      c.readers = readers;
      c.given = { nodes: nodes(), edges: edges(), onNodesChange: () => {}, onEdgesChange: () => {}, nodeTypes, edgeTypes };
      return {};
    },
    children: (c) => c.readers,
    root: (c) =>
      function Parent({ props, children, Probe }) {
        const [, setTick] = useState(0);
        c.rerender = () => setTick((tick) => tick + 1);
        return h(c.library.ReactFlow, { ...props, ...c.given }, children, h(Probe));
      },
    drive: async (c) => {
      const counts = [['mount', { ...c.renders }]];
      for (const label of ['first re-render', 'second re-render']) {
        c.rerender();
        await c.settle();
        counts.push([label, { ...c.renders }]);
      }
      return counts;
    },
    observe: (result) => result.driven,
  },
  {
    // The consumer's component re-renders and gives the minimap a new
    // `style`, and every other prop again. Upstream's minimap re-renders, and
    // no minimap node does.
    name: 'a parent re-render that gives the minimap only a new style',
    alsoCounted: miniMapNodes,
    props: (c) => {
      const { nodeTypes, edgeTypes, readers, miniMap } = components(c);
      c.readers = readers;
      c.miniMap = miniMap;
      // The flow ignores its changes, so its nodes give their dimensions,
      // without which the minimap draws none.
      c.given = {
        nodes: nodes({ dimensions: true }),
        edges: edges(),
        onNodesChange: () => {},
        onEdgesChange: () => {},
        nodeTypes,
        edgeTypes,
      };
      return {};
    },
    children: (c) => c.readers,
    root: (c) =>
      function Parent({ props, children, Probe }) {
        const [tick, setTick] = useState(0);
        c.rerender = () => setTick((current) => current + 1);
        return h(c.library.ReactFlow, { ...props, ...c.given }, children, c.miniMap({ style: { zIndex: 5 + tick } }), h(Probe));
      },
    drive: async (c) => {
      const counts = [['mount', { ...c.renders }]];
      for (const label of ['first re-render', 'second re-render']) {
        c.rerender();
        await c.settle();
        counts.push([label, { ...c.renders }]);
      }
      return counts;
    },
    observe: (result) => result.driven,
  },
  {
    // The consumer holds the nodes and edges in state and applies each
    // change with the library's own `applyNodeChanges` and
    // `applyEdgeChanges`, as upstream's documentation does.
    name: 'a controlled flow',
    props: (c) => {
      const { nodeTypes, edgeTypes, readers } = components(c);
      c.readers = readers;
      return { nodeTypes, edgeTypes };
    },
    children: (c) => c.readers,
    root: (c) =>
      function Controlled({ props, children, Probe }) {
        const [flowNodes, setNodes] = useState(nodes);
        const [flowEdges, setEdges] = useState(edges);
        const onNodesChange = useCallback((changes) => setNodes((current) => c.library.applyNodeChanges(changes, current)), []);
        const onEdgesChange = useCallback((changes) => setEdges((current) => c.library.applyEdgeChanges(changes, current)), []);
        return h(
          c.library.ReactFlow,
          { ...props, nodes: flowNodes, edges: flowEdges, onNodesChange, onEdgesChange },
          children,
          h(Probe)
        );
      },
    drive: steps,
    observe: (result) => result.driven,
  },
];

export default cases;
