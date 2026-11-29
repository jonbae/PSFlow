// The order a mounted flow's elements hold their attributes in, against
// upstream.
//
// React writes an element's attributes in the order its props object lists
// them, except `style`, which it writes after the others. So an element lists
// its attributes in the order the component wrote its props and spreads, and
// `outerHTML` and `getAttributeNames()` show that order. Upstream writes, for example, a handle's `data-*` attributes before
// its `className`, `<BaseEdge />`'s rest before `d`, `fill` and `className`,
// and a label background's `width` before `x`.
//
// The case reads every element's attribute names, in order, through
// `browser/harness.mjs` with `attribute-order.cases.mjs`, and an array
// compares its order, so the two sides compare directly.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { open } from './browser/harness.mjs';
import cases from './attribute-order.cases.mjs';

let harness;

before(async () => {
  harness = await open(fileURLToPath(new URL('./attribute-order.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

// Upstream's lists for the elements ps-flow wrote in another order, so a case
// that stopped rendering one of them fails rather than passing on the rest.
const has = (elements, tag, names) =>
  assert.ok(
    elements.some(([t, n]) => t === tag && JSON.stringify(n) === JSON.stringify(names)),
    `upstream has no <${tag}> with ${names.join(', ')}`
  );

test("after mount: every element holds its attributes in upstream's order", async () => {
  const { upstream: up, psflow: ps } = await harness.run(cases[0].name);
  has(up, 'div', ['class', 'data-testid', 'aria-label']);
  has(up, 'div', ['data-nodeid', 'data-handlepos', 'data-id', 'class']);
  has(up, 'div', ['data-handleid', 'data-nodeid', 'data-handlepos', 'data-id', 'class']);
  has(up, 'div', ['data-nodeid', 'data-handlepos', 'data-id', 'class', 'data-probe', 'style']);
  has(up, 'path', ['marker-end', 'marker-start', 'd', 'fill', 'class']);
  has(up, 'path', ['id', 'stroke-dasharray', 'data-probe', 'marker-end', 'aria-label', 'd', 'fill', 'class', 'style']);
  has(up, 'rect', ['width', 'x', 'y', 'height', 'class', 'rx', 'ry']);
  assert.equal(ps.length, up.length, 'the two sides render a different number of elements');
  assert.deepEqual(ps, up);
});
