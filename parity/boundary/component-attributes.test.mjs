// What upstream's components read beyond the props ps-flow's records name,
// against upstream: the rest each one spreads onto its element, and the
// `className`, `children` and element labels `<EdgeText />` and an edge's
// `label` take.
//
// The case renders a flow whose components carry a `data-probe` attribute
// and a `title` each, through `browser/harness.mjs` with
// `component-attributes.cases.mjs`, and compares the flow's markup on both
// sides. Markup lists attributes in each element's order, so the comparison
// covers what is there and where.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { open } from './browser/harness.mjs';
import cases from './component-attributes.cases.mjs';

let harness;

before(async () => {
  harness = await open(fileURLToPath(new URL('./component-attributes.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

// What upstream's markup must contain, so the case can't pass by both sides
// dropping the same thing.
const upstreamWrites = [
  'data-probe="panel"',
  'id="probe-panel"',
  'data-probe="control-button"',
  'data-probe="node-toolbar"',
  'data-probe="handle"',
  'data-probe="base-edge"',
  'data-probe="edge-text"',
  'react-flow__edge-textwrapper probe-text',
  'class="probe-child"',
  '<b class="probe-label">element label</b>',
  '<b class="probe-label">edge element label</b>',
];

test("after mount: components hand on what upstream reads", async () => {
  const { upstream: up, psflow: ps } = await harness.run(cases[0].name);
  for (const fragment of upstreamWrites) assert.ok(up.includes(fragment), `upstream's markup has no ${fragment}`);
  const missing = upstreamWrites.filter((fragment) => !ps.includes(fragment));
  assert.deepEqual(missing, [], `ps-flow's markup lacks ${missing.join(', ')}`);
  assert.equal(ps, up);
});
