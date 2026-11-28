// Representation interop only: associate a decoded record with the original
// JS object without adding consumer-visible fields or caching decoded values.
const originals = new WeakMap();
export const rememberUserNode = (original, decoded) => {
  originals.set(decoded, original);
  return decoded;
};
export const originalUserNode = node => originals.get(node);

// The child node behind a resizer's child record, and behind the position
// change made from that record. See `rememberResizedChild`.
const resizedChildren = new WeakMap();
export const rememberResizedChild = (child, value) => {
  resizedChildren.set(value, child);
  return value;
};
export const resizedChildOf = value => resizedChildren.get(value);

export const copyNodeRecord = record => {
  const copy = { ...record };
  const original = originals.get(record);
  if (original !== undefined) originals.set(copy, { ...original });
  return copy;
};

// Patches are built by the typed change applier. This only keeps its new
// record associated with the corresponding consumer object.
export const rememberNodeUpdate = (source, updated, patch) => {
  const original = originals.get(source);
  if (original !== undefined) originals.set(updated, { ...original, ...patch });
  return updated;
};

// Upstream hands the drag handlers `{ ...userNode, position, dragging }`, a copy
// of the consumer's own node with two keys replaced. ps-flow updates the
// decoded record; this keeps the same copy of the consumer's object beside the
// updated record, so the node crosses back with every key the consumer gave.
export const rememberDraggedNode = (source, updated) => {
  const original = originals.get(source);
  if (original !== undefined) {
    originals.set(updated, { ...original, position: updated.position, dragging: updated.dragging.value0 });
  }
  return updated;
};
