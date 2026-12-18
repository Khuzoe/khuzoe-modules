const weight = new Intl.NumberFormat("it-IT", { maximumFractionDigits:2 }).format;

// These Khuzoe 2014 effects change jump distances without modifying Strength.
// Repeated applications of the same effect never multiply the distance twice.
function jumpFactor(actor) {
  let jump = false, step = false;
  for (const effect of actor.effects?.values() ?? []) {
    const state = effect.flags?.["khuzoe-automations"]?.expandedSpell;
    if (!state || Number(state.edition) !== 2014 || effect.disabled || effect.isSuppressed || effect.duration?.expired) continue;
    if (state.identifier === "jump") jump = true;
    if (state.identifier === "step-of-the-wind") step = true;
  }
  return (jump ? 3 : 1) * (step ? 2 : 1);
}

export function physicalStats(actor, { config, metricWeight, tr }) {
  // 5e already accounts for size, Powerful Build, bonuses and carried items.
  const { encumbrance } = actor.system.attributes;
  const max = encumbrance?.max ?? encumbrance?.thresholds?.maximum;
  const load = {};
  if (Number.isFinite(max) && max >= 0) {
    const units = config.encumbrance?.baseUnits;
    const base = units?.[actor.type] ?? units?.default;
    const current = encumbrance.value;
    load.unit = metricWeight ? base?.metric ?? "kg" : base?.imperial ?? "lb";
    load.current = Number.isFinite(current) ? weight(current) : null;
    load.over = current > max;
    load.max = weight(max);
    load.lift = weight(max * 2);
  }

  // These distances are in feet, independent of the unit used for walking.
  // Show potential distance, without guessing how much movement remains.
  const str = actor.system.abilities.str;
  const jumps = [];
  if (Number.isFinite(str?.value)) {
    const factor = jumpFactor(actor);
    const mod = str.mod ?? Math.floor((str.value - 10) / 2);
    for (const [key, icon, base] of [["Long","arrows-left-right",str.value],["High","arrows-up-down",3 + mod]]) {
      const running = Math.max(0,base) * factor;
      jumps.push({label:tr("Physical." + key), icon, running, standing:Math.floor(running / 2)});
    }
  }
  return { load:load.unit ? load : null, jumps };
}
