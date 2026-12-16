import {onMap, partyMemberUuid} from "./stats.mjs";

// Skill totals include the system's bonuses and effects. Do not copy private
// sheet data into the world setting used to share HP.
export function passiveScores(actor) {
  const canRead=actor && (game.user.isGM || actor.isOwner || actor.testUserPermission?.(game.user,"OBSERVER"));
  const skills=canRead ? actor.system?.skills : null;
  const score=id=>Number.isFinite(skills?.[id]?.passive) ? skills[id].passive : null;
  return {perception:score("prc"),investigation:score("inv")};
}

export function partyToken(uuid,previous) {
  if (!globalThis.canvas?.ready) return null;
  const matches=(canvas.tokens?.placeables ?? []).filter(token=>
    onMap(token) && partyMemberUuid(token)===uuid);
  if (!matches.length) return null;
  const last=matches.findIndex(token=>token.document.uuid===previous);
  if (last!==-1) return matches[(last+1)%matches.length];
  return matches.find(token=>token.controlled) ?? matches[0];
}

export function movementMode() {
  if (!game.user.isGM || !game.modules?.get("monks-tokenbar")?.active
    || typeof game.MonksTokenBar?.changeMovement!=="function") return null;
  return game.settings.get("monks-tokenbar","movement") || "free";
}

export function toggleFreeMovement() {
  const mode=movementMode();
  if (!mode) return;
  // The public API without a token list applies the same global command as
  // Monk's own buttons, including its per-token overrides and notifications.
  return game.MonksTokenBar.changeMovement(mode==="free" ? "none" : "free");
}
