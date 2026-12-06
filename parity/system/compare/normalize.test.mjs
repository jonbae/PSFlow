import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { readFileSync } from "node:fs";

import { readTrace } from "../trace-format.mjs";
import { diffValues } from "./diff.mjs";
import { formatPath } from "./paths.mjs";
import { assertNoCollapse, normalize, validateRules } from "./normalize.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readTrace(join(here, "fixtures", name));

// The committed ruleset, not a copy of it: the rules the net actually runs are
// what the "cannot collapse" criterion has to hold against.
const COMMITTED_RULES = JSON.parse(readFileSync(join(here, "../normalization.json"), "utf8")).rules;

// The sort rules the committed ruleset held until the net compared class token
// order and style declaration order. It holds none: React writes both in the
// order the code composes them, a consumer reads that order in `className` and
// in the `style` attribute, and the net compares it as it compares key and
// attribute order. The machinery stays, and these exercise it.
const SORTING_RULES = [
  { kind: "sort", at: "dom/**/attrs/class", as: "tokens", reason: "exercises token sorting" },
  { kind: "sort", at: "dom/**/attrs/style", as: "declarations", reason: "exercises declaration sorting" },
];

const sectionsOf = (trace) => trace.sections;

test("delete-by-name removes a field from a side regardless of its value", () => {
  const rules = [{ kind: "delete", at: "dom/**/attrs/data-testid", reason: "harness-injected" }];
  const { value, deleted } = normalize(sectionsOf(fixture("baseline.upstream.json")), rules);

  assert.equal("data-testid" in value.dom.root.attrs, false);
  assert.deepEqual(
    deleted.map((d) => formatPath(d.path)),
    ["dom/root/attrs/data-testid"]
  );
  assert.equal(deleted[0].rule.reason, "harness-injected");
});

test("a deleted field is recorded as unobserved rather than silently dropped", () => {
  const rules = [{ kind: "delete", at: "dom/**/attrs/style", reason: "not today" }];
  const { deleted } = normalize(sectionsOf(fixture("baseline.upstream.json")), rules);

  assert.equal(deleted.length, 3, "every occurrence is recorded, not just the first");
  assert.ok(deleted.every((d) => d.rule.reason === "not today"));
});

test("the committed ruleset sorts nothing, so class token order and declaration order are compared", () => {
  assert.equal(COMMITTED_RULES.some((rule) => rule.kind === "sort"), false);

  const upstream = normalize(sectionsOf(fixture("baseline.upstream.json")), COMMITTED_RULES).value;
  const psflow = normalize(sectionsOf(fixture("precise-coordinate.psflow.json")), COMMITTED_RULES).value;
  const paths = diffValues(upstream.dom, psflow.dom, ["dom"]).map((d) => formatPath(d.path));

  assert.deepEqual(paths, [
    "dom/root/children/div[0]/children/1/attrs/style",
    "dom/root/children/div[0]/children/2/attrs/class",
  ]);
  assert.equal(
    normalize(sectionsOf(fixture("precise-coordinate.psflow.json")), COMMITTED_RULES).value.dom.root.children[0].children[1].attrs.class,
    "react-flow__node-default react-flow__node",
    "the class reaches the comparison in the order it was written"
  );
});

test("sorting reorders class tokens and style declarations without touching anything else", () => {
  const { value } = normalize(sectionsOf(fixture("precise-coordinate.psflow.json")), [...COMMITTED_RULES, ...SORTING_RULES]);
  const nodes = value.dom.root.children[0].children;

  assert.equal(nodes[1].attrs.class, "react-flow__node react-flow__node-default");
  assert.match(nodes[0].attrs.style, /^pointer-events: all; transform:/);
  assert.deepEqual(value.callbacks, sectionsOf(fixture("baseline.upstream.json")).callbacks);
});

// The one field in the committed ruleset that is deleted rather than sorted. A
// DOM event's `timeStamp` is a clock reading, so it differs between a side's own
// two captures — and self-consistency is the one comparison no region and no
// weakening may claim, which leaves the noise policy's `delete` as the only
// mechanism that can reach it.
test("a callback argument's timeStamp is deleted from both sides, and recorded as unobserved", () => {
  const sections = {
    callbacks: [
      { name: "onNodeDrag", args: [{ type: "pointermove", timeStamp: 1102.3, clientX: 614 }, { id: "1" }] },
      { name: "onNodeDragStop", args: [{ type: "pointerup", timeStamp: 1187.9 }, { id: "1" }] },
    ],
  };
  const { value, deleted } = normalize(sections, COMMITTED_RULES);

  assert.deepEqual(value.callbacks[0].args[0], { type: "pointermove", clientX: 614 });
  assert.equal("timeStamp" in value.callbacks[1].args[0], false);
  assert.deepEqual(deleted.map((d) => formatPath(d.path)), [
    "callbacks/0/args/0/timeStamp",
    "callbacks/1/args/0/timeStamp",
  ]);
});

// Content-blindness cuts both ways, and this is the cost of it: the rule reads a
// field's name and its position, never the value, so a fixture that put a
// `timeStamp` in a node's own data would have it deleted too. That is the rule
// applied honestly rather than a gap — and the alternative, a rule that looked
// at the value to decide whether it was a clock, is exactly the tolerance rule
// the closed kind set exists to make unwritable.
test("the rule reaches only the callbacks section, since that is where it is aimed", () => {
  const sections = {
    callbacks: [{ name: "onMove", args: [{ timeStamp: 1 }] }],
    dom: { page: {}, root: { tag: "div", attrs: { timeStamp: "1" }, children: [] } },
  };
  const { value } = normalize(sections, COMMITTED_RULES);

  assert.equal(value.dom.root.attrs.timeStamp, "1");
  assert.equal("timeStamp" in value.callbacks[0].args[0], false);
});

test("normalization cannot collapse two distinct values into one", () => {
  const rules = [...COMMITTED_RULES, ...SORTING_RULES];
  const upstream = normalize(sectionsOf(fixture("baseline.upstream.json")), rules).value;
  const psflow = normalize(sectionsOf(fixture("precise-coordinate.psflow.json")), rules).value;

  const differences = diffValues(upstream.dom, psflow.dom, ["dom"]);

  // The class-token and declaration orders are sorted away; the layout number
  // the two implementations genuinely disagree about is still here.
  assert.equal(differences.length, 1);
  assert.equal(formatPath(differences[0].path), "dom/root/children/div[0]/children/1/attrs/style");
  assert.match(differences[0].right, /75\.00017302302994px/);
});

test("a duplicated token is not deduplicated away by sorting", () => {
  const rules = [{ kind: "sort", at: "props/**/class", as: "tokens", reason: "test" }];
  const left = normalize({ props: { p: { class: "a a b" } } }, rules).value;
  const right = normalize({ props: { p: { class: "a b" } } }, rules).value;

  assert.notEqual(left.props.p.class, right.props.p.class);
});

test("declarations are left unsorted when a property repeats, because order decides there", () => {
  const rules = [{ kind: "sort", at: "props/**/style", as: "declarations", reason: "test" }];
  const { value } = normalize({ props: { p: { style: "color: red; color: blue;" } } }, rules);

  assert.equal(value.props.p.style, "color: red; color: blue;");
});

test("a rule kind outside delete and sort is a hard error", () => {
  assert.throws(
    () => validateRules([{ kind: "round", at: "dom/**/attrs/style", digits: 3, reason: "float noise" }]),
    /round/
  );
  assert.throws(() => validateRules([{ kind: "sort", at: "dom/**", as: "numerically", reason: "x" }]), /numerically/);
});

test("a rule without a written reason is a hard error", () => {
  assert.throws(() => validateRules([{ kind: "delete", at: "dom/**/attrs/style" }]), /reason/);
});

test("the collapse guard rejects a normalizer that made two distinct values agree", () => {
  const before = { left: { api: { queries: { zoom: 1.03145 } } }, right: { api: { queries: { zoom: 1.05466 } } } };
  const after = { left: { api: { queries: { zoom: 1.03 } } }, right: { api: { queries: { zoom: 1.03 } } } };

  assert.throws(() => assertNoCollapse(before, after, COMMITTED_RULES), /api\/queries\/zoom/);
});

test("the collapse guard accepts a reorder, which is what makes it a permutation and not a collapse", () => {
  const rules = [{ kind: "sort", at: "props/**/class", as: "tokens", reason: "test" }];
  const before = { left: { props: { p: { class: "a b" } } }, right: { props: { p: { class: "b a" } } } };
  const after = { left: { props: { p: { class: "a b" } } }, right: { props: { p: { class: "a b" } } } };

  assert.doesNotThrow(() => assertNoCollapse(before, after, rules));
});

test("the collapse guard is not fooled by two values that are merely anagrams", () => {
  const rules = [{ kind: "sort", at: "props/**/style", as: "declarations", reason: "test" }];
  const before = {
    left: { props: { p: { style: "transform: translate(75px, 25px);" } } },
    right: { props: { p: { style: "transform: translate(25px, 75px);" } } },
  };
  const after = {
    left: { props: { p: { style: "transform: translate(0px, 0px);" } } },
    right: { props: { p: { style: "transform: translate(0px, 0px);" } } },
  };

  assert.throws(() => assertNoCollapse(before, after, rules), /props\/p\/style/);
});

test("a value no rule touched cannot legally agree after normalization", () => {
  const before = { left: { api: { queries: { zoom: 1.03145 } } }, right: { api: { queries: { zoom: 1.05466 } } } };
  const after = { left: { api: { queries: { zoom: 1.03145 } } }, right: { api: { queries: { zoom: 1.03145 } } } };

  assert.throws(() => assertNoCollapse(before, after, []), /collapsed/);
});
