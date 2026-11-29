// The nodes and edges a mounted flow hands back after the store changed
// them: the cases `element-keys.test.mjs` runs on both sides through
// `browser/harness.mjs`. Each case drives the flow, then reads the instance's
// nodes and edges, and records every callback that hands over nodes or edges.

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

async function drag(c, target, { dx, dy, from = center(target), steps = 4 }) {
  mouse(target, 'mousedown', from);
  await c.frame();
  for (let i = 1; i <= steps; i++) {
    mouse(window, 'mousemove', { x: from.x + (dx * i) / steps, y: from.y + (dy * i) / steps });
    await c.frame();
  }
  mouse(window, 'mouseup', { x: from.x + dx, y: from.y + dy });
  await c.frame();
}

const node = (c, id) => element(c, `.react-flow__node[data-id="${id}"]`);

// The nodes are written `{ id, data, position }`, which is not the order
// ps-flow's own converter writes, so a node ps-flow rebuilt shows.
const nodes = () => [
  { id: 'a', data: { label: 'A' }, position: { x: 0, y: 0 } },
  { id: 'b', data: { label: 'B' }, position: { x: 200, y: 120 } },
  { id: 'c', data: { label: 'C' }, position: { x: 0, y: 240 } },
];
const edges = () => [
  { id: 'a-b', source: 'a', target: 'b', style: { stroke: 'red' } },
  { id: 'b-c', source: 'b', target: 'c' },
];
const family = () => [
  { id: 'p', data: { label: 'p' }, position: { x: 100, y: 100 }, style: { width: 200, height: 150 } },
  { id: 'k', data: { label: 'k' }, position: { x: 20, y: 20 }, parentId: 'p', expandParent: true },
];

const recorded = (c) => ({
  onNodesChange: c.record('onNodesChange'),
  onEdgesChange: c.record('onEdgesChange'),
  onNodeDragStart: (_event, n, ns) => c.record('onNodeDragStart')(n, ns),
  onNodeDrag: (_event, n, ns) => c.record('onNodeDrag')(n, ns),
  onNodeDragStop: (_event, n, ns) => c.record('onNodeDragStop')(n, ns),
  onSelectionDragStart: (_event, ns) => c.record('onSelectionDragStart')(ns),
  onSelectionDragStop: (_event, ns) => c.record('onSelectionDragStop')(ns),
  onSelectionChange: c.record('onSelectionChange'),
  onNodeClick: (_event, n) => c.record('onNodeClick')(n),
});

const uncontrolled = (c, graph = { nodes: nodes(), edges: edges() }) => ({
  nodes: undefined,
  edges: undefined,
  defaultNodes: graph.nodes,
  defaultEdges: graph.edges ?? [],
  ...recorded(c),
});

// What the instance hands back once the case is driven.
const readBack = async (c, drive) => {
  await drive?.(c);
  await c.settle();
  const { instance } = c.seen;
  return {
    nodes: instance.getNodes(),
    edges: instance.getEdges(),
    object: instance.toObject(),
    internal: instance.getNodes().map((n) => instance.getInternalNode(n.id)),
  };
};

const observed = (result) => ({ calls: result.calls, driven: result.driven });

const cases = [
  {
    name: 'an uncontrolled mount measures its nodes',
    props: (c) => uncontrolled(c),
    drive: (c) => readBack(c),
    observe: observed,
  },
  {
    name: 'an uncontrolled click selects a node',
    props: (c) => uncontrolled(c),
    drive: (c) =>
      readBack(c, async () => {
        const at = center(node(c, 'b'));
        mouse(node(c, 'b'), 'mousedown', at);
        mouse(node(c, 'b'), 'mouseup', at);
        node(c, 'b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
        await c.frame();
      }),
    observe: observed,
  },
  {
    name: 'an uncontrolled drag moves a node',
    props: (c) => uncontrolled(c),
    drive: (c) => readBack(c, () => drag(c, node(c, 'b'), { dx: 40, dy: 30 })),
    observe: observed,
  },
  {
    // The selection is made as a finished selection box leaves it: the
    // nodes selected and `nodesSelectionActive` set, which draws the
    // selection's rectangle.
    name: 'an uncontrolled selection drag moves the selected nodes',
    props: (c) => uncontrolled(c),
    drive: (c) =>
      readBack(c, async () => {
        c.seen.api.getState().addSelectedNodes(['a', 'b']);
        c.seen.api.setState({ nodesSelectionActive: true });
        await c.settle();
        await drag(c, element(c, '.react-flow__nodesselection-rect'), { dx: 30, dy: 20 });
      }),
    observe: observed,
  },
  {
    name: "the instance's update methods",
    props: (c) => uncontrolled(c),
    drive: (c) =>
      readBack(c, async () => {
        const { instance } = c.seen;
        instance.updateNode('a', { selected: true });
        instance.updateNode('b', (n) => ({ position: { x: n.position.x + 10, y: n.position.y } }));
        instance.updateNodeData('c', { extra: 1 });
        instance.updateEdge('a-b', { label: 'ab' });
        instance.updateEdgeData('b-c', { weight: 2 });
        await c.frame();
      }),
    observe: observed,
  },
  {
    name: "the instance's addNodes and addEdges",
    props: (c) => uncontrolled(c),
    drive: (c) =>
      readBack(c, async () => {
        c.seen.instance.addNodes([{ id: 'd', data: { label: 'D' }, position: { x: 300, y: 300 }, selected: true }]);
        c.seen.instance.addEdges([{ id: 'c-d', source: 'c', target: 'd', label: 'cd' }]);
        await c.frame();
      }),
    observe: observed,
  },
  {
    name: 'a child dragged past its parent expands it',
    props: (c) => uncontrolled(c, { nodes: family() }),
    drive: (c) => readBack(c, () => drag(c, node(c, 'k'), { dx: 260, dy: 200 })),
    observe: observed,
  },
];

export default cases;
