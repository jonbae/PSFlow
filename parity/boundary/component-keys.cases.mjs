// The props consumer components receive, and the objects the hooks and the
// instance hand over: the cases `component-keys.test.mjs` runs on both sides
// through `browser/harness.mjs`.
//
// A component can render more than once, and the two libraries need not
// render it the same number of times, so each probe keeps the props of its
// last render, by id, and the case reads them once the flow has settled.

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

// Probes: a node type, an edge type and a connection line that keep what
// they were last handed.
const probes = (c) => {
  c.last = { node: {}, nodeConnections: {}, handleConnections: {}, edge: {}, line: null };
  const keep = (where, id, value) => {
    c.last[where][id] = value;
  };
  function ProbeNode(props) {
    keep('node', props.id, props);
    keep('nodeConnections', props.id, c.library.useNodeConnections());
    keep('handleConnections', props.id, c.library.useHandleConnections({ type: 'source' }));
    return c.h(
      'div',
      null,
      c.h(c.library.Handle, { type: 'target', position: 'left' }),
      props.data.label,
      c.h(c.library.Handle, { type: 'source', position: 'right' })
    );
  }
  function ProbeEdge(props) {
    keep('edge', props.id, props);
    return c.h(c.library.BaseEdge, { path: `M${props.sourceX},${props.sourceY} L${props.targetX},${props.targetY}` });
  }
  function ProbeLine(props) {
    c.last.line = props;
    return null;
  }
  return { ProbeNode, ProbeEdge, ProbeLine };
};

const flow = (c) => {
  const { ProbeNode, ProbeEdge, ProbeLine } = probes(c);
  return {
    nodes: [
      { id: 'a', type: 'probe', data: { label: 'A' }, position: { x: 0, y: 0 } },
      { id: 'b', type: 'probe', data: { label: 'B' }, position: { x: 300, y: 150 }, dragHandle: '.drag' },
    ],
    edges: [
      { id: 'a-b', type: 'probe', source: 'a', target: 'b', label: 'ab', data: { weight: 1 }, markerEnd: 'arrow' },
    ],
    nodeTypes: { probe: ProbeNode },
    edgeTypes: { probe: ProbeEdge },
    connectionLineComponent: ProbeLine,
  };
};

const observed = (result) => ({ driven: result.driven, calls: result.calls });

const cases = [
  {
    name: 'a mount hands its components their props',
    props: (c) => flow(c),
    drive: (c) => {
      const { instance, api } = c.seen;
      return {
        node: c.last.node,
        nodeConnections: c.last.nodeConnections,
        handleConnections: c.last.handleConnections,
        edge: c.last.edge,
        instance: Object.keys(instance),
        storeApi: Object.keys(api),
        getHandleConnections: instance.getHandleConnections({ type: 'source', nodeId: 'a' }),
        getNodeConnections: instance.getNodeConnections({ nodeId: 'b' }),
      };
    },
    observe: observed,
  },
  {
    // Recorded with the pointer still down, which serializes the props then,
    // and released over the pane.
    name: 'a connection hands the connection line its props',
    props: (c) => flow(c),
    drive: async (c) => {
      const source = element(c, '.react-flow__node[data-id="a"] .react-flow__handle.source');
      const from = center(source);
      mouse(source, 'mousedown', from);
      await c.frame();
      for (let i = 1; i <= 4; i++) {
        mouse(document, 'mousemove', { x: from.x + 20 * i, y: from.y + 30 * i });
        await c.frame();
      }
      await c.frame();
      c.record('connection line')(c.last.line);
      mouse(document, 'mouseup', { x: from.x + 80, y: from.y + 120 });
      await c.frame();
    },
    observe: observed,
  },
];

export default cases;
