import {legacy,plans as legacyPlans} from "./blocks/legacy-classes.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {reserveResources, refundResources} from "./resource-transactions.mjs";
import {ACTIONS, CANNON_SIZE, MODULE, PROP_UUID, associations, cannonFreeMax, cannonPool, isProp, modes, moods, spellPools, summonDefinition, summonState, thunderPool, values, woodlandMaximum} from "./summon-profiles.mjs";
import {summonOptions} from "./summon-models.mjs";
import {batchProfile} from "./summon-profiles.mjs";
import {companion} from "./blocks/companions.mjs";
import {tokenFootprint} from "./summon-placement.mjs";

export const manager = () => toolkit()?.lib?.constants?.summons;
export const summonsOf = (actor, key) => values(game.actors).filter(a => {
  const s = summonState(a);
  return s?.owner === actor.uuid && (!key || s.key === key) && !s.hostile;
});
const time = () => Number(game.time.worldTime);
export const turnId = () => game.combat?.started ? [game.combat.id, game.combat.round, game.combat.turn].join("/") : null;
export function actorTurn(actor) {
  const c = game.combat;
  if (!c?.started) return null;
  const index = c.turns.findIndex(t => t.actor?.uuid === actor.uuid && t.flags?.[MODULE]?.extraRound == null);
  return index < 0 ? null : c.id + "/" + (c.round - Number(c.turn < index));
}
export function summonToken(actor, scene = globalThis.canvas?.scene) {
  return values(scene?.tokens).find(t => t.actorId === actor.id || t.actor?.uuid === actor.uuid);
}
export async function resizeExistingCannons() {
  const cannons = values(game.actors).filter(a => {
    const state = summonState(a);
    return state?.key === "cannon" && state.tokenSize !== CANNON_SIZE;
  });
  if (!cannons.length) return;
  const ids = new Set(cannons.map(a => a.id));
  const size = {width: CANNON_SIZE, height: CANNON_SIZE};
  for (const scene of values(game.scenes)) {
    const updates = values(scene.tokens)
      .filter(t => ids.has(t.actorId) && (t.width !== size.width || t.height !== size.height))
      .map(t => {
        const center = t.getCenterPoint();
        const offset = t.getCenterPoint({...size, x: 0, y: 0});
        return {_id: t.id, ...size, x: Math.round(center.x - offset.x), y: Math.round(center.y - offset.y)};
      });
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates, {animate: false});
  }
  // Mark the actor after resizing its scene tokens so an interrupted migration can retry.
  await CONFIG.Actor.documentClass.updateDocuments(cannons.map(a => ({_id: a.id,
    "prototypeToken.width": size.width, "prototypeToken.height": size.height, [`flags.${MODULE}.campaignSummon.tokenSize`]: CANNON_SIZE})));
}
export async function markCasterAction(owner) {
  if (game.combat?.started && game.combat.combatant?.actor?.uuid === owner.uuid) {
    await owner.update({"flags.midi-qol.actions.action": true});
  }
}
async function removeSummon(actor) {
  const entry = manager()?.getSummonData(actor);
  if (entry?.actor?.id === actor.id) return manager().deleteSummon(entry);
  // CAT rebuilds its in-memory index on ready. Handle a persisted clone even during that window.
  const state = summonState(actor);
  if (!state) return;
  if (!actor.flags?.cat?.summon) {
    if (state.key !== "cannon") return;
    if (!state.owner || !state.item || !state.batch || actor.uuid === state.owner) throw Error("Copia evocata non riconosciuta.");
  }
  for (const scene of values(game.scenes)) {
    const ids = values(scene.tokens).filter(t => t.actorId === actor.id).map(t => t.id);
    if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids, {cat: {summonRemove: true}});
  }
  await actor.delete({cat: {summonDelete: true}});
}
export async function dismiss(actor, {endConcentration = true} = {}) {
  const state = summonState(actor);
  if (!state) return;
  await withDocumentLock(actor, "remove-summon", async () => {
    if (game.actors.has(actor.id)) await removeSummon(actor);
  });
  if (state.key === "woodland" && !values(game.actors).some(a => summonState(a)?.batch === state.batch)) {
    for (const combat of values(game.combats)) if (combat.groups.get(state.batch)) {
      await withDocumentLock(combat, "woodland-" + state.batch, () => combat.groups.get(state.batch)?.delete());
    }
  }
  if (endConcentration && !state.hostile && ["fey", "spirit", "woodland"].includes(state.key)) {
    const owner = await fromUuid(state.owner);
    if (!owner || summonsOf(owner).some(a => summonState(a).batch === state.batch)) return;
    const effect = values(owner.concentration?.effects).find(e => e.flags?.[MODULE]?.summonBatch === state.batch);
    if (effect) await owner.endConcentration(effect);
  }
}
function validPlacement(point) {
  return point && [point.x, point.y, point.elevation].every(Number.isFinite);
}

async function spawnAt(actor, entry, scene, placement) {
  const {center} = tokenFootprint(scene, actor.prototypeToken);
  const point = {x: Math.round(placement.x - center.x), y: Math.round(placement.y - center.y)};
  if (entry?.actor?.id === actor.id) return manager().spawnSummon(entry, scene, point, {elevation: placement.elevation});
  // An older clone can still exist in the world before CAT rebuilds its index.
  const token = await actor.getTokenDocument({...point, elevation: placement.elevation, actorLink: true}, {parent: scene});
  return (await scene.createEmbeddedDocuments("Token", [token.toObject()], {cat: {summonCreate: true}}))[0];
}

export async function redeployCannon(actor, scene, placement) {
  if (!scene || !validPlacement(placement)) throw Error("Scegli una posizione sulla scena.");
  return withDocumentLock(actor, "remove-summon", async () => {
    const state = summonState(actor);
    if (game.actors.get(actor.id) !== actor || state?.key !== "cannon" || state.destroyed
      || (state.endsAt != null && state.endsAt <= time())) throw Error("La torretta è scaduta o è già stata rimossa.");
    if (values(game.scenes).some(s => summonToken(actor, s))) throw Error("La torretta ha già un token sulla mappa.");
    if (!await spawnAt(actor, manager()?.getSummonData(actor), scene, placement)) throw Error("Piazzamento interrotto.");
    return true;
  });
}
async function pay(item, def, plan) {
  const owner = item.actor, key = def.key;
  let receipt;
  const cost=companion("payment",{kind:key,level:def.level,free:plan.payment==="free"});
  const paid=await legacyPlans.run("legacy.summon.cost",{
    kind:key,payment:typeof plan.payment==="string"?plan.payment:null,
    slots:cost.slot?spellPools(owner,cost.minimum).map(p=>p.key):[]
  },{
    "resource.reserve":async({pool,amount})=>{
      if(pool==="slot"){
        receipt=await reserveResources(owner,{slot:plan.payment});
        return !!receipt;
      }
      const resource=pool==="charges"?thunderPool(owner):pool==="free"?cannonPool(owner,item):item;
      if(!resource)throw Error("Cariche Tonanti non presente sulla scheda.");
      if(pool==="free"&&Number(resource.system.uses?.max)!==cannonFreeMax(owner)){
        await resource.update({"system.uses.max":String(cannonFreeMax(owner))});
      }
      receipt=await reserveResources(owner,{item:resource,...(amount!==1?{amount}:{})});
      return !!receipt;
    }
  });
  if(paid==="missing")throw Error("Slot non disponibile.");
  return paid?receipt:null;
}

export function woodlandTokens(combat) {
  const scenes = combat.scene ? [combat.scene] : [...new Set(values(combat.combatants).map(c => c.token?.parent).filter(Boolean))];
  return scenes.flatMap(s => values(s.tokens)).filter(t => summonState(t.actor)?.key === "woodland");
}

// Older versions stored the result on each combatant. Keep an ongoing encounter's
// common score unless it matches the passive initiative used by that world.
function previousWoodlandInitiative(combat, tokens, byToken) {
  const score = byToken.get(tokens[0].uuid)?.initiative;
  if (!combat.started || !Number.isFinite(score) || !tokens.every(t => byToken.get(t.uuid)?.initiative === score)) return null;
  const actor = tokens[0].actor;
  const mode = game.settings.get("dnd5e", "initiativeScore");
  const passive = mode === "all" || (mode === "npcs" && actor.system.isNPC);
  return passive && score === actor.system.attributes.init?.score ? null : score;
}

export async function groupInitiative(combat, batch) {
  if (!combat || !batch) return;
  return withDocumentLock(combat, "woodland-" + batch, async () => {
    const tokens = woodlandTokens(combat).filter(t => summonState(t.actor).batch === batch)
      .sort((a, b) => (summonState(a.actor).placement?.index ?? 0) - (summonState(b.actor).placement?.index ?? 0));
    if (!tokens.length) return;
    const owner = summonState(tokens[0].actor).owner;
    const regular = values(combat.combatants).filter(c => c.flags?.[MODULE]?.extraRound == null);
    const byToken = new Map(regular.map(c => [c.token?.uuid, c]));
    if (!regular.some(c => c.actor?.uuid === owner) && !tokens.some(t => byToken.has(t.uuid))) return;

    // Foundry stores the shared score on the group. D&D5e also routes tracker rerolls to it.
    let group = combat.groups.get(batch);
    if (!group) {
      const leader = tokens[0].actor;
      [group] = await combat.createEmbeddedDocuments("CombatantGroup", [{
        _id: batch, name: "Conjure Woodland Beings", initiative: previousWoodlandInitiative(combat, tokens, byToken),
        img: leader.img, ownership: leader.ownership
      }], {keepId: true});
    }
    const memberData = {group: group.id, initiative: group.initiative ?? null};
    const adds = tokens.filter(t => !byToken.has(t.uuid)).map(t => ({
      actorId: t.actorId, sceneId: t.parent.id, tokenId: t.id, hidden: t.hidden, ...memberData
    }));
    const updates = tokens.map(t => byToken.get(t.uuid)).filter(c => c && c._source.group !== group.id)
      .map(c => ({_id: c.id, ...memberData}));
    if (updates.length) await combat.updateEmbeddedDocuments("Combatant", updates);
    if (adds.length) {
      const created = await combat.createEmbeddedDocuments("Combatant", adds);
      for (const c of created) byToken.set(c.token.uuid, c);
    }
    if (group.initiative == null) await combat.rollInitiative([byToken.get(tokens[0].uuid).id], {
      messageOptions: {flavor: "Conjure Woodland Beings · Iniziativa di gruppo"}
    });
  });
}

export async function createBatch(item, def, plan, requestId, user = game.user) {
  const owner = item.actor, key = def.key, scene = game.scenes.get(plan.sceneId);
  const batch = foundry.utils.randomID();
  const places = plan.placements;
  const level = spellPools(owner, def.level || 1).find(p => p.key === plan.payment)?.level ?? def.level;
  const policy=batchProfile(owner,key,woodlandMaximum(level,plan.base));
  const {maximum}=policy;
  if (!scene || !Array.isArray(places) || !places.length || places.length > maximum
      || places.some(p => !validPlacement(p))) throw Error("Piazzamento non valido.");
  if (key === "cannon" && places.some(p => !Object.hasOwn(modes, p.mode))) throw Error("Tipo di torretta sconosciuto.");
  if (key === "spirit" && !Object.hasOwn(moods, plan.mode)) throw Error("Scegli un temperamento.");
  if (key === "hand" && plan.mode !== "hand") throw Error("Tipo di evocazione non valido.");
  const allowed = associations(item, key === "spirit" ? plan.mode : null).map(row => row.uuid);
  const sourceIds = isProp(key) ? [PROP_UUID] : [...new Set(places.map(p => p.uuid))];
  if (!isProp(key) && sourceIds.some(uuid => !allowed.includes(uuid))) throw Error("L’Actor scelto non è associato alla capacità.");
  const sources = new Map(await Promise.all(sourceIds.map(async id => {
    const model = await fromUuid(id);
    if (model?.documentName !== "Actor" || model.isToken || model.flags?.cat?.summon) throw Error("Modello dell’evocazione non disponibile.");
    if (!isProp(key) && !user.isGM && !model.testUserPermission(user, "OBSERVER")
        && !game.settings.get(MODULE, "summonActorAssignments").some(row => row.item === item.uuid && row.actors.includes(id))) {
      throw Error("Il GM può autorizzare il modello salvando l’associazione sulla capacità.");
    }
    return [id, model];
  })));
  const previous = policy.replacePrevious ? summonsOf(owner,key) : [];
  const priorConcentration = values(owner.concentration?.effects);
  const castActivity = item.system.activities.get(ACTIONS.cast);
  const receipts = [];
  const created = [];
  let effect;
  async function place(p, index) {
    const source = sources.get(isProp(key) ? PROP_UUID : p.uuid);
    const opts = summonOptions(owner, item, def, source, policy.separateCosts ? {...plan, mode: p.mode} : plan, batch, level, policy);
    const state = opts.updates.flags[MODULE].campaignSummon;
    state.placement = {request: requestId, index};
    if (opts.duration) state.endsAt = time() + opts.duration;
    if (policy.immediateAttack) Object.assign(state, {castTurn: actorTurn(owner), firstStrike: {turn: turnId(), request: requestId}});
    const entry = await manager().createSummon(owner, source, time(), opts);
    created[index] = entry;
    if (!await spawnAt(entry.actor, entry, scene, p)) throw Error("Piazzamento interrotto.");
  }
  try {
    for (const payment of policy.separateCosts ? places.map(p => p.payment) : [plan.payment]) {
      const receipt = await pay(item, def, {...plan, payment});
      if (!receipt) throw Error("Risorsa esaurita. Nessuna evocazione creata.");
      receipts.push(receipt);
    }
    // CAT can prepare independent summons concurrently. Let every write in a wave
    // settle before refunding a failed cast, and keep the player's selection order.
    const concurrency = 4;
    for (let start = 0; start < places.length; start += concurrency) {
      const results = await Promise.allSettled(places.slice(start, start + concurrency).map((p, i) => place(p, start + i)));
      const failed = results.find(r => r.status === "rejected");
      if (failed) throw failed.reason;
    }
    if (policy.concentration) {
      effect = await owner.beginConcentrating(castActivity, {duration: {value: policy.concentration, units: "seconds"}, flags: {[MODULE]: {summonBatch: batch}}});
      if (!effect) throw Error("Impossibile iniziare la concentrazione.");
    }
    if (policy.groupInitiative) {
      const combats = values(game.combats).filter(c => (!c.scene || c.scene.id === scene.id)
        && values(c.combatants).some(member => member.actor?.uuid === owner.uuid && (!member.sceneId || member.sceneId === scene.id)));
      await groupInitiative(combats.find(c => c.active) ?? combats.find(c => c.started) ?? combats[0], batch);
    }
  } catch (error) {
    const partial = values(game.actors).filter(a => summonState(a)?.batch === batch || created.some(entry => entry.actor === a));
    const cleanup = [...partial.reverse().map(a => () => dismiss(a, {endConcentration: false})),
      ...(effect ? [() => owner.endConcentration(effect)] : []), ...receipts.reverse().map(id => () => refundResources(id))];
    for (const undo of cleanup) {
      try { await undo(); } catch (e) { console.error("Khuzoe | Ripristino evocazione", e); }
    }
    throw error;
  }
  // Only release the old companion/concentration once every new token has been placed.
  const replaced = previous.map(old => () => dismiss(old));
  if (effect) {
    const release=companion("concentration",{previous:priorConcentration.length,limit:Number(owner.system.attributes.concentration?.limit??1)});
    for (const old of priorConcentration.slice(0,release)) replaced.push(() => owner.endConcentration(old));
  }
  for (const remove of replaced) {
    try { await remove(); } catch (e) {
      console.error("Khuzoe | Sostituzione evocazione", e);
      khuzoeLog.warn("Evocazione piazzata. Verifica sulla scheda la rimozione dell’evocazione o concentrazione precedente.");
    }
  }
  if (castActivity.activation?.type === "action") {
    try { await markCasterAction(owner); } catch (e) { console.error("Khuzoe | Conteggio azione evocazione", e); }
  }
  return created.map(e => e.actor.uuid);
}

export async function concentrationEnded(effect) {
  const batch = effect.flags?.[MODULE]?.summonBatch;
  if (!batch) return;
  for (const actor of values(game.actors).filter(a => summonState(a)?.batch === batch && summonState(a).owner === effect.parent?.uuid)) {
    const state = summonState(actor);
    const end=legacy("summon.end",{kind:state.key??null,hostile:!!state.hostile});
    if (end==="keep") continue;
    if (end==="dismiss") { await dismiss(actor, {endConcentration: false}); continue; }
    const ownership = {default: 0, ...Object.fromEntries(Object.keys(actor.ownership ?? {}).filter(id => id !== "default").map(id => ["-=" + id, null]))};
    await actor.update({[`flags.${MODULE}.campaignSummon.hostile`]: true, ownership, "prototypeToken.disposition": -1});
    for (const scene of values(game.scenes)) {
      for (const t of values(scene.tokens).filter(t => t.actorId === actor.id)) await t.update({disposition: -1});
    }
  }
}

let socket, commandHandler;
const completed = new Map();
async function service({itemUuid, action, requestId, ...args}) {
  const user = game.users.get(this?.socketdata?.userId ?? game.user.id);
  const item = await fromUuid(itemUuid), def = summonDefinition(item);
  if (!user || !item?.actor || !def || item.flags?.cat?.automation?.source !== MODULE
    || (!user.isGM && !item.actor.testUserPermission(user, "OWNER"))) throw Error("Non puoi gestire questa evocazione.");
  if (typeof requestId !== "string" || !requestId || requestId.length > 100) throw Error("Richiesta non valida.");
  return withDocumentLock(item.actor, "campaign-summons", async () => {
    const id = [user.id, item.uuid, action, requestId].join("/");
    if (completed.has(id)) return completed.get(id);
    const result = action === "cast" ? await createBatch(item, def, args.plan, requestId, user)
      : await commandHandler(item, def, action, args, user);
    completed.set(id, result);
    if (completed.size > 2048) completed.delete(completed.keys().next().value);
    return result;
  });
}
export function setupSummonSocket(handler) {
  if (handler) commandHandler = handler;
  if (socket || !globalThis.socketlib) return;
  socket = socketlib.registerModule(MODULE);
  socket.register("campaignSummonAction", async function(data) {
    try { return {result: await service.call(this, data)}; }
    catch (error) { return {error: error.message}; }
  });
}
export async function sendSummon(item, action, args = {}) {
  const data = {itemUuid: item.uuid, action, requestId: foundry.utils.randomID(), ...args};
  setupSummonSocket();
  const executor = game.users.activeGM ?? values(game.users).find(u => u.active && item.actor.testUserPermission(u, "OWNER"));
  if (executor && executor.id !== game.user.id) {
    if (!socket) throw Error("Connessione all’utente che gestisce le evocazioni non disponibile.");
    const response = await socket.executeAsUser("campaignSummonAction", executor.id, data);
    if (response.error) throw Error(response.error);
    return response.result;
  }
  return service(data);
}
