import {scope} from "./provider.mjs";

// A repeat is a new attack from an existing activation. The activation has
// already paid its costs and may be concentrating. Never call activity.use()
// or copy its deltas, rolls, private receipts, or outcome into the new card.
const handled = Symbol.for("khuzoe-automations.repeatAttack");
const previous = new WeakMap();

export function rememberAttack(card, targets) {
  if (card) previous.set(card, Array.from(targets, t => t.document?.uuid ?? t.uuid).filter(Boolean));
}

function lastAttack(card) {
  const state = card.flags?.[scope];
  if (previous.has(card) || state?.compact?.attack) return card;
  return card.getAssociatedRolls?.("attack")?.findLast(child =>
    child.isContentVisible && child.visible !== false && child.flags?.[scope]?.actionOrigin === card.id &&
    child.flags?.dnd5e?.originatingMessage === card.id && child.author?.id === card.author?.id);
}

function repeatTargets(card, last) {
  if (game.user.targets?.size) return new Set(game.user.targets);
  // Never publish the local target list. On reload use only known, unambiguous
  // tokens on the current scene. Linked actors can have multiple tokens.
  const ids = previous.get(card) ?? last.flags?.[scope]?.attackResult?.hits?.map(hit => hit.uuid)
    ?? card.flags.dnd5e.targets?.map(t => t.uuid) ?? [];
  const tokens = globalThis.canvas?.tokens?.placeables ?? [];
  const targets = new Set();
  for (const id of ids) {
    if (!id) continue;
    const matches = tokens.filter(t => t.actor && (game.user.isGM || t.visible !== false) &&
      (t.document?.uuid === id || t.actor.uuid === id));
    if (matches.length === 1) targets.add(matches[0]);
  }
  return targets;
}

function canRepeat(activity, card) {
  const item = activity.item, flags = card?.flags?.dnd5e;
  return card?.type === "usage" && card.isContentVisible && card.visible !== false &&
    game.messages.get(card.id) === card && item?.isOwner && !item.flags?.[scope]?.manualOnly &&
    activity.type === "attack" && flags?.activity?.id === activity.id && flags.item?.id === item.id &&
    typeof activity._createUsageMessage === "function";
}

async function newCard(activity, source) {
  const whisper = [...(source.whisper ?? [])], blind = !!source.blind;
  const {scaling, spellLevel} = source.system ?? {};
  const dnd5e = activity.messageFlags;
  // A synthetic attack may need its original item snapshot to resolve Damage.
  if (source.flags.dnd5e.item?.data) dnd5e.item.data = source.flags.dnd5e.item.data;
  return activity._createUsageMessage({
    create: true, hasConsumption: false, rollMode: blind ? "blind" : whisper.length ? "gm" : "public",
    data: {whisper, blind, speaker: {...source.speaker}, flags: {dnd5e},
      system: {scaling: scaling ?? 0, ...(spellLevel != null && {spellLevel})}}
  });
}

// D&D5e resolves ownership, item scaling and consumption context before calling
// this handler. Its default action only rolls a d20 after the first flow ends.
export function installAttackRepeats(open, start) {
  const actions = CONFIG.DND5E.activityTypes.attack?.documentClass?.metadata?.usage?.actions;
  if (!actions || actions[handled] || Object.isFrozen(actions)) return;
  const busy = new Set();
  for (const name of ["rollAttack", "rollAttackAdvantage", "rollAttackDisadvantage"]) {
    const original = actions?.[name];
    if (typeof original !== "function") continue;
    const repeat = async function(event, button, source) {
      if (!canRepeat(this, source)) return original.call(this, event, button, source);
      if (busy.has(source.id)) return;
      const current = open.get(source.id);
      if (current && current.phase !== "damage") {
        if (current.phase === "attack") return original.call(this, event, button, source);
        return; // A roll, reaction or application is already being resolved.
      }
      const last = lastAttack(source);
      if (!last) return original.call(this, event, button, source);
      busy.add(source.id);
      try {
        const targets = repeatTargets(source, last);
        const card = await newCard(this, source);
        if (!card?.id) return;
        const mode = name === "rollAttackAdvantage" ? "advantage" :
          name === "rollAttackDisadvantage" ? "disadvantage" : null;
        return await start(this, card, targets, mode);
      } finally {
        busy.delete(source.id);
      }
    };
    actions[name] = repeat;
  }
  // Other modules may wrap the function again when the client becomes ready.
  Object.defineProperty(actions, handled, {value:true});
}
