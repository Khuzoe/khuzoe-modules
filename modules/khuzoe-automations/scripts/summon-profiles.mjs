import {legacy} from "./blocks/legacy-classes.mjs";
import {companion} from "./blocks/companions.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {appliedRules} from "./editions.mjs";
import {artificerLevel} from "./armorer.mjs";
export {spellPools} from "./resource-transactions.mjs";

export function canReturnWithNythera(owner) {
  return legacy("return.allowed",{dead:!!owner?.statuses?.has?.("dead"),failures:Number(owner?.system?.attributes?.death?.failure??0)});
}

export const MODULE = "khuzoe-automations";
export const VERSION = "0.28.20";
export const CANNON_SIZE = 0.5;
export const PROP_UUID = "Compendium.khuzoe-automations.KhuzoeSummons2014.Actor.KhzSummonProp001";
export const ACTIONS = {cast: "KhzSummonCast001", config: "KhzSummonEdit001", command: "KhzSummonCtrl001"};
export const modes = {flame: "Lanciafiamme", ballista: "Ballista di Forza", lightning: "Cannone Folgorante", protector: "Protettore"};
export const moods = {fuming: "Furioso", mirthful: "Gioioso", tricksy: "Ingannatore"};
export const artwork = {
  hand: "icons/magic/lightning/fist-unarmed-strike-blue.webp", flame: "icons/skills/ranged/cannon-barrel-firing-orange.webp",
  ballista: "icons/weapons/artillery/ballista-wood-green.webp", lightning: "icons/weapons/artillery/cannon-energy-plasma.webp",
  protector: "icons/weapons/artillery/cannon-engraved-gold.webp"
};
const rows = [
  ["cannon", "Create Eldritch Cannon", "create-eldritch-cannon", "KhzArtCannon0001", "feat", "2014", 0, "Crea le torrette, scegli il cannone e comandale dalla scena."],
  ["hand", "Mano Tonante", "mano-tonante", "KhzThunderHand01", "feat", "2024", 0, "Spendi cinque Cariche Tonanti per evocare la Mano per un minuto."],
  ["nythera", "Nythera, torna!", "nythera-torna", "KhzCallNythera01", "feat", "2024", 0, "Evoca Nythera una volta per riposo lungo e collegala al tuo turno."],
  ["spirit", "Summon Fey", "summon-fey", "KhzSummonFey0001", "spell", "2014", 3, "Evoca uno spirito fatato e scegli il suo temperamento."],
  ["fey", "Conjure Fey", "conjure-fey", "KhzConjureFey001", "spell", "2014", 6, "Evoca una creatura. Se perdi la concentrazione diventa ostile fino alla scadenza."],
  ["woodland", "Conjure Woodland Beings", "conjure-woodland-beings", "KhzWoodlandFey01", "spell", "2014", 4, "Evoca un gruppo di fate e tira una sola iniziativa per il gruppo."]
];
export const SUMMONS = rows.map(([key, name, identifier, id, type, rules, level, notes]) => ({
  key, name, identifier, id, type, rules, level, notes, version: VERSION, source: MODULE,
  uuid: `Compendium.${MODULE}.${type === "spell" ? "KhuzoeSpells2014" : "KhuzoeClassFeatures2014"}.Item.${id}`
}));
export const values = collection => Array.from(collection?.contents ?? collection?.values?.() ?? Object.values(collection ?? {}));
export const slug = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const isProp = key => key === "hand" || key === "cannon";
export const summonState = actor => actor?.flags?.[MODULE]?.campaignSummon;
export const settings = item => item?.flags?.[MODULE]?.summonConfig ?? {};
export function feature(actor, ...names) {
  const keys = names.map(slug);
  return values(actor?.items).find(i => keys.includes(slug(i.system?.identifier)) || keys.includes(slug(i.name)));
}

export function summonDefinition(item) {
  const keys = [slug(item?.system?.identifier), slug(item?.name)];
  if (keys.includes("eldritch-cannon") || keys.includes("cannone-mistico")) keys.push("create-eldritch-cannon");
  return SUMMONS.find(d => d.type === item?.type && keys.includes(d.identifier)
    && (d.type !== "spell" || appliedRules(item) === "2014"
      || (d.key === "woodland" && /eight fey|otto creature fatate/i.test(item.system?.description?.value ?? ""))
      || (d.key === "fey" && /becomes hostile|diventa ostile/i.test(item.system?.description?.value ?? ""))
      || (d.key === "spirit" && /fuming|mirthful|tricksy/i.test(item.system?.description?.value ?? ""))));
}

export async function applySummonAlias(item, def, apply) {
  if (!SUMMONS.includes(def)) return apply();
  const original = {"system.identifier": item.system.identifier ?? "", "system.source.rules": item.system.source?.rules ?? "2014"};
  if (original["system.identifier"] === def.identifier && original["system.source.rules"] === def.rules) return apply();
  await updateDocumentSafely(item, {"system.identifier": def.identifier, "system.source.rules": def.rules});
  try {
    const result = await apply();
    if (item.flags?.cat?.automation?.source !== MODULE || item.flags.cat.automation.version !== VERSION) throw Error("Applicazione dell’evocazione non completata.");
    return result;
  } catch (e) { await updateDocumentSafely(item, original); throw e; }
}

export function prepareSummonUpdate(item, changes) {
  const def = SUMMONS.find(d => d.identifier === changes.system?.identifier && d.type === item.type);
  if (!def || changes.flags?.cat?.automation?.source !== MODULE) return;
  const old = item.toObject?.() ?? item;
  changes.flags[MODULE] = {...changes.flags[MODULE], ...old.flags?.[MODULE]};
  changes.name = item.name;
  if (item.img) changes.img = item.img;
  for (const field of ["description", "method", "prepared", "preparation", "materials", "sourceClass"]) {
    if (old.system[field] !== undefined) changes.system[field] = structuredClone(old.system[field]);
  }
  const {recovery}=batchProfile(item.actor,def.key);
  if (recovery) {
    changes.system.uses = {max: String(recovery.max),
      spent: Number(old.system.uses?.spent ?? 0), recovery: [{period: recovery.period, type: "recoverAll"}]};
  } else if (old.system.uses) changes.system.uses = structuredClone(old.system.uses);
}

const turretFacts=actor=>({
  redundant:!!feature(actor,"Sistema Elettrico Ridondante"),
  fortified:!!feature(actor,"Fortified Position","Posizione Fortificata"),
  accelerator:!!feature(actor,"Accelleratore di Protoni","Acceleratore di Protoni")
});
export const batchProfile=(actor,kind,maximum=null)=>companion("batch",{kind,maximum,...(kind==="cannon"?turretFacts(actor):{})});
const turret=actor=>companion("turret",turretFacts(actor));
export const cannonFreeMax = actor => turret(actor).free;
export const cannonsPerAction = actor => turret(actor).perAction;
export const cannonModes = actor => turret(actor).modes;
export function cannonPool(actor, fallback) {
  return values(actor.items).find(i => slug(i.name) === "create-eldritch-cannon") ?? feature(actor, "create-eldritch-cannon", "eldritch-cannon") ?? fallback;
}
export const thunderPool = actor => feature(actor, "Cariche Tonanti");
export const remaining = item => Math.max(0, Number(item?.system?.uses?.value ?? (Number(item?.system?.uses?.max || 0) - Number(item?.system?.uses?.spent ?? 0))));
export function woodlandMaximum(level, base) {
  return legacy("summon.count",{level:Number(level)||0,base:Number.isFinite(base)?base:0});
}
export function cannonStats(actor) {
  const level = artificerLevel(actor) || Number(actor.system?.details?.level ?? 1);
  const armor = Boolean(feature(actor, "Corazza Rinforzata"));
  const prof = Number(actor.system?.attributes?.prof ?? 2);
  return legacy("turret.stats",{level,armored:armor,prof,total:Number(actor.system?.details?.level||level),
    accelerator:!!feature(actor,"Accelleratore di Protoni","Acceleratore di Protoni"),
    explosive:!!feature(actor,"Explosive Cannon"),fast:!!feature(actor,"Modulo Celerità")});
}
export function associations(item, key) {
  return (settings(item).actors ?? []).filter(a => a?.uuid && (key == null || !a.mode || a.mode === key));
}
export function propImage(item, variant) {
  return settings(item).images?.[variant] || artwork[variant] || artwork.flame;
}
