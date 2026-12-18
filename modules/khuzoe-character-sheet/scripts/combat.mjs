import { elementIcon, elementLabel } from "./defenses.mjs";
import { sheetLabel } from "./labels.mjs";

// The local automation uses 9999 for automatic success. Do not change the
// activity or infer a required saving throw from its technical DC.
export function displayDC(value) {
  return value && Number(value) !== 9999 ? value : null;
}

function savingThrow(save, {config, tr, localize}) {
  const dc = displayDC(save?.dc?.value);
  if (!dc) return null;
  const abilities = typeof save.ability === "string" ? [save.ability] : Array.from(save.ability ?? []);
  const abbreviations = abilities.map(key => {
    const abbr = sheetLabel("abbr", key.toLowerCase());
    if (abbr) return abbr;
    const ability = config.abilities[key];
    const short = ability?.abbreviation ? localize(ability.abbreviation) : localize(ability?.label ?? key).slice(0, 3);
    return short.toUpperCase();
  });
  const stat = abbreviations.join("/");
  const target = tr("DC") + " " + dc;
  const names = abilities.map(key => sheetLabel("ability", key.toLowerCase()) ?? localize(config.abilities[key]?.label ?? key)).join(" / ");
  return { text: stat ? stat + " " + target : target, hint: [tr("Save"), names, target].filter(Boolean).join(" · ") };
}

function damage(part, options, fallback) {
  const formula = part?.formula;
  if (!formula) return null;
  const {config, tr, localize} = options;
  const types = part.damageType ? [part.damageType] : Array.from(part.types ?? fallback?.types ?? []);
  const icons = types.map(type => {
    const label = elementLabel(type, config, tr, localize);
    return { ...elementIcon(type, config), label };
  });
  return {
    formula: String(formula).replace(/\s*([+-])\s*/g, "$1"),
    hint: part.label || [formula, ...icons.map(icon => icon.label)].join(" · "), icons
  };
}

// Read the activity labels already prepared by 5e. They include bonuses and
// cantrip scaling. Never evaluate dice or combine alternative activities.
export function combatRows(item, acts, context, options) {
  const rolls = [];
  let hasSave = false, hasDamage = false;
  for (const activity of acts) {
    const save = savingThrow(activity.save, options);
    if (activity.save) hasSave = true;
    const parts = activity.damage?.parts;
    const labels = activity.labels?.damages ?? activity.labels?.damage;
    const values = Array.isArray(labels) && labels.length ? labels : parts;
    const damages = [];
    if (Array.isArray(values)) {
      for (let i = 0; i < values.length; i++) {
        const part = damage(values[i], options, parts?.[i]);
        if (part) damages.push(part);
      }
    }
    if (damages.length) hasDamage = true;
    if (damages.length || save) rolls.push({ damages, save, name: activity.name });
  }
  if (!hasDamage && item.type === "weapon") {
    const base = damage(item.system.damage?.base, options);
    if (base) rolls.unshift({ damages: [base] });
  }
  if (!hasSave && context.save?.dc) {
    const save = savingThrow(context.save, options);
    if (save) rolls.push({ save });
  }
  return rolls;
}

export function armorValue(item, {config, tr}) {
  const s = item.system;
  if (item.type !== "equipment" || !s.armor?.value) return "";
  const type = s.type?.value;
  const shield = type === "shield";
  if (!shield && !s.isArmor && !config.armorTypes?.[type]) return "";
  // The derived value includes any active magical bonus. A shield adds to AC.
  return tr("AC") + " " + (shield ? "+" : "") + s.armor.value;
}
