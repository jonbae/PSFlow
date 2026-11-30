// The texts ps-flow reports and labels with, against upstream's own tables:
// `errorMessages`, which `onError`, the development warnings and the errors
// ps-flow throws carry, and `defaultAriaLabelConfig`, which labels the
// controls, the minimap, handles and the accessibility descriptions.
//
// ps-flow keeps both tables in `System.Constants`, where the compiler holds
// each message to its parameters. This test calls each entry with the same
// arguments on both sides, and reads upstream's from `@xyflow/system`, the
// published build. A hook used outside a flow throws upstream's `error001`,
// and that is compared whole too.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { errorMessages, defaultAriaLabelConfig } from '@xyflow/system';
import * as upstream from '@xyflow/react';
import * as psflow from '../../index.js';
import * as C from '../../output/System.Constants/index.js';
import { Just, Nothing } from '../../output/Data.Maybe/index.js';
import { Source, Target } from '../../output/System.Types.Handle/index.js';

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const maybe = (value) => (value === null || value === undefined ? Nothing.value : Just.create(value));
const edge = (id, sourceHandle, targetHandle) => ({ id, sourceHandle: maybe(sourceHandle), targetHandle: maybe(targetHandle) });

// Each code ps-flow raises, with the arguments its callers pass, beside
// upstream's call with the same arguments. Upstream's `EdgeWrapper` hands
// `error008` `edge.sourceHandle || null`, so an absent handle id is `null`.
const messages = [
  ['001', C.E001.value, () => errorMessages.error001()],
  ['002', C.E002.value, () => errorMessages.error002()],
  ['003', C.E003.create('custom'), () => errorMessages.error003('custom')],
  ['004', C.E004.value, () => errorMessages.error004()],
  ['005', C.E005.value, () => errorMessages.error005()],
  ['006', C.E006.value, () => errorMessages.error006()],
  ['007', C.E007.create('e1'), () => errorMessages.error007('e1')],
  ['008', C.E008.create(Source.value)(edge('e1', 'h1', null)), () => errorMessages.error008('source', { id: 'e1', sourceHandle: 'h1', targetHandle: null })],
  ['008', C.E008.create(Source.value)(edge('e1', null, 'h2')), () => errorMessages.error008('source', { id: 'e1', sourceHandle: null, targetHandle: 'h2' })],
  ['008', C.E008.create(Target.value)(edge('e1', 'h1', 'h2')), () => errorMessages.error008('target', { id: 'e1', sourceHandle: 'h1', targetHandle: 'h2' })],
  ['009', C.E009.create('star'), () => errorMessages.error009('star')],
  ['010', C.E010.value, () => errorMessages.error010()],
  ['011', C.E011.create('custom'), () => errorMessages.error011('custom')],
  ['012', C.E012.create('n1'), () => errorMessages.error012('n1')],
  ['013', C.E013.create('react'), () => errorMessages.error013()],
  ['014', C.E014.value, () => errorMessages.error014()],
  ['015', C.E015.value, () => errorMessages.error015()],
];

for (const [id, code, expected] of messages) {
  test(`error${id} reads as upstream's`, () => {
    assert.equal(C.errorId(code), id);
    assert.equal(C.errorMessage(code), expected());
  });
}

// Upstream defines `error016`, for an edge clicked after its removal, and
// nothing in `@xyflow/react` raises it, so ps-flow has no entry for it.
test('ps-flow has a message for every code upstream raises', () => {
  const raised = Object.keys(errorMessages).filter((key) => key !== 'error016');
  assert.deepEqual(new Set(messages.map(([id]) => `error${id}`)), new Set(raised));
});

test('a hook used outside a flow throws upstream error001, word for word', () => {
  const hooks = {
    useStore: (lib) => lib.useStore((s) => s.nodes),
    useStoreApi: (lib) => lib.useStoreApi(),
    useReactFlow: (lib) => lib.useReactFlow(),
    useNodes: (lib) => lib.useNodes(),
  };
  for (const [name, call] of Object.entries(hooks)) {
    const thrown = [upstream, psflow].map((lib) => {
      function Probe() {
        call(lib);
        return null;
      }
      try {
        renderToStaticMarkup(createElement(Probe));
        return null;
      } catch (error) {
        return error.message;
      }
    });
    assert.equal(thrown[0], errorMessages.error001(), name);
    assert.equal(thrown[1], thrown[0], name);
  }
});

// ps-flow spells each dotted key as one camel-case field.
const ariaFields = {
  'node.a11yDescription.default': 'nodeA11yDescriptionDefault',
  'node.a11yDescription.keyboardDisabled': 'nodeA11yDescriptionKeyboardDisabled',
  'node.a11yDescription.ariaLiveMessage': 'nodeA11yDescriptionAriaLiveMessage',
  'edge.a11yDescription.default': 'edgeA11yDescriptionDefault',
  'controls.ariaLabel': 'controlsAriaLabel',
  'controls.zoomIn.ariaLabel': 'controlsZoomInAriaLabel',
  'controls.zoomOut.ariaLabel': 'controlsZoomOutAriaLabel',
  'controls.fitView.ariaLabel': 'controlsFitViewAriaLabel',
  'controls.interactive.ariaLabel': 'controlsInteractiveAriaLabel',
  'minimap.ariaLabel': 'minimapAriaLabel',
  'handle.ariaLabel': 'handleAriaLabel',
};

test("the default aria labels read as upstream's", () => {
  assert.deepEqual(Object.keys(ariaFields).sort(), Object.keys(defaultAriaLabelConfig).sort());
  for (const [key, field] of Object.entries(ariaFields)) {
    const up = defaultAriaLabelConfig[key];
    const ps = C.defaultAriaLabelConfig[field];
    if (typeof up === 'function') {
      for (const at of [{ direction: 'up', x: 1, y: 2 }, { direction: 'left', x: -0.5, y: 1e21 }, { direction: 'down', x: 100.25, y: 0 }]) {
        assert.equal(ps(at), up(at), `${key} at ${JSON.stringify(at)}`);
      }
    } else {
      assert.equal(ps, up, key);
    }
  }
});
