// Handles, internal nodes and connections after mount: the cases
// `handle-keys.test.mjs` runs on both sides through `browser/harness.mjs`.
// A measurement writes each node's handles from the DOM, and a connection
// hands them on through its callbacks and the store's `connection`.
import { serializeValue } from '../system/harness/serialize.mjs';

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

const recording = (c) => ({
  onConnectStart: (_event, params) => c.record('onConnectStart')(params),
  onConnect: c.record('onConnect'),
  onConnectEnd: (_event, state) => c.record('onConnectEnd')(state),
  isValidConnection: (connection) => {
    c.record('isValidConnection')(connection);
    return true;
  },
});

// What the case hands back: the calls, and what `drive` returned.
const observed = (result) => ({ calls: result.calls, driven: result.driven });

const cases = [
  {
    name: 'a mount measures each node and its handles',
    props: (c) => recording(c),
    drive: (c) => ['a', 'b', 'c'].map((id) => c.seen.instance.getInternalNode(id)),
    observe: observed,
  },
  {
    // The store's `connection` is read with the pointer still down over the
    // target handle, then the pointer is released there.
    name: 'a connection from a source handle to a target handle',
    props: (c) => recording(c),
    drive: async (c) => {
      const source = element(c, '.react-flow__node[data-id="a"] .react-flow__handle.source');
      const target = element(c, '.react-flow__node[data-id="b"] .react-flow__handle.target');
      const from = center(source);
      const to = center(target);
      mouse(source, 'mousedown', from);
      await c.frame();
      for (let i = 1; i <= 4; i++) {
        mouse(document, 'mousemove', { x: from.x + ((to.x - from.x) * i) / 4, y: from.y + ((to.y - from.y) * i) / 4 });
        await c.frame();
      }
      // Serialized now, before the release replaces the connection.
      const during = serializeValue(c.seen.api.getState().connection, { maxDepth: 24 });
      mouse(document, 'mouseup', to);
      await c.frame();
      return during;
    },
    observe: observed,
  },
];

export default cases;
