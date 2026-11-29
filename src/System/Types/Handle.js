// The handles `parseHandles` made from a node's declared `handles`. See
// `declaredHandle`.
const declared = new WeakSet();

export const declaredHandle = (handle) => {
  declared.add(handle);
  return handle;
};

export const isDeclaredHandle = (handle) => declared.has(handle);

export const keepDeclared = (source, copy) => {
  if (declared.has(source)) declared.add(copy);
  return copy;
};
