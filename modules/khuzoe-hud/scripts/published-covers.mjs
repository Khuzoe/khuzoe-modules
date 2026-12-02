// A public GM summary can supply the same actor's cover to native chat rolls.
// Build the index only when a player actually needs this fallback.
export function publishedCovers(messages, resolveImage, onChange) {
  const sources = new Map(), actors = new Map();
  let initialized = false;

  function source(doc) {
    const state = doc.flags?.["khuzoe-hud"];
    const actor = state?.reduced?.speaker?.wikiActorId;
    if (!actor || state.cover?.actorId !== actor) return;
    if (doc.blind || doc.whisper?.length || !doc.author?.isGM || !doc.isContentVisible || doc.visible === false) return;
    const image = resolveImage(state.cover.image);
    if (image) return { actor, image, time: doc.timestamp ?? 0 };
  }

  function add(id, entry) {
    sources.set(id, entry);
    if (!actors.has(entry.actor)) actors.set(entry.actor, { entries: new Map() });
    actors.get(entry.actor).entries.set(id, entry);
  }
  function images(actor) {
    const group = actors.get(actor);
    if (!group) return [];
    if (!group.images) {
      const newestFirst = [...group.entries.values()].sort((a, b) => b.time - a.time);
      group.images = [...new Set(newestFirst.map(entry => entry.image))];
    }
    return group.images;
  }
  return {
    clear() {
      actors.clear();
      sources.clear();
      initialized = false;
    },
    forActor(actor) {
      if (!initialized) {
        for (const doc of messages()) {
          const entry = source(doc);
          if (entry) add(doc.id, entry);
        }
        initialized = true;
      }
      return images(actor);
    },
    update(doc, deleted = false) {
      if (!initialized) return;
      const previous = sources.get(doc.id), next = deleted ? undefined : source(doc);
      if (previous?.actor === next?.actor && previous?.image === next?.image && previous?.time === next?.time) return;
      const affected = new Map();
      for (const entry of [previous, next]) if (entry) affected.set(entry.actor, images(entry.actor));
      if (previous) {
        sources.delete(doc.id);
        actors.get(previous.actor).entries.delete(doc.id);
      }
      if (next) add(doc.id, next);
      for (const [actor, before] of affected) {
        const group = actors.get(actor);
        if (!group.entries.size) actors.delete(actor);
        else if (before.length === 1 && (!next || next.actor !== actor || next.image === before[0])) continue;
        else group.images = undefined;
        const after = images(actor);
        if (before.length !== after.length || before.some((url, i) => url !== after[i])) onChange(actor);
      }
    }
  };
}
