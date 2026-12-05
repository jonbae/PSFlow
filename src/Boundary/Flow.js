import { useEffect, useRef } from "react";

// Upstream's `<StoreUpdater />` writes each prop it tracks into the store
// with `setState({ [field]: value })` when the value changed and is defined.
// `defaultNodes` and `defaultEdges` are two of them, and neither is a member
// of `ReactFlowState`, so they arrive as keys outside the declared state.
// ps-flow's own store has no slot for either; this writes them through the
// store's JavaScript view, which keeps a key that is not a state member as
// zustand's state does.
export function storeDefaultsWriter({ view, defaultNodes, defaultEdges }) {
  const previous = useRef({});
  useEffect(() => {
    for (const [key, value] of [
      ["defaultNodes", defaultNodes],
      ["defaultEdges", defaultEdges],
    ]) {
      if (value === previous.current[key]) continue;
      if (typeof value === "undefined") continue;
      view.setState({ [key]: value });
    }
    previous.current = { defaultNodes, defaultEdges };
  }, [defaultNodes, defaultEdges]);
  return null;
}

// `convertProps` runs on every render of `<ReactFlow />`, and each optional
// prop it converts comes back wrapped in a `Just` made on that render, even
// when the value inside is the one the consumer passed last time. A `memo`
// boundary below compares its props with `Object.is`, so the new `Just` reads
// as a changed prop, where upstream's `!==` sees the consumer's unchanged
// value. This keeps, for each prop, the `Just` made for a value, and hands it
// back while the prop holds that value: by reference for an object or a
// function, and for a primitive while it is the prop's last value. A `Just`
// holding the same value is interchangeable with it, so only identity changes.
const keptJusts = new Map();

const keptJust = (key, just) => {
  let kept = keptJusts.get(key);
  if (kept === undefined) {
    kept = { byReference: new WeakMap(), last: null };
    keptJusts.set(key, kept);
  }
  const value = just.value0;
  if ((typeof value === "object" && value !== null) || typeof value === "function") {
    const earlier = kept.byReference.get(value);
    if (earlier !== undefined) return earlier;
    kept.byReference.set(value, just);
    return just;
  }
  if (kept.last !== null && Object.is(kept.last.value0, value)) return kept.last;
  kept.last = just;
  return just;
};

export const keepJustsImpl = (sample, record) => {
  const Just = sample.constructor;
  const kept = {};
  for (const key of Object.keys(record)) {
    const value = record[key];
    kept[key] = value instanceof Just ? keptJust(key, value) : value;
  }
  return kept;
};
