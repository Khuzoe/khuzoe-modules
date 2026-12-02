const modifiers = {
  resistance: "Resistance", immunity: "Immunity", vulnerability: "Vulnerability",
  absorption: "Absorption", saved: "Save", DR: "Reduction", uncannyDodge: "Dodge", threshold: "Threshold"
};

function byType(parts) {
  const groups = new Map();
  if (!Array.isArray(parts)) return groups;
  for (const part of parts) {
    if (!part || !Number.isFinite(part.value) || part.type === "midi-none") continue;
    const type = part.type || "none";
    const group = groups.get(type) ?? { value: 0, reasons: new Set() };
    group.value += part.value;
    for (const [key, label] of Object.entries(modifiers)) {
      if ([part.active, part.active?.all, part.active?.type].some(flags => flags?.[key] === true)) {
        group.reasons.add(label);
      }
    }
    groups.set(type, group);
  }
  return groups;
}

export function damageTypes(entry) {
  const selector = entry.damageSelector;
  const raw = byType(entry.rawDamageDetail ?? entry.damageDetails?.[`raw${selector}`] ?? entry.damageDetail);
  // Midi's undoDamage.damageDetail holds the raw input needed by its Apply button.
  const calculated = byType(entry.damageDetails?.[selector]);
  return Array.from(new Set([...raw.keys(), ...calculated.keys()]), type => {
    const final = calculated.get(type);
    const magnitude = value => type === "healing" && value !== undefined ? Math.abs(value) : value;
    return { type, rolled: magnitude(raw.get(type)?.value), result: magnitude(final?.value), reasons: [...(final?.reasons ?? [])] };
  });
}

export function hpChange(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  return { before, after, delta: after - before };
}

// Midi's rows use an actor UUID with dots removed. When multiple tokens share
// that actor, the portrait ID identifies the matching undoDamage entry.
export function indexReceiptDamage(entries) {
  const actors = new Map();
  for (const [index, entry] of entries.entries()) {
    const key = entry.actorUuid?.replaceAll(".", "");
    const match = { entry, index };
    const group = actors.get(key);
    if (group) group.push(match);
    else actors.set(key, [match]);
  }
  const tokens = new Map();
  return (actor, token) => {
    const group = actors.get(actor);
    if (!group || group.length === 1) return group?.[0];
    if (!token) return;
    // Also accept legacy portrait IDs that contain a UUID suffix.
    if (token.includes(".")) return group.find(({entry}) => entry.targetUuid?.endsWith(`.${token}`));
    if (!tokens.has(actor)) {
      const byId = new Map();
      for (const match of group) {
        const uuid = match.entry.targetUuid;
        const dot = uuid?.lastIndexOf(".");
        if (dot >= 0 && !byId.has(uuid.slice(dot + 1))) byId.set(uuid.slice(dot + 1), match);
      }
      tokens.set(actor, byId);
    }
    return tokens.get(actor).get(token);
  };
}

const damageParts = [
  ["defaultDamage", "damageRolls", "damageTotal"],
  ["otherDamage", "otherDamageRolls", "otherDamageTotal"],
  ["bonusDamage", "bonusDamageRolls", "bonusDamageTotal"]
];

// Midi can publish the same dice in message.rolls and in flags. Take each
// damage category from one representation only. An unrolled attack has no total.
export function damageByType(message) {
  const m = message.flags?.["midi-qol"] ?? {};
  const rolls = message.rolls ?? [];
  const totals = new Map();
  for (const [type, rollField, totalField] of damageParts) {
    let parts = rolls.filter(r => r.options?.["midi-qol"]?.rollType === type);
    if (!parts.length && Array.isArray(m[rollField])) parts = m[rollField];
    if (parts.length && parts.every(r => Number.isFinite(r?.total))) {
      totals.set(type, parts.reduce((sum, r) => sum + r.total, 0));
    } else if (Number.isFinite(m[totalField]) && (m[totalField] !== 0 || parts.length)) totals.set(type, m[totalField]);
  }
  if (!totals.size && (message.flags?.dnd5e?.roll?.type ?? rolls[0]?.options?.rollType) === "damage" && rolls.length && rolls.every(r => Number.isFinite(r.total))) {
    totals.set("defaultDamage", rolls.reduce((sum, r) => sum + r.total, 0));
  }
  return totals;
}
