import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { readTrace } from "../trace-format.mjs";
import { diffValues } from "./diff.mjs";
import { formatPath } from "./paths.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readTrace(join(here, "fixtures", name));

const upstream = () => fixture("baseline.upstream.json");
const reordered = () => fixture("reordered.psflow.json");

const domOf = (trace) => trace.sections.dom;

test("two identical traces produce no differences", () => {
  assert.deepEqual(diffValues(domOf(upstream()), domOf(fixture("baseline.psflow.json")), ["dom"]), []);
});

test("reordering nodes yields one keyed order difference, not a positional shift", () => {
  const differences = diffValues(domOf(upstream()), domOf(reordered()), ["dom"]);

  assert.equal(differences.length, 1, `expected one difference, got ${differences.length}`);
  const [only] = differences;
  assert.equal(only.kind, "order");
  assert.deepEqual(only.left, ["1", "2"]);
  assert.deepEqual(only.right, ["2", "1"]);
  assert.equal(formatPath(only.path), "dom/root/children/div[0]/children");
});

test("positional comparison of the same pair shifts — the reason keying exists", () => {
  const positional = diffValues(domOf(upstream()), domOf(reordered()), ["dom"], { keyed: false });
  assert.ok(positional.length >= 6, `expected a positional shift, got ${positional.length} differences`);
});

test("a real change under a reorder still goes red", () => {
  const perturbed = reordered();
  perturbed.sections.dom.root.children[0].children[0].attrs.style =
    "z-index: 0; transform: translate(100px, 126px); pointer-events: all; visibility: visible;";

  const differences = diffValues(domOf(upstream()), domOf(perturbed), ["dom"]);
  const changed = differences.filter((d) => d.kind === "changed");

  assert.equal(differences.length, 2);
  assert.equal(changed.length, 1);
  assert.equal(formatPath(changed[0].path), "dom/root/children/div[0]/children/2/attrs/style");
});

test("an element present on one side only is reported as one difference, keyed", () => {
  const extra = reordered();
  extra.sections.dom.root.children[0].children.push({
    tag: "div",
    attrs: { class: "react-flow__node", "data-id": "3" },
    children: [],
  });

  const differences = diffValues(domOf(upstream()), domOf(extra), ["dom"]);
  const rightOnly = differences.filter((d) => d.kind === "right-only");

  assert.equal(rightOnly.length, 1);
  assert.equal(formatPath(rightOnly[0].path), "dom/root/children/div[0]/children/3");
});

test("keying is for DOM children alone; every other list is positional", () => {
  const swapped = fixture("baseline.psflow.json");
  swapped.sections.callbacks.reverse();

  const differences = diffValues(upstream().sections.callbacks, swapped.sections.callbacks, ["callbacks"]);

  // A reordered list must not compare equal, and outside `dom` this module has
  // no identity to pair by, so it says so positionally rather than as `order`.
  // The `callbacks` section is compared by `callbacks.mjs`, which pairs calls by
  // name and occurrence and then asserts the sequence itself; what it uses this
  // module for is the arguments of a pair, where position is the identity.
  assert.ok(differences.length > 0, "a reordered callback log must not compare equal");
  assert.ok(differences.every((d) => d.kind !== "order"));
});

test("a missing object member and an extra one are distinct kinds", () => {
  const left = { a: 1, b: 2 };
  const right = { a: 1, c: 3 };
  const differences = diffValues(left, right, ["props"]);

  assert.deepEqual(
    differences.map((d) => [formatPath(d.path), d.kind]),
    [
      ["props/b", "left-only"],
      ["props/c", "right-only"],
    ]
  );
});

test("path segments carrying a slash survive rendering", () => {
  const differences = diffValues({ "a/b": 1 }, { "a/b": 2 }, ["api", "queries"]);
  assert.equal(formatPath(differences[0].path), "api/queries/a~1b");
});

test("an object whose keys come in another order is one order difference at the object", () => {
  const left = { id: "a", type: "select", selected: true };
  const right = { type: "select", id: "a", selected: true };
  const differences = diffValues({ args: [left] }, { args: [right] }, ["callbacks", 0]);

  assert.deepEqual(
    differences.map((d) => [formatPath(d.path), d.kind, d.left, d.right]),
    [["callbacks/0/args/0", "order", ["id", "type", "selected"], ["type", "id", "selected"]]]
  );
});

test("key order is judged over the keys both sides have", () => {
  const differences = diffValues({ a: 1, b: 2, c: 3 }, { a: 1, c: 3 }, ["api"]);
  assert.deepEqual(
    differences.map((d) => [formatPath(d.path), d.kind]),
    [["api/b", "left-only"]]
  );
});

test("an element's attributes in another order are one order difference at its attrs", () => {
  const left = { tag: "div", attrs: { "data-id": "1", class: "a" }, children: [] };
  const right = { tag: "div", attrs: { class: "a", "data-id": "1" }, children: [] };
  assert.deepEqual(
    diffValues(left, right, ["dom", "root"]).map((d) => [formatPath(d.path), d.kind, d.left, d.right]),
    [["dom/root/attrs", "order", ["data-id", "class"], ["class", "data-id"]]]
  );
});
