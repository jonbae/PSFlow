// How often a consumer's components render, against upstream.
//
// A custom node or edge, and a component that reads the store through a
// hook, is the consumer's own code, and each render of it runs that code.
// Both sides run the same React, so for the same steps the counts, and the
// order in which the components first render, are the library's doing.
// Upstream hands its `memo` boundaries and its context providers values that
// compare equal from one render to the next, so a re-render of the
// consumer's component that changes nothing the flow is given renders none
// of the flow's nodes and edges.
//
// The cases run through `browser/harness.mjs` with `render-counts.cases.mjs`.
// A case that counts more of the consumer's components, such as the nodes
// a minimap draws with the consumer's component, names them in `alsoCounted`.
// Each case reads the counts after every step, as `[step, counts]` pairs,
// and an object's key order is the order the components first rendered in,
// so the comparison goes through `inOrder`.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { open } from './browser/harness.mjs';
import cases from './render-counts.cases.mjs';

const inOrder = (value) =>
  Array.isArray(value)
    ? value.map(inOrder)
    : value !== null && typeof value === 'object'
      ? { entries: Object.keys(value).map((key) => [key, inOrder(value[key])]) }
      : value;

let harness;

before(async () => {
  harness = await open(fileURLToPath(new URL('./render-counts.cases.mjs', import.meta.url)));
});
after(() => harness?.close());

for (const { name, alsoCounted = [] } of cases) {
  test(`after mount: ${name} renders the consumer's components as upstream does`, async () => {
    const { upstream: up, psflow: ps } = await harness.run(name);
    // Every component rendered at mount, and the steps were driven.
    assert.ok(Array.isArray(up) && up.length > 1, `the case read back ${JSON.stringify(up)}`);
    assert.deepEqual(Object.keys(up[0][1]).sort(), [
      'edge a-b',
      'edge b-c',
      'node a',
      'node b',
      'node c',
      'useNodes',
      'useStore node count',
      'useViewport',
      ...alsoCounted,
    ].sort());
    assert.deepEqual(inOrder(ps), inOrder(up));
  });
}
