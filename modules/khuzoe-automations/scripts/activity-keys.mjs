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

// Out of combat there is no reliable turn boundary. In combat remember the
// actual use, including a pulse triggered by the initial cast.
export function heatTurn(combat = globalThis.game?.combat) {
  return combat?.started && combat.combatant ? [combat.id, combat.round, combat.turn].join(":") : "";
}
