// A mounted flow's elements, with their attributes in the order each element
// holds them: the cases `attribute-order.test.mjs` runs on both sides through
// `browser/harness.mjs`.
//
// The flow carries what wrote its attributes in another order on ps-flow's
// side: the controls panel, handles with and without an id, a handle given
// a `style` and another attribute, built-in edges with markers and a label,
// and a custom edge that hands `<BaseEdge />` attributes of its own.

// Every element under the flow, as its tag and its attribute names in order.
const attributeOrder = (root) =>
  [root, ...root.querySelectorAll('*')].map((el) => [el.tagName.toLowerCase(), el.getAttributeNames()]);

const flow = (c) => {
  const { h, library } = c;
  function HandleNode({ data }) {
    return h(
      'div',
      null,
      h(library.Handle, { type: 'target', position: 'left', style: { top: 10 }, 'data-probe': 'in' }),
      data.label,
      h(library.Handle, { type: 'source', position: 'right', id: 'out' })
    );
  }
  function PathEdge({ id, sourceX, sourceY, targetX, targetY, markerEnd }) {
    return h(library.BaseEdge, {
      id,
      path: `M${sourceX},${sourceY} L${targetX},${targetY}`,
      strokeDasharray: '4 2',
      'data-probe': 'edge',
      markerEnd,
      'aria-label': 'custom',
      style: { stroke: 'teal' },
    });
  }
  return {
    nodes: [
      { id: 'a', type: 'input', data: { label: 'A' }, position: { x: 0, y: 0 } },
      { id: 'b', type: 'handles', data: { label: 'B' }, position: { x: 250, y: 120 } },
      { id: 'c', type: 'output', data: { label: 'C' }, position: { x: 0, y: 260 } },
    ],
    edges: [
      {
        id: 'a-b',
        source: 'a',
        target: 'b',
        label: 'to b',
        markerEnd: { type: 'arrowclosed' },
        markerStart: { type: 'arrow' },
      },
      { id: 'b-c', type: 'path', source: 'b', sourceHandle: 'out', target: 'c', markerEnd: { type: 'arrow' } },
      { id: 'a-c', source: 'a', target: 'c', style: { stroke: 'red' }, label: 'styled', labelBgPadding: [4, 2] },
    ],
    nodeTypes: { handles: HandleNode },
    edgeTypes: { path: PathEdge },
  };
};

const cases = [
  {
    name: 'a mount with controls, a minimap, handles and edges',
    props: (c) => flow(c),
    children: (c) => [c.h(c.library.Controls, { key: 'controls' }), c.h(c.library.MiniMap, { key: 'minimap' })],
    drive: (c) => attributeOrder(c.container),
    observe: (result) => result.driven,
  },
];

export default cases;
