// Order is part of the v2 integrity snapshot format.
const senses = ["darkvision", "blindsight", "tremorsense", "truesight"];

export function senseSnapshot(source) {
  const ranges = source?.ranges;
  return senses.map(key => {
    if (ranges) return (ranges instanceof Map ? ranges.get(key) : ranges[key]) ?? null;
    // Older, detached snapshots may store numbers at the top level. Never
    // invoke a compatibility getter on a live actor.
    return source ? Object.getOwnPropertyDescriptor(source, key)?.value ?? null : null;
  });
}

// Only rewrite exact legacy change keys. Special senses and units stay put.
export function nativeSenseKey(key) {
  return typeof key === "string"
    ? key.replace(/^(system\.(?:attributes\.)?senses)\.(darkvision|blindsight|tremorsense|truesight)$/, "$1.ranges.$2")
    : key;
}

// D&D5e 5.3 exposes enumerable getters on live senses. Its roll dialog clones
// the whole configuration and would read each alias. Detach just this branch
// for Khuzoe rolls. The actor and other consumers keep their original data.
export function prepareRollSenses(config) {
  const source = config.workflow.actor?.system?.attributes?.senses;
  if (!source?.ranges || !config.rolls?.length) return;
  let clean;
  for (const roll of config.rolls) {
    const data = roll?.data, attrs = data?.attributes;
    if (attrs?.senses !== source) continue;
    if (!clean) {
      const descriptors = Object.getOwnPropertyDescriptors(source);
      if (!senses.some(key => descriptors[key]?.get)) return;
      // Preserve the plain values the dialog would give existing formulas,
      // without reading any of the actor's compatibility accessors.
      for (const key of senses) {
        if (descriptors[key]?.get) descriptors[key] = {
          value: source.ranges[key], enumerable: true, writable: true, configurable: true
        };
      }
      clean = Object.defineProperties({}, descriptors);
    }
    roll.data = {...data, attributes: {...attrs, senses: clean}};
  }
}
