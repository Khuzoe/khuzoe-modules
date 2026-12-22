import {decide} from "./blocks/form-events.mjs";

const values = collection => Array.from(collection?.values?.() ?? (Array.isArray(collection) ? collection : Object.values(collection ?? {})));
const restored=(start,current,destination)=>[start,current].every(Number.isFinite)
  ?decide("shape.slot",{start,current,destination:Number(destination??0)}):null;

export function snapshotItemUses(items) {
  return Object.fromEntries(items.map(item => [item.id, {
    spent: Number(item.system.uses?.spent ?? 0),
    activities: Object.fromEntries(values(item.system.activities)
      .map(activity => [activity.id ?? activity._id, Number(activity.uses?.spent ?? 0)]))
  }]));
}

/** Apply only the changes made in the form, to items retained from the original actor. */
export function returnedItemUses(original, before, after) {
  const updates = [];
  for (const [id, baseline] of Object.entries(before)) {
    const current = after[id];
    const destination = original.items.get(id);
    if (!current || !destination) continue;
    const update = {_id: id};
    const spent = restored(baseline.spent,current.spent,destination.system.uses?.spent);
    if (spent!==null) update["system.uses.spent"] = spent;
    for (const [key, start] of Object.entries(baseline.activities)) {
      const activity = destination.system.activities?.get?.(key);
      if (!activity || !Object.hasOwn(current.activities, key)) continue;
      const next = restored(start,current.activities[key],activity.uses?.spent);
      if (next!==null) update[`system.activities.${key}.uses.spent`] = next;
    }
    if (Object.keys(update).length > 1) updates.push(update);
  }
  return updates;
}
