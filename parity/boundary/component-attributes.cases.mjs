// Components handed props upstream reads and ps-flow's records may not name:
// the cases `component-attributes.test.mjs` runs on both sides through
// `browser/harness.mjs`.
//
// Each component that spreads its rest onto an element gets a `data-probe`
// attribute and a `title`, and the ones that read `className`, `children` or
// a React element as a label get those too. The case hands back the flow's
// markup once it has settled.

const flow = (c) => {
  const { h, library } = c;
  const bold = (text) => h('b', { className: 'probe-label' }, text);

  function ToolbarNode({ data }) {
    return h(
      'div',
      null,
      h(library.NodeToolbar, { isVisible: true, 'data-probe': 'node-toolbar', title: 'node toolbar' }, 'tools'),
      h(library.Handle, { type: 'target', position: 'left', 'data-probe': 'handle', title: 'handle' }),
      data.label,
      h(library.Handle, { type: 'source', position: 'right' })
    );
  }

  function TextEdge({ id, sourceX, sourceY, targetX, targetY }) {
    return h(
      'g',
      null,
      h(library.BaseEdge, {
        id,
        path: `M${sourceX},${sourceY} L${targetX},${targetY}`,
        'data-probe': 'base-edge',
        title: 'base edge',
      }),
      h(
        library.EdgeText,
        {
          x: (sourceX + targetX) / 2,
          y: (sourceY + targetY) / 2,
          label: 'text label',
          className: 'probe-text',
          'data-probe': 'edge-text',
          title: 'edge text',
        },
        h('circle', { r: 3, className: 'probe-child' })
      ),
      h(
        library.EdgeText,
        { x: sourceX, y: sourceY, label: bold('element label') }
      ),
      h(library.EdgeToolbar, { edgeId: id, x: targetX, y: targetY, isVisible: true, 'data-probe': 'edge-toolbar', title: 'edge toolbar' }, 'edge tools')
    );
  }

  return {
    nodes: [
      { id: 'a', type: 'toolbar', data: { label: 'A' }, position: { x: 0, y: 0 } },
      { id: 'b', type: 'toolbar', data: { label: 'B' }, position: { x: 300, y: 160 } },
    ],
    edges: [
      { id: 'a-b', type: 'text', source: 'a', target: 'b' },
      { id: 'b-a', source: 'b', target: 'a', label: bold('edge element label') },
    ],
    nodeTypes: { toolbar: ToolbarNode },
    edgeTypes: { text: TextEdge },
  };
};

const cases = [
  {
    name: 'components hand on what upstream reads',
    props: (c) => flow(c),
    children: (c) => [
      c.h(
        c.library.Panel,
        { key: 'panel', position: 'top-left', id: 'probe-panel', 'data-probe': 'panel', title: 'panel' },
        'panel content'
      ),
      c.h(
        c.library.Controls,
        { key: 'controls', showZoom: false, showFitView: false, showInteractive: false },
        c.h(c.library.ControlButton, { 'data-probe': 'control-button', title: 'control button' }, 'x')
      ),
    ],
    drive: (c) => c.container.innerHTML,
    observe: (result) => result.driven,
  },
];

export default cases;
