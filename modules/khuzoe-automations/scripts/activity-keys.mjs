// D&D5e does not retain midiProperties when Midi-QOL is disabled. Khuzoe's
// stored map still identifies the activity, even when the owner renames it.
export function activityKey(item, activity) {
  const id = activity?.id ?? activity?._id;
  return activity?.midiProperties?.identifier
    || (id && Object.entries(item?.flags?.["khuzoe-automations"]?.activityIdentifiers ?? {})
      .find(([, value]) => value === id)?.[0])
    || "";
}

export const FOLLOW_UP_ACTIVITIES = new Set([
  "farStepTeleport", "fireShieldDismiss", "flameBladeScimitar", "flameBladeEvoke",
  "hexMove", "huntersMarkMove", "investitureOfFlameFire", "investitureOfIceCone",
  "investitureOfStoneEarthquake", "wardingBondDismiss", "auraOfVitalityHeal",
  "heatMetalPulse", "holyWeaponDismiss", "vampiricTouchAttack", "crownOfStarsMote"
]);

// An already cast spell can still scale from an empty slot. Never look for
// the next available slot, which could change the level on a later turn.
export function fixedSpellSlot(actor, level) {
  const spells = actor?.system?.spells;
  const key = "spell" + level;
  return !spells?.[key] && Number(spells?.pact?.level) === Number(level) ? "pact" : key;
}

export function isSpellFollowUp(item, activity, options) {
  if (item?.type !== "spell") return false;
  if (options?.khuzoeInternalActivity || options?.khuzoeSpecial?.internal || options?.khuzoeFollowUp) return true;
  if (!activity) return false;
  if (activity.flags?.["khuzoe-automations"]?.saveOnly && activity.consumption?.spellSlot === false) return true;
  if (item.flags?.cat?.automation?.source !== "khuzoe-automations") return false;
  const key = activityKey(item, activity);
  return FOLLOW_UP_ACTIVITIES.has(key)
    || (item.system.identifier === "aura-of-vitality" && activity.type === "heal" && activity.consumption?.spellSlot === false);
}

// Out of combat there is no reliable turn boundary. In combat remember the
// actual use, including a pulse triggered by the initial cast.
export function heatTurn(combat = globalThis.game?.combat) {
  return combat?.started && combat.combatant ? [combat.id, combat.round, combat.turn].join(":") : "";
}
