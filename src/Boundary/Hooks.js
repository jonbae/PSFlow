// FFI for `Boundary.Hooks`: native tuples and callback identity association.
//
// `useNodesState` returns `[nodes, setNodes, onNodesChange]` — an array whose
// three slots have three different types, which PureScript's `Array` cannot
// say and its `Tuple` does not compile to. So the constructor is one line of
// JavaScript, and `JsTriple` is opaque on the PureScript side because the only
// thing ps-flow ever does with one is hand it to a consumer who destructures
// it.

export const mkTriple = (first, second, third) => [first, second, third];

// Generic representation interop. PureScript still owns the conversion;
// native weak keys keep a consumer callback's adapter reference stable.
export const cacheCallback = convert => {
  const callbacks = new WeakMap();
  return callback => {
    if (!callbacks.has(callback)) callbacks.set(callback, convert(callback));
    return callbacks.get(callback);
  };
};

// Upstream gives these three hooks' parameters JavaScript defaults, so a
// caller may omit them and `Function.length` reports 0. Each wrapper gives
// its parameters upstream's defaults, written as upstream writes them, and
// hands them to the crossed hook, which reads each as it reads an omitted
// argument.
const defaultDoc = typeof document !== "undefined" ? document : null;

export const withKeyPressDefaults = (hook) =>
  function useKeyPress(keyCode = null, options = { target: defaultDoc, actInsideInputWithModifier: true }) {
    return hook(keyCode, options);
  };

export const withNodeConnectionsDefaults = (hook) =>
  function useNodeConnections(params = {}) {
    return hook(params);
  };

export const withNodesInitializedDefaults = (hook) =>
  function useNodesInitialized(options = { includeHiddenNodes: false }) {
    return hook(options);
  };
