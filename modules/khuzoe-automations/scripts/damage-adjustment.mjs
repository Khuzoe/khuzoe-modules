import {khuzoeLog} from "./diagnostics.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {executionId, trace} from "./automation-runtime.mjs";

/** Keep both Midi's damage detail and the prediction read by later CAT reactions consistent. */
export function appliedDamageAmount(ditem) {
  if (!Array.isArray(ditem?.damageDetail)) return Math.max(0, Number(ditem?.hpDamage ?? 0) + Number(ditem?.tempDamage ?? 0));
  return Math.max(0, Math.floor(ditem.damageDetail.reduce((sum, part) =>
    ["healing", "temphp", "midi-none", "vitality", "maximum"].includes(part.type) ? sum : sum + Number(part.value ?? 0), 0)));
}

export function adjustAppliedDamage(ditem, amount, options = {}) {
  // CAT 0.0.7 caps a reduction at hpDamage, which is already capped at the
  // victim's remaining HP. That loses overkill damage (and breaks Death Ward).
  if (Array.isArray(ditem.damageDetail) && combatService()?.modifyDamageBy && options.multiplier !== "auto") {
    const type = options.type ?? "none";
    const value = amount < 0 && type !== "healing" ? Math.max(amount, -appliedDamageAmount(ditem)) : amount;
    combatService().modifyDamageBy({damageItem: ditem, value, type, multiplier: options.multiplier ?? 1});
    (ditem.rawDamageDetail ??= []).push({value, type});
  } else toolkit().utils.workflowUtils.modifyDamageAppliedFlat(ditem, amount, options);
  if (!Number.isFinite(ditem.oldHP) || !Number.isFinite(ditem.oldTempHP) || !Array.isArray(ditem.damageDetail)) return;
  const excluded = new Set(["temphp", "midi-none", "vitality", "maximum"]);
  const components = ditem.damageDetail.filter(part => !excluded.has(part.type));
  const damageTotal = Math.max(0, components.filter(part => part.type !== "healing").reduce((sum, part) => sum + Number(part.value ?? 0), 0));
  const healing = components.filter(part => part.type === "healing").reduce((sum, part) => sum + Number(part.value ?? 0), 0);
  const damage = Math.floor(damageTotal) + Math.ceil(healing);
  // The native flow sends this amount to D&D5e hooks and the GM for the HP
  // update. Preserve predict()'s whole points even for half damage on a save.
  ditem.totalDamage = ditem.before && combatService()?.source === "khuzoe" ? Math.floor(damageTotal) : damageTotal;
  ditem.healingAdjustedTotalDamage = damage;
  const tempDamage = damage > 0 ? Math.min(ditem.oldTempHP, damage) : 0;
  const actor = ditem.actor ?? (ditem.actorUuid ? globalThis.fromUuidSync?.(ditem.actorUuid, {strict: false}) : null);
  const hp = actor?.system?.attributes?.hp;
  const maximum = Number(ditem.maxHP ?? (Number.isFinite(hp?.damage) ? ditem.oldHP + hp.damage : hp?.max) ?? Infinity);
  const hpDamage = Math.max(ditem.oldHP - maximum, Math.min(ditem.oldHP, damage - tempDamage));
  const grantedTemp = Math.max(0, ...ditem.damageDetail.filter(part => part.type === "temphp").map(part => Math.abs(Number(part.value ?? 0))));
  ditem.hpDamage = hpDamage;
  ditem.newTempHP = Math.max(grantedTemp, ditem.oldTempHP - tempDamage);
  ditem.tempDamage = ditem.oldTempHP - ditem.newTempHP;
  ditem.newHP = ditem.oldHP - hpDamage;
}

const damageEntries = value => Array.isArray(value) ? value : value ? Array.from(value.values?.() ?? Object.values(value)) : [];
// Midi replaces damageList between combinedDamage and otherDamage. Retain the
// actual entries (including later reductions) until this workflow is collected.
const phases = new WeakMap();
const previewWarnings = new WeakSet();
const pending = new Map();
const receipts = new WeakMap();

// Only the client which produced this phase owns its callbacks. Midi 14 carries
// calcDamageOptions through the GM card and the normal "calc" actor update.
function trackManual(target, entry) {
  if (receipts.has(entry)) return receipts.get(entry);
  if (!entry?.calcDamageOptions || !target?.actor?.uuid || entry.isHit === false || entry.wasHit === false
    || !(entry.hpDamage > 0 || entry.tempDamage > 0) || !Number.isFinite(entry.newHP)) return;
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) return;
  const receipt = {id, actor: target.actor.uuid, entry, callbacks: new Map(), expires: Date.now() + 300000};
  receipts.set(entry, receipt);
  entry.calcDamageOptions.khuzoeReceipt = id;
  if (pending.size >= 128) pending.delete(pending.keys().next().value);
  pending.set(id, receipt);
  setTimeout(() => pending.delete(id), 300000).unref?.();
  return receipt;
}

async function deliver(receipt, name) {
  const callback = receipt.callbacks.get(name);
  if (!callback) return;
  receipt.callbacks.set(name, null);
  try { await callback(); }
  catch (error) {
    console.error("Khuzoe | Risoluzione dei danni manuali", error);
    khuzoeLog.error("Verifica l’effetto collegato al danno manuale.");
  }
}

export async function confirmManualDamage(actor, updates, options) {
  const receipt = pending.get(options?.khuzoeReceipt);
  if (!receipt || receipt.actor !== actor.uuid || receipt.expires < Date.now()) return;
  const hp = actor.system?.attributes?.hp, entry = receipt.entry;
  const changes = updates?.system?.attributes?.hp;
  if (changes?.value == null && changes?.temp == null && updates?.["system.attributes.hp.value"] == null
    && updates?.["system.attributes.hp.temp"] == null) return;
  if (hp?.value !== entry.newHP || (entry.newTempHP != null && (hp?.temp ?? 0) !== entry.newTempHP)) return;
  pending.delete(receipt.id);
  receipt.confirmed = true;
  for (const name of receipt.callbacks.keys()) await deliver(receipt, name);
}

export async function whenDamageApplied(workflow, token, name, apply, onlyEntry) {
  const target = token?.document ?? token;
  if (!workflow || workflow.aborted || !target?.actor) return;
  if (automaticDamage(workflow, target.actor)) return apply(workflow);
  const items = onlyEntry ? [onlyEntry] : targetEntries(workflow, target);
  let tracked = false;
  for (const entry of items) {
    const receipt = receipts.get(entry) ?? pending.get(entry.calcDamageOptions?.khuzoeReceipt);
    if (!receipt || receipt.actor !== target.actor.uuid || (!receipt.confirmed && !pending.has(receipt.id))) continue;
    tracked = true;
    if (receipt.callbacks.has(name)) continue;
    receipt.callbacks.set(name, () => {
      if (workflow.aborted) return;
      trace(executionId(workflow), name, "danno confermato", {before: entry.oldHP, after: entry.newHP});
      return apply({targets: [target], damageList: [entry], forceApply: true, phaseId: receipt.id});
    });
    if (receipt.confirmed) await deliver(receipt, name);
  }
  if (!previewWarnings.has(workflow)) {
    previewWarnings.add(workflow);
    trace(executionId(workflow), name, tracked ? "in attesa dei PF" : "carta non collegata");
    khuzoeLog.warn(tracked
      ? "Khuzoe · Per 5 minuti gli effetti attendono i PF calcolati da Midi. Con importi modificati verifica gli effetti a mano."
      : "Khuzoe · Carta non collegata. Gestisci gli effetti dopo aver applicato i danni.");
  }
}

export function rememberDamagePhase(token, {workflow, damageItem} = {}) {
  if (!workflow || !damageItem) return;
  if (!automaticDamage(workflow, (token?.document ?? token)?.actor)) trackManual(token?.document ?? token, damageItem);
  if (!damageItem.damageSelector) return;
  const uuid = (token?.document ?? token)?.uuid;
  if (!uuid) return;
  if (!phases.has(workflow)) phases.set(workflow, new Map());
  phases.get(workflow).set(uuid + ":" + damageItem.damageSelector, damageItem);
}

export function damageTarget(workflow, entry) {
  const targets = damageEntries(workflow?.targets).map(t => t.document ?? t);
  const uuid = entry.tokenUuid || entry.targetUuid;
  if (uuid) return targets.find(t => t.uuid === uuid);
  if (entry.tokenId) return targets.find(t => t.id === entry.tokenId);
  const matches = targets.filter(t => entry.actorUuid ? t.actor?.uuid === entry.actorUuid
    : entry.actorId && t.actor?.id === entry.actorId);
  if (matches.length === 1) return matches[0];
}

export function automaticDamage(workflow, actor) {
  if (!workflow || workflow.aborted) return false;
  const mode = combatService()?.configSettings?.()?.autoApplyDamage;
  return mode == null || workflow.forceApply === true || (String(mode).includes("yes")
    && (mode !== "yesCardNPC" || actor?.type !== "character"));
}

function targetEntries(workflow, target) {
  const context = workflow.targets?.size || workflow.targets?.length ? workflow : {targets: [target]};
  const entries = new Map();
  for (const entry of [...(phases.get(workflow)?.values() ?? []), ...damageEntries(workflow.damageList)]) {
    // The usual case is a token UUID. Only fall back to resolving ambiguous
    // actor IDs against the entire target set for legacy entries.
    const uuid = entry.tokenUuid || entry.targetUuid;
    if (uuid ? uuid !== target.uuid : entry.tokenId ? entry.tokenId !== target.id : damageTarget(context, entry) !== target) continue;
    if (entry.isHit === false || entry.wasHit === false) continue;
    entries.set(entry.damageSelector ?? "combinedDamage", entry);
  }
  return [...entries.values()];
}

export function damageForTarget(workflow, token) {
  const target = token?.document ?? token;
  if (!target || !automaticDamage(workflow, target.actor)) return [];
  const result = targetEntries(workflow, target);
  const last = result.at(-1), hp = target.actor?.system?.attributes?.hp;
  // A preUpdate hook may have cancelled even an automatic application.
  if (hp && Number.isFinite(last?.oldHP) && Number.isFinite(last.newHP) && last.newHP !== last.oldHP
    && hp.value === last.oldHP && result.length === 1) return [];
  if (hp && last?.tempDamage > 0 && last.oldTempHP != null && hp.temp === last.oldTempHP && !last.hpDamage) return [];
  return result;
}

/** Damage after resistance and reductions, distinct from the capped loss of HP. */
export function damageDealt(workflow, target, type) {
  return damageForTarget(workflow, target).reduce((sum, entry) => sum + effectiveDamage(entry, type), 0);
}

function effectiveDamage(entry, type) {
  const details = entry.damageDetail ?? entry.damageDetails?.combinedDamage;
  if (!details) return type ? 0 : Math.max(0, Number(entry.hpDamage ?? 0) + Number(entry.tempDamage ?? 0));
  const selectedTypes = type ? new Set(Array.isArray(type) ? type : [type]) : null;
  const nonDamage = new Set(["healing", "temphp", "vitality", "maximum", "none", "midi-none"]);
  const typed = damageEntries(details).reduce((sum, part) => sum + ((selectedTypes ? selectedTypes.has(part.type) : !nonDamage.has(part.type)) ? Math.max(0, Number(part.value ?? part.damage) || 0) : 0), 0);
  const genericReduction = damageEntries(details).reduce((sum, part) =>
    sum + (["none", "midi-none"].includes(part.type) ? Math.min(0, Number(part.value ?? part.damage) || 0) : 0), 0);
  // Losing the target's last HP does not cap the damage dealt by the spell.
  // Use the effective damage breakdown, not HP subtraction (capped at zero).
  return Math.max(0, Math.floor(typed + genericReduction));
}
