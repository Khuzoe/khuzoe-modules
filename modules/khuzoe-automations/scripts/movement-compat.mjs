import {nativeActive,toolkit} from "./runtime/provider.mjs";
import {sceneUnitsPerFoot} from "./geometry.mjs";
const doc = token => token?.document ?? token;

// Foundry reports one movement per token, even in a batch update. Its
// operation-wide teleport getter is deprecated and loses that distinction.
export function isTeleportAction(action) {
  return globalThis.CONFIG?.Token?.movement?.actions?.[action]?.teleport
    ?? ["blink", "displace", "teleport"].includes(action);
}

export function positionChanged(changes) {
  return ["x", "y", "elevation"].some(key => Object.hasOwn(changes, key));
}

// CAT distances returned by getDistance are feet. Its movement/selection inputs
// are scene units, so a metric scene requires conversion in the other direction.
export function distanceInScene(feet, token) {
  return Number(feet) * sceneUnitsPerFoot(doc(token)?.parent ?? globalThis.canvas?.scene);
}

export function nearbyTokens(token, feet, options = {}) {
  return toolkit().utils.tokenUtils.findNearby(doc(token), distanceInScene(feet, token), options);
}

/** Player-facing choices on this scene. Hidden tokens are visible only to the GM. */
export function sceneCreatureChoices(source) {
  const scene = doc(source)?.parent;
  return Array.from(scene?.tokens?.values?.() ?? scene?.tokens ?? [])
    .map(doc).filter(token => token.actor && (globalThis.game?.user?.isGM || (!token.hidden && token.object?.isVisible !== false)));
}

export function slideTokenFeet(token, options = {}) {
  if(nativeActive()&&options.item){
    return import("./runtime/forced-motion.mjs").then(({forceMovement})=>forceMovement(token,options));
  }
  const {item,...legacy}=options;
  return toolkit().utils.tokenUtils.slideToken(doc(token), {
    ...legacy, distance: distanceInScene(options.distance ?? 5, token)
  });
}

export function teleportTokenFeet(token, options = {}) {
  return toolkit().utils.tokenUtils.teleportToken(doc(token), {
    ...options, range: distanceInScene(options.range ?? 30, token)
  });
}
