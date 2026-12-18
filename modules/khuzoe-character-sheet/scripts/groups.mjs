import { sheetLabel } from "./labels.mjs";

// Keys are local to the individual pane. A translated label can change
// without changing the order or the user's collapsed state.
const inventoryOrder = ["weapon", "equipment", "consumable", "tool", "container", "loot"];
const featureOrder = ["classes", "origin", "class", "race", "background", "feat", "monster", "enchantment",
  "supernaturalGift", "active", "passive"];
const monsterOrder = ["classes", "origin", "passive", "action", "bonus", "reaction", "legendary", "mythic", "lair"];

function collect(rows, keyOf, order, labelOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    let group = groups.get(key);
    if (!group) {
      group = { category: key, label: labelOf(key), rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  const rank = key => {
    const index = order.indexOf(key);
    return index < 0 ? order.length : index;
  };
  return Array.from(groups.values()).sort((a,b) => rank(a.category) - rank(b.category));
}

export function inventoryGroups(rows, { tr, localize, typeLabels }) {
  return collect(rows, row => row.type, inventoryOrder, type =>
    inventoryOrder.includes(type) ? tr("InventoryGroup." + type) : localize(typeLabels[type] ?? type));
}

export function featureGroups(rows, npc, { tr, localize, typeLabels, config }) {
  const keyOf = row => {
    if (row.type === "class" || row.type === "subclass") return "classes";
    if (row.type === "race" || row.type === "background") return "origin";
    if (npc) return row.activation || (row.use ? "action" : "passive");
    if (row.type !== "feat") return "item." + row.type;
    return row.featureType || (row.use ? "active" : "passive");
  };
  const groups = collect(rows, keyOf, npc ? monsterOrder : featureOrder, key => {
    if (npc && key === "legendary") return tr("Monster.legact");
    if (featureOrder.includes(key)) return tr("FeatureGroup." + key);
    if (key.startsWith("item.")) return sheetLabel("item", key.slice(5)) ?? localize(typeLabels[key.slice(5)] ?? key.slice(5));
    const type = npc ? config.activityActivationTypes[key] : config.featureTypes?.[key];
    return (npc && sheetLabel("group", key)) || localize(type?.header ?? type?.label ?? key);
  });
  if (npc) for (const group of groups) group.legendary = group.category === "legendary";
  return groups;
}
