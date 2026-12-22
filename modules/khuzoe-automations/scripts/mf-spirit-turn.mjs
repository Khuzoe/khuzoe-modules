import {nativeCombat} from "./runtime/combat-provider.mjs";
import {primary, scope, values} from "./runtime/provider.mjs";
import {NPC_IDS} from "./homebrew-npcs.mjs";
import {byName, named} from "./mf-npc-attacks.mjs";
import {plans as npc} from "./blocks/npc.mjs";
import {decide} from "./blocks/form-events.mjs";
const initiativeMode=decide("spirit.data").initiative;

const pendingSpawn = new WeakMap(), jobs = new WeakMap();
let registered = false;
const enabled = () => nativeCombat() && primary();
const regular = c => c?.flags?.[scope]?.extraRound == null;
function marker(actor) {
  const flags = actor?.flags?.[scope], summon = flags?.summonedByKhuzoe;
  return summon?.initiative === initiativeMode && typeof summon.ownerUuid === "string" &&
    typeof summon.source === "string" && summon.source &&
    summon.ownerUuid === flags.npcSummonerUuid ? summon : null;
}

// Keep other combatants' initiatives and relative order, including exact ties.
// In a tie, follow the group. Never advance the combat or rewrite its turn.
function following(score, rows, follower) {
  if (!Number.isFinite(score)) return null;
  const scores=rows.filter(row=>row!==follower&&Number.isFinite(row.initiative)).map(row=>row.initiative);
  const lower=decide("spirit.order",{leader:score,scores});
  return npc.runSync("npc.follow",{leader:score,lower});
}

function live(combat, scene) {
  return enabled() && scene && game.combats.get(combat.id) === combat &&
    game.scenes.get(scene.id) === scene && combat.scene === scene;
}

async function sync(combat) {
  const scene = combat.scene;
  if (!live(combat, scene)) return;
  const rows = values(combat.combatants);
  const adds = [], updates = [], seen = new Set();
  for (const token of scene.tokens.values()) {
    if (!token.actorLink || token.parent !== scene) continue;
    const actor = game.actors.get(token.actorId), summon = marker(actor);
    if (!summon || actor !== token.actor || seen.has(actor))continue;
    if(!decide("spirit.follower",{npc:actor.type==="npc",dead:!!actor.statuses?.has("dead"),
      hp:Number(actor.system?.attributes?.hp?.value)||0,aura:!!byName(actor,NPC_IDS.spiritAura),
      burst:!!byName(actor,NPC_IDS.spiritExplosion)}))continue;
    const owners = rows.filter(c => regular(c) && (!c.sceneId || c.sceneId === scene.id) &&
      c.actor?.uuid === summon.ownerUuid && scene.tokens.get(c.tokenId)?.actor === c.actor);
    if (owners.length !== 1) continue;
    const [owner] = owners;
    const item = owner.actor.items.get(summon.source.split(".").at(-1));
    if (!item || item.uuid !== summon.source || item.flags?.[scope]?.manualOnly ||
        !decide("spirit.leader",{summon:named(item,NPC_IDS.nanissSummon),aura:!!byName(owner.actor,NPC_IDS.nanissAura)}))continue;
    const matches = rows.filter(c => regular(c) && (c.actorId === actor.id ||
      (!c.sceneId || c.sceneId === scene.id) && c.tokenId === token.id));
    const [existing] = matches;
    if (matches.length > 1 || existing && (existing.sceneId && existing.sceneId !== scene.id ||
        existing.tokenId !== token.id || existing.actor !== actor || existing.defeated)) continue;
    seen.add(actor);
    if (!existing && pendingSpawn.get(token) === combat) continue;
    const initiative = following(owner.initiative, rows, existing);
    if (Number.isFinite(owner.initiative) && initiative === null) continue;
    if (!existing) adds.push({tokenId:token.id, sceneId:scene.id, actorId:actor.id,
      hidden:Boolean(token.hidden || owner.hidden), initiative});
    else if (existing.initiative !== initiative) updates.push({_id:existing.id, initiative});
  }
  // Only one write per pass. Re-read all documents after an asynchronous insert.
  if (adds.length) {
    await combat.createEmbeddedDocuments("Combatant", adds);
    if (updates.length) jobs.get(combat).dirty = true;
  } else if (updates.length) {
    await combat.updateEmbeddedDocuments("Combatant", updates, {khuzoeSpiritSync:true});
  }
}

function schedule(combat) {
  if (!combat || !enabled()) return;
  const current = jobs.get(combat);
  if (current) { current.dirty = true; return; }
  const job = {dirty:true};
  jobs.set(combat, job);
  return Promise.resolve().then(async () => {
    try {
      while (job.dirty) { job.dirty = false; await sync(combat); }
    } catch (e) {
      console.warn("Khuzoe | Iniziativa dello Spirito Elementale Fatato", e);
    } finally { jobs.delete(combat); }
  });
}

export function registerSpiritTurns() {
  if (registered) return;
  registered = true;
  // runtime/scene.mjs owns the immediate insert between createToken and
  // createCombatant. An initiative roll in that interval must not race it.
  Hooks.on("createToken", (t, options) => {
    if (enabled() && options?.cat?.summonCreate && game.combat?.scene === t.parent && marker(t.actor))
      pendingSpawn.set(t, game.combat);
  });
  const changed = c => {
    if (!enabled() || !regular(c)) return;
    if (marker(c.actor)) pendingSpawn.delete(c.parent.scene?.tokens.get(c.tokenId));
    else if (!byName(c.actor, NPC_IDS.nanissSummon)) return;
    return schedule(c.parent);
  };
  Hooks.on("createCombatant", changed);
  Hooks.on("updateCombatant", (c, delta, options) => {
    if (!options?.khuzoeSpiritSync && Object.hasOwn(delta, "initiative")) return changed(c);
  });
  Hooks.on("createCombat", c => { if (c.combatants.size) return schedule(c); });
  Hooks.on("combatStart", schedule);
}
