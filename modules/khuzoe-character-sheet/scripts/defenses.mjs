import { sheetLabel } from "./labels.mjs";

// Keep a stable order across languages, then append any extra damage types
// registered by the world. The sprite is local to this sheet.
const elements = [
  "fire", "cold", "lightning", "thunder", "acid", "poison", "force",
  "bludgeoning", "piercing", "slashing", "psychic", "necrotic", "radiant", "genie"
];
const defenses = [
  ["dr", "shield-halved"], ["di", "shield-check"], ["dv", "heart-crack"],
  ["ci", "shield-virus"], ["dm", "plus-minus"]
];

export function elementIcon(key, config) {
  if (elements.includes(key)) return { symbol: key };
  if (key === "healing") return { icon: "heart-pulse" };
  if (key === "temphp") return { icon: "shield-heart" };
  return { image: config.damageTypes?.[key]?.icon ?? config.healingTypes?.[key]?.icon };
}

export function elementLabel(key, config, tr, localize) {
  if (key === "all") return tr("Defense.All");
  if (key === "genie") return tr("Defense.Genie");
  const label = config.damageTypes?.[key]?.label ?? config.healingTypes?.[key]?.label;
  return sheetLabel("damage", key) ?? (label ? localize(label) : key);
}

function typesOf(trait) {
  const values = trait?.value ?? [];
  return new Set(Array.from(values, value => {
    const key = String(value).trim();
    return /^(all|genie)$/i.test(key) ? key.toLowerCase() : key;
  }));
}

export function defenseModel(actor, prepared, { config, tr, localize, defaultGenie }) {
  // Native play mode merges condition immunities into damage immunities.
  // Read the prepared Actor sets to retain both their identity and any effects.
  const traits = actor.system.traits ?? {};
  const types = config.damageTypes ?? {};
  const active = { dr: typesOf(traits.dr), di: typesOf(traits.di), dv: typesOf(traits.dv), ci: typesOf(traits.ci) };
  const has = (trait, type) => active[trait].has(type) || active[trait].has("all");
  // The extension only injects this vulnerability during damage calculation.
  const implicit = defaultGenie && (actor.type === "character" || actor.type === "npc") && actor.system.traits
    && !has("dr", "genie") && !has("di", "genie") && !has("dv", "genie");
  if (implicit) active.dv.add("genie");

  const name = key => elementLabel(key, config, tr, localize);
  const rows = defenses.map(([key, icon]) => {
    const label = tr("Defense." + key);
    if (key === "dm") {
      // Use 5e's evaluated modifiers, including effects and roll-data formulas.
      const mods = prepared?.dm ?? [];
      return { key, icon, label, value: mods.map(m => m.label).join(" · "),
        note: [...new Set(mods.flatMap(m => m.icons?.map(i => i.label) ?? []))].join(" · ") };
    }
    const keys = active[key].has("all") ? ["all"] : [...active[key]];
    const values = keys.map(type => {
      if (key !== "ci") return name(type);
      const condition = config.conditionTypes?.[type];
      return sheetLabel("condition", type) ?? localize(condition?.name ?? condition?.label ?? type);
    });
    const data = traits[key];
    if (data?.custom) values.push(...data.custom.split(";").map(s => s.trim()).filter(Boolean));
    const bypasses = keys.some(k => types[k]?.isPhysical || k === "all")
      ? Array.from(data?.bypasses ?? [], p => localize(config.itemProperties?.[p]?.label ?? p)) : [];
    const note = bypasses.length ? tr("Defense.Except") + " " + bypasses.join(", ") : "";
    const value = values.join(" · ");
    const hint = key === "dv" && implicit ? tr("Defense.DefaultGenie") : "";
    return { key, icon, label, value, note, hint };
  });

  const registered = Object.keys(types);
  if (!types.genie && ["dr","di","dv"].some(k => active[k].has("genie"))) registered.push("genie");
  const order = elements.filter(k => registered.includes(k)).concat(registered.filter(k => !elements.includes(k)));
  const damageRows = rows.slice(0, 3);
  const sigils = order.map(key => {
    const badges = damageRows.filter(r => has(r.key, key) && !(r.key === "dr" && has("di", key)));
    const label = name(key);
    const hint = [label, ...badges.map(b => b.label)];
    if (key === "genie" && implicit) hint.push(tr("Defense.DefaultGenie"));
    return { key, label, badges, hint: hint.join(" · "), ...elementIcon(key, config) };
  });
  return { rows, sigils };
}
