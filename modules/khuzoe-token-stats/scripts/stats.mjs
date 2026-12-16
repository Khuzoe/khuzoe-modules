export const ID = "khuzoe-token-stats";
export const tr = (key, data) => data ? game.i18n.format(`KTS.${key}`, data) : game.i18n.localize(`KTS.${key}`);
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

export function hitPoints(actor) {
  const hp = actor?.system?.attributes?.hp;
  if (!hp || !Number.isFinite(hp.value)) return null;
  const max = hp.effectiveMax ?? (Number.isFinite(hp.max) ? hp.max+(hp.tempmax ?? 0) : null);
  if (!Number.isFinite(max)) return null;
  return {current: Math.max(0, hp.value), max: Math.max(0, max), temp: Math.max(0, hp.temp || 0)};
}

export function healthPaint({current, max, temp}) {
  const capacity = Math.max(1, max, current + temp);
  const fraction = max > 0 ? current / max : 0;
  const red = "#f03545", amber = "#f5a414", green = "#16be68";
  const [from, to, blend] = fraction <= .5
    ? [red, amber, clamp((fraction - .2) / .3, 0, 1)]
    : [amber, green, clamp((fraction - .5) / .3, 0, 1)];
  const color = max > 0 ? `color-mix(in oklch, ${from}, ${to} ${blend*100}%)` : "#38342f";
  return {life: current / capacity, shield: temp / capacity, color};
}

export function onMap(token) {
  return !!token && !token.destroyed && !token.isPreview && token.visible && token.renderable
    && !token.isFilteredOut && !token.document.isSecret && (!token.document.hidden || game.user.isGM)
    && (!token.detectionFilter || game.user.isGM) && token.document.parent === canvas.scene;
}

export function canEdit(token) {
  return onMap(token) && !!token.actor?.canUserModify(game.user, "update");
}

export const hpAttribute = attribute => attribute === "attributes.hp" || attribute === "system.attributes.hp";

export const partyRoster = () => game.settings.get(ID, "partyRoster") ?? [];

let mapMembers;
export function cachePartyMembers(uuids = partyRoster()) {
  mapMembers = new Set(uuids);
}

// A transformed token has a new actorId. Only the original target identifies
// the party member. Neither the spellcaster nor the creature template does.
function originalMember(actor,doc) {
  const flags=actor?.flags, kh=flags?.["khuzoe-automations"];
  const form=kh?.wildShape?.active ? kh.wildShape : kh?.shapechange;
  const native=flags?.dnd5e, tokenFlags=doc?.flags?.dnd5e;
  let uuid;
  if (form && form.active!==false) {
    if (doc && form.targetUuid && form.targetUuid!==doc.uuid) return null;
    // A synthetic actor belongs to just its own token. Its base actor ID
    // must not grant access to other copies of the creature.
    uuid=form.originalActorUuid || (form.originalActorId && "Actor."+form.originalActorId);
    if (uuid && (typeof uuid!=="string" || !uuid.startsWith("Actor."))) return null;
  }
  if (!uuid) {
    const id=(native?.isPolymorphed || (native?.originalActor && actor?.isPolymorphed))
      ? native?.originalActor : tokenFlags?.isPolymorphed && tokenFlags.originalActor;
    if (!id) return null;
    uuid="Actor."+id;
  }
  return mapMembers.has(uuid) ? uuid : null;
}

function linkedMember(actor,doc) {
  const uuid=doc?.actorId ? "Actor."+doc.actorId : actor?.uuid;
  return mapMembers.has(uuid) ? uuid : originalMember(actor,doc);
}

export function partyMemberUuid(token) {
  if (!mapMembers) cachePartyMembers();
  const doc=token.document;
  if (mapMembers.has(doc.uuid)) return doc.uuid;
  return doc.actorLink ? linkedMember(token.actor,doc) : null;
}

export function partySubject(subject) {
  if (!mapMembers) cachePartyMembers();
  if (!subject.uuid || mapMembers.has(subject.uuid)) return true;
  const doc=subject.documentName==="Token" ? subject : subject.token;
  if (doc) return mapMembers.has(doc.uuid) || !!(doc.actorLink && linkedMember(doc.actor,doc));
  if (originalMember(subject)) return true;
  // A GM can also put a linked token's UUID on the roster directly.
  for (const id of mapMembers) {
    if (!id.startsWith("Scene.")) continue;
    const [,scene,,token]=id.split(".");
    const linked=game.scenes?.get(scene)?.tokens.get(token);
    if (linked?.actorLink && linked.actorId===subject.id) return true;
  }
  return false;
}

export function healthBarIds(doc, {includeHPFields = false} = {}) {
  return ["bar1", "bar2"].filter(id => {
    const attribute = doc[id]?.attribute;
    return hpAttribute(attribute) || (includeHPFields && /^(?:system\.)?attributes\.hp\./.test(attribute));
  });
}

function entry(raw, signed) {
  const text = String(raw).trim().replace("−", "-");
  if (!(signed ? /^(?:=|[+-])?\d+$/ : /^=?\d+$/).test(text)) throw new Error(tr("integer"));
  const n = Number(text.replace(/^=/, ""));
  if (!Number.isSafeInteger(n)) throw new Error(tr("integer"));
  return {n, delta: /^[+-]/.test(text)};
}

// A correction is written in one document update. Relative damage/healing goes through the system,
// which consumes temporary HP and fires the system damage hooks on the selected actor.
export async function saveVitals(subject, edits, mode, onCorrectionsSaved) {
  const direct=subject?.documentName==="Actor", actor=direct ? subject : subject?.actor;
  const allowed=()=>direct ? actor.canUserModify(game.user,"update") : canEdit(subject);
  if (!allowed()) throw new Error(tr("permission"));
  const hp = hitPoints(actor);
  if (!hp) throw new Error(tr("noHp"));
  const source = actor._source.system.attributes.hp;
  const values = {};
  for (const [k,v] of Object.entries(edits)) values[k] = entry(v, k !== "temp");
  const updates = {};
  const prefix = "system.attributes.hp.";
  if (mode === "auto") updates[prefix+"max"] = null;
  else if (values.max) {
    const value = values.max;
    if (mode === "base") {
      const base = source.max ?? actor.system.attributes.hp.max ?? 0;
      updates[prefix+"max"] = Math.max(0, value.delta ? base + value.n : value.n);
    } else {
      const target = Math.max(0, value.delta ? hp.max + value.n : value.n);
      const prepared=actor.system.attributes.hp;
      updates[prefix+"tempmax"] = (source.tempmax ?? 0) + target - (prepared.max+(prepared.tempmax ?? 0));
    }
  }
  if (values.temp) updates[prefix+"temp"] = values.temp.n;
  let newMax = hp.max;
  if (Object.hasOwn(updates, prefix+"max") || Object.hasOwn(updates, prefix+"tempmax")) {
    const projected = actor.clone(updates, {keepId: true});
    newMax = hitPoints(projected)?.max ?? hp.max;
  }
  if (values.current && !values.current.delta) updates[prefix+"value"] = clamp(values.current.n, 0, newMax);
  else if (hp.current > newMax) updates[prefix+"value"] = newMax;
  if (Object.keys(updates).length) {
    await actor.update(updates);
    onCorrectionsSaved?.();
  }
  if (values.current?.delta && values.current.n) {
    if (!allowed()) throw new Error(tr("permission"));
    await actor.modifyTokenAttribute("attributes.hp", values.current.n, true, true);
  }
}
