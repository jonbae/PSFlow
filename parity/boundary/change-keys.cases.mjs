// The change objects a mounted flow hands its change callbacks: the cases
// `change-keys.test.mjs` runs on both sides through `browser/harness.mjs`.
// Each case drives one of upstream's change producers and reads back only the
// calls. The recorder serializes each argument as it was built, keys in the
// order its producer wrote them.

const recording = (c) => ({ onNodesChange: c.record('onNodesChange'), onEdgesChange: c.record('onEdgesChange') });

// An uncontrolled flow applies its own changes, so a drag or a resize goes on
// moving the node it started on.
const uncontrolled = (c, { nodes, edges = [], ...props }) => ({
  nodes: undefined,
  edges: undefined,
  defaultNodes: nodes,
  defaultEdges: edges,
  ...recording(c),
  ...props,
});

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

// A press, four moves and a release, with a frame between steps so d3 and
// the drag handlers see each one.
async function drag(c, target, { dx, dy, steps = 4 }) {
  const start = center(target);
  mouse(target, 'mousedown', start);
  await c.frame();
  for (let i = 1; i <= steps; i++) {
    mouse(window, 'mousemove', { x: start.x + (dx * i) / steps, y: start.y + (dy * i) / steps });
    await c.frame();
  }
  mouse(window, 'mouseup', { x: start.x + dx, y: start.y + dy });
  await c.frame();
}

const calls = (result) => result.calls;

// A parent with two children. Each child sets `expandParent`, and the second
// one also sets `extent`, so a resizer's child changes carry the key both
// with a value and without one.
const family = ({ type } = {}) => [
  { id: 'p', ...(type ? { type } : {}), position: { x: 100, y: 100 }, style: { width: 200, height: 150 }, data: { label: 'p' } },
  { id: 'c1', parentId: 'p', expandParent: true, position: { x: 20, y: 20 }, data: { label: 'c1' } },
  {
    id: 'c2',
    parentId: 'p',
    expandParent: true,
    extent: [[0, 0], [400, 400]],
    position: { x: 100, y: 80 },
    data: { label: 'c2' },
  },
];

const resizable = (c) => ({
  resizable: ({ data }) => c.h('div', null, c.h(c.library.NodeResizer, { isVisible: true }), data.label),
});

const cases = [
  {
    name: 'a mount measures its nodes',
    props: (c) => recording(c),
    observe: calls,
  },
  {
    name: 'a node drag moves the node',
    props: (c) => uncontrolled(c, c.graph()),
    drive: (c) => drag(c, element(c, '.react-flow__node[data-id="b"]'), { dx: 40, dy: 30 }),
    observe: calls,
  },
  {
    name: 'an arrow key moves the selected node',
    props: (c) => {
      const { nodes, edges } = c.graph();
      return uncontrolled(c, { nodes: nodes.map((n) => (n.id === 'b' ? { ...n, selected: true } : n)), edges });
    },
    drive: async (c) => {
      const target = element(c, '.react-flow__node[data-id="b"]');
      target.focus();
      await c.frame();
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
      await c.frame();
    },
    observe: calls,
  },
  {
    name: 'a child dragged past its parent expands it to the bottom right',
    props: (c) => uncontrolled(c, { nodes: family() }),
    drive: (c) => drag(c, element(c, '.react-flow__node[data-id="c1"]'), { dx: 260, dy: 200 }),
    observe: calls,
  },
  {
    name: 'a child dragged past its parent expands it to the top left',
    props: (c) => uncontrolled(c, { nodes: family() }),
    drive: (c) => drag(c, element(c, '.react-flow__node[data-id="c1"]'), { dx: -80, dy: -70 }),
    observe: calls,
  },
  {
    name: 'a resize from the top left moves the node and its children',
    props: (c) => uncontrolled(c, { nodes: family({ type: 'resizable' }), nodeTypes: resizable(c) }),
    drive: (c) => drag(c, element(c, '.react-flow__node[data-id="p"] .react-flow__resize-control.handle.top.left'), { dx: -30, dy: -20 }),
    observe: calls,
  },
  {
    name: 'a resize from the bottom right changes only the dimensions',
    props: (c) => uncontrolled(c, { nodes: family({ type: 'resizable' }), nodeTypes: resizable(c) }),
    drive: (c) => drag(c, element(c, '.react-flow__node[data-id="p"] .react-flow__resize-control.handle.bottom.right'), { dx: 30, dy: 20 }),
    observe: calls,
  },
  {
    // Beside each change list, whether each change's `item` is one of the
    // objects handed to `setNodes` and `setEdges`.
    name: "the instance's setNodes and setEdges add, replace and remove",
    props: (c) => {
      const consumerItems = (changes) => changes.map((change) => ('item' in change ? c.items.includes(change.item) : null));
      return {
        onNodesChange: (changes) => {
          c.record('onNodesChange')(changes);
          c.record('consumer items')(consumerItems(changes));
        },
        onEdgesChange: (changes) => {
          c.record('onEdgesChange')(changes);
          c.record('consumer items')(consumerItems(changes));
        },
      };
    },
    drive: async (c) => {
      const { instance } = c.seen;
      c.items = [];
      const made = (item) => {
        c.items.push(item);
        return item;
      };
      instance.setNodes((nodes) => [
        ...nodes.filter((n) => n.id !== 'c').map((n) => (n.id === 'a' ? made({ ...n, data: { label: 'A2' } }) : n)),
        made({ id: 'd', position: { x: 300, y: 300 }, data: { label: 'D' } }),
      ]);
      instance.setEdges((edges) => [
        ...edges.filter((e) => e.id !== 'b-c').map((e) => (e.id === 'a-b' ? made({ ...e, label: 'ab' }) : e)),
        made({ id: 'a-d', source: 'a', target: 'd' }),
      ]);
      await c.frame();
      await c.frame();
    },
    observe: calls,
  },
  {
    name: 'a node click selects it',
    props: (c) => uncontrolled(c, c.graph()),
    drive: async (c) => {
      const target = element(c, '.react-flow__node[data-id="b"]');
      const at = center(target);
      mouse(target, 'mousedown', at);
      mouse(target, 'mouseup', at);
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
      await c.frame();
    },
    observe: calls,
  },
];

export default cases;
