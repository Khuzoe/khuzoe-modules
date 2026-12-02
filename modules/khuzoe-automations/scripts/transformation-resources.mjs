const values = collection => Array.from(collection?.values?.() ?? (Array.isArray(collection) ? collection : Object.values(collection ?? {})));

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
    const spent = current.spent - baseline.spent;
    if (spent) update["system.uses.spent"] = Math.max(0, Number(destination.system.uses?.spent ?? 0) + spent);
    for (const [key, start] of Object.entries(baseline.activities)) {
      const activity = destination.system.activities?.get?.(key);
      if (!activity || !Object.hasOwn(current.activities, key)) continue;
      const difference = current.activities[key] - start;
      if (difference) update[`system.activities.${key}.uses.spent`] = Math.max(0, Number(activity.uses?.spent ?? 0) + difference);
    }
    if (Object.keys(update).length > 1) updates.push(update);
  }
  return updates;
}
