import {canEdit, onMap} from "./stats.mjs";
import {defaultIcon, effectKey} from "./effects.mjs";

// A selected token always takes precedence. Do not silently redirect an action
// to the player's character if the current selection is ambiguous or unreadable.
export function effectTarget() {
  if (!globalThis.canvas?.ready) return null;
  const controlled=canvas.tokens?.controlled ?? [];
  if (controlled.length>1) return null;
  const token=controlled[0] ?? null;
  if (token && !onMap(token)) return null;
  const actor=token ? token.actor : !game.user.isGM && game.user.character;
  if (!actor || !(game.user.isGM || actor.testUserPermission(game.user,"OBSERVER"))) return null;
  return {actor,token};
}

export function visibleEffects(actor) {
  // Unlike appliedEffects this includes disabled effects that can be re-enabled.
  return Array.from(actor.allApplicableEffects()).filter(effect=>
    !effect.isSuppressed && !effect.isConcealed && !effect.duration?.expired
    && effect.dependentOrigin?.active!==false
    && (game.user.isGM || effect.parent?.system?.identified!==false));
}

export function primaryEffect(effect) {
  return !!(effect.isTemporary || effect.statuses?.size || defaultIcon(effect));
}

// The clock advances in game time. Only use prepared v14 durations, never
// a wall-clock countdown. Foundry supplies the full localized label.
export function effectTimer(effect) {
  if (effect.disabled || !effect.isTemporary) return null;
  const d=effect.duration ?? {};
  const combat=["rounds","turns"].includes(d.units);
  const remaining=combat ? d.remaining : d.secondsRemaining;
  if (!Number.isFinite(remaining)) return null;
  const left=Math.max(0,Math.ceil(remaining));
  const total=combat ? d.value : d.seconds;
  let text;
  if (combat) text=left+(d.units==="rounds"?"R":"T");
  else if (left<60) text=left+"s";
  else if (left<600 && left%60) text=Math.floor(left/60)+":"+String(left%60).padStart(2,"0");
  else if (left<3600) text=Math.floor(left/60)+"m";
  else text=Math.floor(left/3600)+"h";
  return {text,urgent:left<=(combat?1:6),fraction:Number.isFinite(total)&&total>0 ? Math.min(1,left/total) : null};
}

export function effectRows(actor,preferences) {
  const effects=visibleEffects(actor);
  const main=[],extra=[],disabled=[];
  for (const effect of effects) {
    const key=effectKey(effect), preference=actor.uuid+"/"+key;
    const standard=primaryEffect(effect);
    const primary=!effect.disabled && (preferences.get(preference) ?? standard);
    const row={key,effect,preference,primary,standard,timer:effectTimer(effect)};
    (primary ? main : effect.disabled ? disabled : extra).push(row);
  }
  return {main,extra:extra.concat(disabled)};
}

export function isConcentration(actor,effect) {
  return !!effect.statuses?.has(CONFIG.specialStatusEffects.CONCENTRATING)
    && !!actor.concentration?.effects.has(effect);
}

export function effectPermissions({actor,token},effect) {
  const edit=token ? canEdit(token) : actor.canUserModify(game.user,"update");
  const concentration=isConcentration(actor,effect);
  return {
    map:!!(edit && token && effect.active && token.document.canUserModify(game.user,"update")),
    update:!!(edit && !concentration && effect.canUserModify(game.user,"update")),
    remove:!!(edit && effect.canUserModify(game.user,"delete")),
    concentration
  };
}
