// Representation interop: a converted PureScript value keeps a link to the
// consumer's own JavaScript value it was converted from, without adding a
// visible field to either. The conversions stay in PureScript.
const originals = new WeakMap();

export const rememberOriginal = (original, converted) => {
  if ((typeof converted === "object" && converted !== null) || typeof converted === "function") {
    originals.set(converted, original);
  }
  return converted;
};

export const originalOf_ = (converted) =>
  (typeof converted === "object" && converted !== null) || typeof converted === "function"
    ? originals.get(converted)
    : undefined;

// One conversion per consumer value and prop. Upstream's `<StoreUpdater />`
// and `memo` boundaries compare a prop with `!==`, so a consumer who passes
// the same callback, array or object again changes nothing. A conversion made
// afresh on each render is a new value every time; this hands back the one
// made the first time. Primitives are converted every time, as they compare
// by value anyway.
const stableCaches = new Map();

export const stablyImpl = (key, convert, value) => {
  if (!((typeof value === "object" && value !== null) || typeof value === "function")) {
    return convert(value);
  }
  let cache = stableCaches.get(key);
  if (cache === undefined) {
    cache = new WeakMap();
    stableCaches.set(key, cache);
  }
  if (!cache.has(value)) cache.set(value, convert(value));
  return cache.get(value);
};

// `stablyImpl`, and for a primitive the conversion made the last time this
// prop held the same value. A key code is a string upstream, which compares
// equal on each render; its conversion is an object, which would not.
const lastPrimitives = new Map();

export const stablyValueImpl = (key, convert, value) => {
  if ((typeof value === "object" && value !== null) || typeof value === "function") {
    return stablyImpl(key, convert, value);
  }
  const last = lastPrimitives.get(key);
  if (last !== undefined && Object.is(last.value, value)) return last.converted;
  const converted = convert(value);
  lastPrimitives.set(key, { value, converted });
  return converted;
};

// A converter runs on every render of its component, and each optional prop
// it converts comes back wrapped in a `Just` made on that render, even when
// the value inside is the one the consumer passed last time. A `memo`
// boundary below compares its props with `Object.is`, so the new `Just` reads
// as a changed prop, where upstream's `!==` sees the consumer's unchanged
// value. This keeps, for each component's prop, the `Just` made for a value,
// and hands it back while the prop holds that value: by reference for an
// object or a function, and for a primitive while it is the prop's last
// value. A `Just` holding the same value is interchangeable with it, so only
// identity changes.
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

export const keepJustsImpl = (sample, component, record) => {
  const Just = sample.constructor;
  const kept = {};
  for (const key of Object.keys(record)) {
    const value = record[key];
    kept[key] = value instanceof Just ? keptJust(`${component}.${key}`, value) : value;
  }
  return kept;
};
