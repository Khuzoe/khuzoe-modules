import {khuzoeLog} from "./diagnostics.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {executionId, trace, writeBalances} from "./automation-runtime.mjs";
import {withDocumentLock} from "./operation-locks.mjs";

let socket;
const receipts = new Map();
const reactionOwners = new Map();

export function spellPools(actor, minimum = 1) {
  return Object.entries(actor.system?.spells ?? {}).flatMap(([key, pool]) => {
    const level = key === "pact" ? Number(pool?.level) : Number(/^spell([1-9])$/.exec(key)?.[1]);
    return level >= minimum && pool?.value > 0
      ? [{key: key === "pact" ? key : String(level), level, available: Number(pool.value)}] : [];
  });
}

function prune() {
  const now = Date.now();
  for (const [id, receipt] of receipts) {
    if (now - receipt.created < 3_600_000) continue;
    receipts.delete(id);
    if (reactionOwners.get(receipt.actorUuid) === id) reactionOwners.delete(receipt.actorUuid);
  }
}

async function charge({actorUuid, itemUuid, slot, amount = 1, reaction = false, verdictTargetUuid, id, run}) {
  const actor = await fromUuid(actorUuid);
  if (!actor || !id || !Number.isInteger(amount) || amount < 1) return null;
  return withDocumentLock(actor, "resources", async () => {
    prune();
    if (receipts.has(id)) return receipts.get(id).returning ? null : id;
    const item = itemUuid ? await fromUuid(itemUuid) : null;
    if (itemUuid && item?.actor?.uuid !== actor.uuid) return null;
    const key = slot === "pact" ? "pact" : slot ? `spell${Number(slot)}` : null;
    const pool = key ? actor.system?.spells?.[key] : null;
    if (key && (!pool || Number(pool.value ?? 0) < amount)) return null;
    const uses = item?.system?.uses;
    const maximum = uses?.max === "@prof" ? actor.system?.attributes?.prof : Number(uses?.max);
    const remaining = uses ? Number(uses.value ?? (maximum - Number(uses.spent ?? 0))) : Infinity;
    if (item && !(remaining >= amount)) return null;
    if (reaction && toolkit().utils.actorUtils.hasUsedReaction(actor)) return null;
    const receipt = {actorUuid, itemUuid, key, amount, reaction, run: run || id, created: Date.now(), slotPaid: false, usePaid: false, reactionPaid: false};
    if (verdictTargetUuid && (key === "pact" ? Number(pool?.level) : Number(slot)) >= 4
      && Array.from(actor.items?.values?.() ?? []).some(feat => feat.flags?.["khuzoe-automations"]?.campaignFeature === "verdict"
        && feat.flags?.cat?.automation?.source === "khuzoe-automations" && !feat.disabled && !feat.isSuppressed)) {
      receipt.verdictTargetUuid = verdictTargetUuid;
    }
    receipts.set(id, receipt);
    try {
      if (reaction) {
        const policy = combatService().configSettings?.()?.enforceReactions;
        const tracked = policy && ["all", "displayOnly", actor.type].includes(policy) && typeof actor.getFlag === "function";
        const before = tracked ? Number((combatService().reactionCount?.(actor)??actor.getFlag("midi-qol", "actions")?.reactionsUsed) ?? 0) : 0;
        await combatService().setReactionUsed(actor);
        if (tracked && Number((combatService().reactionCount?.(actor)??actor.getFlag("midi-qol", "actions")?.reactionsUsed) ?? 0) <= before) {
          trace(receipt.run, "reazione", "rifiutata");
          receipt.returning = receipt.refunded = true;
          return null;
        }
        reactionOwners.set(actor.uuid, id); receipt.reactionPaid = true;
      }
      if (key) {
        if (!await writeBalances(actor, {[`system.spells.${key}.value`]: Number(pool.value) - amount},
          {local: true, key: receipt.run, event: "slot"})) {
          await refundReceipt(id, actor, item);
          return null;
        }
        receipt.slotPaid = true;
      }
      if (item) {
        if (!await writeBalances(item, {"system.uses.spent": Number(uses.spent ?? 0) + amount},
          {local: true, key: receipt.run, event: "usi"})) {
          await refundReceipt(id, actor, item);
          return null;
        }
        receipt.usePaid = true;
      }
      return id;
    } catch (error) {
      await refundReceipt(id, actor, item);
      throw error;
    }
  });
}

async function refundReceipt(id, actor, item) {
  const receipt = receipts.get(id);
  if (!receipt || receipt.refunded || receipt.committed) return;
  receipt.returning = true;
  if (receipt.slotPaid) {
    const pool = actor.system.spells[receipt.key];
    receipt.slotPaid = !await writeBalances(actor, {[`system.spells.${receipt.key}.value`]:
      Math.min(Number(pool.max ?? Infinity), Number(pool.value) + receipt.amount)}, {local: true, key: receipt.run, event: "rimborso slot"});
  }
  if (receipt.usePaid && item) {
    receipt.usePaid = !await writeBalances(item, {"system.uses.spent": Math.max(0, Number(item.system.uses.spent) - receipt.amount)},
      {local: true, key: receipt.run, event: "rimborso usi"});
  }
  if (receipt.reactionPaid && reactionOwners.get(actor.uuid) === id) {
    await combatService().removeReactionUsed(actor, true);
    reactionOwners.delete(actor.uuid); receipt.reactionPaid = false;
  }
  receipt.refunded = !receipt.slotPaid && !receipt.usePaid;
  if (!receipt.refunded) khuzoeLog.warn("Khuzoe · Rimborso incompleto. Verifica le risorse sulla scheda.");
  return receipt.refunded;
}

async function commit({id}) {
  const receipt = receipts.get(id);
  if (!receipt || receipt.returning || receipt.committed) return;
  receipt.committed = true;
  if (reactionOwners.get(receipt.actorUuid) === id) reactionOwners.delete(receipt.actorUuid);
  trace(receipt.run, "spesa", "conclusa");
}

async function refund({id}) {
  const receipt = receipts.get(id);
  if (!receipt) return;
  const actor = await fromUuid(receipt.actorUuid);
  if (!actor) return;
  const item = receipt.itemUuid ? await fromUuid(receipt.itemUuid) : null;
  return withDocumentLock(actor, "resources", () => refundReceipt(id, actor, item));
}

async function recoverUse({actorUuid, itemUuid, id}) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  return withDocumentLock(actor, "resources", async () => {
    prune();
    const key = `recover:${id}`;
    if (receipts.has(key)) return;
    const item = await fromUuid(itemUuid);
    if (item?.actor?.uuid !== actor.uuid) return;
    const spent = Number(item.system?.uses?.spent ?? 0);
    if (spent > 0 && !await writeBalances(item, {"system.uses.spent": spent - 1}, {local: true, key})) return;
    receipts.set(key, {actorUuid, created: Date.now(), refunded: true});
  });
}

async function drainSlots({actorUuid, amount, id}) {
  if (!id || !Number.isInteger(amount) || amount < 1 || amount > 4) return null;
  const actor = await fromUuid(actorUuid);
  if (!actor) return null;
  return withDocumentLock(actor, "resources", async () => {
    prune();
    const payment = receipts.get(id);
    if (!payment?.slotPaid || payment.returning || payment.committed || payment.verdictTargetUuid !== actorUuid) return null;
    if (payment.lost) return payment.lost;
    const pools = spellPools(actor).sort((a, b) => a.level - b.level || Number(a.key === "pact") - Number(b.key === "pact"));
    const updates = {};
    const lost = [];
    let remaining = amount;
    for (const pool of pools) {
      if (!remaining) break;
      const count = Math.min(remaining, pool.available);
      const slot = pool.key === "pact" ? "pact" : `spell${pool.level}`;
      updates[`system.spells.${slot}.value`] = pool.available - count;
      lost.push({level: pool.level, pact: pool.key === "pact", count});
      remaining -= count;
    }
    if (lost.length && !await writeBalances(actor, updates, {local: true, key: id, event: "sottrazione slot"})) return null;
    payment.lost = lost;
    return lost;
  });
}

function setup() {
  if (socket || !globalThis.socketlib) return;
  socket = socketlib.registerModule("khuzoe-automations");
  socket.register("khuzoeChargeResources", charge);
  socket.register("khuzoeRefundResources", refund);
  socket.register("khuzoeCommitResources", commit);
  socket.register("khuzoeRecoverResourceUse", recoverUse);
  socket.register("khuzoeVerdictDrainSlots", drainSlots);
}

async function dispatch(action, payload) {
  setup();
  const gm = toolkit().utils.queryUtils?.gmUser?.() ?? game.users?.activeGM;
  if (gm?.id && gm.id !== game.user.id && socket) return socket.executeAsUser(action, gm.id, payload);
  if (!game.user.isGM && gm && !socket) throw new Error("Connessione al GM non disponibile per riservare le risorse.");
  if (action === "khuzoeChargeResources") return charge(payload);
  if (action === "khuzoeRecoverResourceUse") return recoverUse(payload);
  if (action === "khuzoeVerdictDrainSlots") return drainSlots(payload);
  if (action === "khuzoeCommitResources") return commit(payload);
  return refund(payload);
}

export function reserveResources(actor, {item, slot, amount = 1, reaction = false, verdictTargetUuid, workflow} = {}) {
  const id = globalThis.crypto?.randomUUID?.() ?? `${game.user.id}-${Date.now()}-${Math.random()}`;
  return dispatch("khuzoeChargeResources", {id, run: executionId(workflow), actorUuid: actor.uuid, itemUuid: item?.uuid, slot, amount, reaction, verdictTargetUuid});
}

export function commitResources(receipt) {
  if (receipt) return dispatch("khuzoeCommitResources", {id: receipt});
}

export function refundResources(receipt) {
  if (receipt) return dispatch("khuzoeRefundResources", {id: receipt});
}

export function recoverResourceUse(actor, item, id) {
  return dispatch("khuzoeRecoverResourceUse", {actorUuid: actor.uuid, itemUuid: item.uuid, id});
}

export function drainVerdictSlots(actor, amount, receipt) {
  return dispatch("khuzoeVerdictDrainSlots", {actorUuid: actor.uuid, amount, id: receipt});
}

globalThis.Hooks?.once?.("socketlib.ready", setup);
