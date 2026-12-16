// The imported rules are part of the Item's identity. Select a handler without
// retagging that Item or confusing two document types with the same slug.
const scope = "khuzoe-automations";
const editions = new Map();
const key = (type, id) => type + ":" + String(id ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function indexEdition(type, id, edition) {
  const k = key(type, id);
  if (Number(edition) === 2024 || !editions.has(k)) editions.set(k, String(edition));
}

export const importedRules = item => String(item?.system?.source?.rules ?? "");
const spells2014 = ["dnd5e.spells", scope + ".KhuzoeSpells2014"];
const spells2024 = ["dnd5e.spells24", scope + ".KhuzoeSpells2024"];
export const spellPacks = item => importedRules(item) === "2024"
  ? [...spells2024, ...spells2014] : [...spells2014, ...spells2024];
export const indexedEdition = (type, id) => editions.get(key(type, id));
export const isFallback = (item, definition) => importedRules(item) === "2024"
  && String(definition?.rules ?? definition?.edition) === "2014";

export function engineEdition(item, type = item?.type) {
  const rules = importedRules(item);
  if (rules !== "2024" || !item.system.identifier || item.flags?.[scope]?.manualOnly) return rules;
  return indexedEdition(type, item.system.identifier) ?? rules;
}

export function appliedRules(item) {
  const rules = importedRules(item);
  return rules === "2024" && item.flags?.cat?.automation?.source === scope
    && item.flags?.[scope]?.editionFallback === "2014" ? "2014" : rules;
}

export const fallbackMessage = "È stata importata la versione 2024 invece della 2014. Khuzoe usa l’automazione 2014 perché manca una versione 2024.";
export const pendingMessage = "È stata importata la versione 2024 invece della 2014. È disponibile solo l’automazione 2014. Puoi applicarla con la bacchetta Khuzoe.";
