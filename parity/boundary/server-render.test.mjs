// The HTML a flow renders on a server, against upstream's.
//
// Upstream renders on a server: given the flow's `width` and `height`, and
// nodes that give their dimensions and handles, `renderToString` draws the
// nodes, the edges, and the chrome, with no DOM. Each case renders the same
// element with both libraries and compares the HTML string, so an attribute's
// position, a class's position, and a style declaration's position all count,
// as do React's text markers.
//
// No global is stubbed here: a server has no `ResizeObserver`, which upstream
// checks for before it makes one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, Fragment } from 'react';
import { renderToString } from 'react-dom/server';
import * as upstream from '@xyflow/react';
import * as psflow from '../../index.js';

const handles = [
  { type: 'target', position: 'left', x: 0, y: 20, width: 6, height: 6 },
  { type: 'source', position: 'right', x: 144, y: 17, width: 6, height: 6 },
];

const node = (id, x, y, extra = {}) => ({
  id,
  position: { x, y },
  data: { label: id.toUpperCase() },
  width: 150,
  height: 40,
  handles,
  ...extra,
});

const base = {
  nodes: [node('a', 0, 0), node('b', 250, 100)],
  edges: [{ id: 'a-b', source: 'a', target: 'b' }],
  width: 800,
  height: 600,
};

// Each case makes, from a library, the element to render.
const cases = {
  'a flow fit to its nodes, with a background, controls, and a minimap': (L) =>
    h(L.ReactFlow, { ...base, fitView: true }, h(L.Background), h(L.Controls), h(L.MiniMap)),
  'a default viewport': (L) => h(L.ReactFlow, { ...base, defaultViewport: { x: 10, y: 20, zoom: 1.5 } }),
  // Without handles, upstream draws no edge on a server.
  'nodes without handles': (L) =>
    h(L.ReactFlow, { ...base, nodes: base.nodes.map(({ handles: _, ...rest }) => rest) }),
  // Without dimensions, upstream draws the nodes hidden.
  'nodes without dimensions': (L) =>
    h(L.ReactFlow, {
      ...base,
      nodes: base.nodes.map(({ width: _w, height: _h, handles: _hs, ...rest }) => rest),
    }),
  'built-in node types, a selected node, a child node, and a hidden node': (L) =>
    h(L.ReactFlow, {
      ...base,
      nodes: [
        node('a', 0, 0, { type: 'input' }),
        node('b', 250, 100, { type: 'output', selected: true }),
        node('c', 0, 200, { type: 'group', style: { background: 'red' } }),
        node('d', 10, 10, { parentId: 'c', className: 'kid' }),
        node('e', 500, 0, { hidden: true }),
      ],
    }),
  'built-in edge types, labels, markers, and edge classes': (L) =>
    h(L.ReactFlow, {
      ...base,
      nodes: [node('a', 0, 0), node('b', 250, 100), node('c', 0, 250)],
      edges: [
        { id: 'e1', source: 'a', target: 'b', type: 'smoothstep', label: 'smooth', animated: true, markerEnd: { type: 'arrowclosed' } },
        { id: 'e2', source: 'a', target: 'c', type: 'step', markerStart: { type: 'arrow', color: 'red' }, selected: true, style: { stroke: 'blue' } },
        { id: 'e3', source: 'b', target: 'c', type: 'straight', label: 'str', labelStyle: { fill: 'red' }, labelShowBg: true, labelBgPadding: [4, 2] },
        { id: 'e4', source: 'c', target: 'b', type: 'simplebezier', zIndex: 3, className: 'x' },
      ],
    }),
  'three background variants': (L) =>
    h(
      L.ReactFlow,
      base,
      h(L.Background, { key: 1, id: 'one', variant: 'lines', gap: 20, color: 'red' }),
      h(L.Background, { key: 2, id: 'two', variant: 'cross', size: 4, offset: 3, bgColor: '#eee' }),
      h(L.Background, { key: 3, id: 'three', gap: [10, 30], style: { opacity: 0.5 }, className: 'bg' })
    ),
  'controls with a button of the consumer, and a panel': (L) =>
    h(
      L.ReactFlow,
      base,
      h(L.Controls, { key: 1, orientation: 'horizontal', showInteractive: false, position: 'top-left' }, h(L.ControlButton, { onClick() {} }, 'x')),
      h(L.Panel, { key: 2, position: 'bottom-center', style: { color: 'red' } }, 'panel')
    ),
  'a minimap with its own props': (L) =>
    h(
      L.ReactFlow,
      { ...base, fitView: true },
      h(L.MiniMap, {
        nodeColor: 'red',
        nodeStrokeWidth: 3,
        maskColor: 'rgba(0,0,0,0.2)',
        pannable: true,
        zoomable: true,
        ariaLabel: 'map',
        position: 'top-right',
        style: { width: 100 },
      })
    ),
  "the flow's own attributes and options": (L) =>
    h(L.ReactFlow, {
      ...base,
      colorMode: 'dark',
      className: 'mine',
      style: { background: 'white' },
      id: 'flow1',
      nodeOrigin: [0.5, 0.5],
      connectionMode: 'loose',
      nodesDraggable: false,
      elementsSelectable: false,
      zoomOnScroll: false,
      panOnDrag: false,
      proOptions: { hideAttribution: true },
    }),
  // On a server, `system` resolves to light, as upstream has no media query
  // to read.
  'the system colour mode': (L) => h(L.ReactFlow, { ...base, colorMode: 'system' }),
  // A toolbar and an edge label render through portals into the flow's DOM,
  // which a server doesn't have.
  'custom node and edge types with a toolbar, a label portal, and a viewport portal': (L) => {
    const CustomNode = (props) =>
      h(
        'div',
        { className: 'custom' },
        props.data.label,
        h(L.Handle, { type: 'source', position: 'bottom', id: 'out' }),
        h(L.NodeToolbar, { isVisible: true }, 'tools')
      );
    const CustomEdge = (props) =>
      h(
        Fragment,
        null,
        h(L.BaseEdge, { id: props.id, path: `M${props.sourceX},${props.sourceY}L${props.targetX},${props.targetY}`, label: 'base', interactionWidth: 10 }),
        h(L.EdgeLabelRenderer, null, h('div', null, 'portal label'))
      );
    return h(
      L.ReactFlow,
      {
        ...base,
        nodes: base.nodes.map((n) => ({ ...n, type: 'custom' })),
        edges: [{ ...base.edges[0], type: 'custom' }],
        nodeTypes: { custom: CustomNode },
        edgeTypes: { custom: CustomEdge },
      },
      h(L.ViewportPortal, null, h('div', null, 'in the viewport'))
    );
  },
  'a provider that holds the nodes and edges': (L) =>
    h(
      L.ReactFlowProvider,
      { initialNodes: base.nodes, initialEdges: base.edges, initialWidth: 800, initialHeight: 600, fitView: true },
      h(L.ReactFlow, { nodes: base.nodes, edges: base.edges })
    ),
};

for (const [name, make] of Object.entries(cases)) {
  test(`on a server: ${name} renders upstream's HTML`, () => {
    const expected = renderToString(make(upstream));
    assert.match(expected, /class="react-flow__node /, 'upstream drew the nodes');
    assert.equal(renderToString(make(psflow)), expected);
  });
}
