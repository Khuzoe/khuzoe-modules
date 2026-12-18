import { spellSectionLabel } from "./labels.mjs";

// Foundry sends the changed fields as renderData. Be deliberately conservative:
// a level, item, effect, ownership or unknown update can change derived values
// anywhere on the sheet. Never infer a partial update from the active tab alone.
export function resourceUpdate(options) {
  if (options.force || options.isFirstRender || options.tab || options.mode != null
    || options.window || options.position) return null;
  if (options.parts?.some(part => !["header", "sidebar", "spells", "khuzoe"].includes(part))) return null;
  const action = options.renderContext ?? options.action;
  if (action !== "updateActor" && action !== "update") return null;
  const data = options.renderData ?? options.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;

  const changes = new Set();
  function visit(fields, prefix) {
    for (const [k, value] of Object.entries(fields)) {
      if (!prefix && (k === "_id" || k === "_stats")) continue;
      const path = prefix + k;
      if (value && typeof value === "object" && !Array.isArray(value)) {
        if (!visit(value, path + ".")) return false;
      } else if (path === "system.attributes.hp.value" || path === "system.attributes.hp.temp") {
        changes.add("hp");
      } else if (path === "system.attributes.inspiration") changes.add("inspiration");
      else if (/^system\.spells\.[\w-]+\.value$/.test(path)) changes.add("slots");
      else return false;
    }
    return true;
  }
  return visit(data, "") && changes.size ? changes : null;
}

// A slot can be temporary. If its section grows or shrinks, rebuild the
// normal template so controls, labels and slot limits stay in sync.
export function sameSlots(slots, spellbook) {
  const withPips = Object.values(spellbook).filter(s => s.pips?.length);
  return slots.length === withPips.length && slots.every((s, i) => {
    const next = withPips[i];
    return spellbook[s.key] === next && s.key === next.slot && s.label === spellSectionLabel(next)
      && s.pips.length === next.pips.length;
  });
}
