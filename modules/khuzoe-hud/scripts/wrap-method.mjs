export function wrapMethod(target, object, method, fn) {
  const original = object?.[method];
  if (typeof original !== "function") return;
  if (globalThis.libWrapper?.register) {
    libWrapper.register("khuzoe-hud", `${target}.${method}`, fn, "WRAPPER");
  } else {
    object[method] = function(...args) { return fn.call(this, original.bind(this), ...args); };
  }
}
