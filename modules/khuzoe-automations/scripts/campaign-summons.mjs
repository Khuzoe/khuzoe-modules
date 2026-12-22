import {legacy} from "./blocks/legacy-classes.mjs";
import {companion} from "./blocks/companions.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {listen as onCombat} from "./runtime/combat-provider.mjs";
import {intrinsic} from "./engine/programs.mjs";
import {effectiveMaximum} from "./automation-runtime.mjs";
import {isCombatExecutor} from "./combat-events.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {ACTIONS, canReturnWithNythera, MODULE, SUMMONS, summonDefinition, summonState, values} from "./summon-profiles.mjs";
import {configureSummon, planSummon, summonDialog} from "./summon-dialog.mjs";
import {concentrationEnded, dismiss, groupInitiative, resizeExistingCannons, sendSummon, setupSummonSocket, summonsOf, summonToken, woodlandTokens} from "./summon-service.mjs";
import {controlSummon, manageSummons} from "./summon-commands.mjs";
import {SummonPlacementPreview} from "./summon-placement.mjs";
import {linkedBallistaAttackData} from "./summon-models.mjs";
import {withDocumentLock} from "./operation-locks.mjs";

const warn = e => { console.error("Khuzoe Automations | Evocazione", e); khuzoeLog.warn(e.message ?? String(e)); };
const running = new Set();
async function placeFromSheet(item, def, requestId) {
  const preview = new SummonPlacementPreview(canvas.scene, item.uuid, requestId);
  try {
    const activeCount = companion("batch",{kind:def.key}).replacePrevious ? summonsOf(item.actor,def.key).length : 0;
    const plan = await planSummon(item, def, activeCount, preview);
    if (!plan) return;
    const created = await sendSummon(item, "cast", {plan, requestId});
    if (created?.length) preview.finish();
    return created;
  } finally { if (!preview.finished) preview.clear(); }
}
async function use(item, def, action) {
  const key = item.uuid + "/" + action;
  if (running.has(key)) return;
  running.add(key);
  try {
    if (action === "config") return await configureSummon(item, def);
    if (action === "command") return await manageSummons(item, def);
    const requestId = foundry.utils.randomID();
    const created = await placeFromSheet(item, def, requestId);
    if (created?.length) {
      khuzoeLog.info(`${item.name} · ${created.length === 1 ? "token piazzato" : created.length + " token piazzati"}.`);
      if (companion("batch",{kind:def.key}).immediateAttack) await manageSummons(item, def, {readyHand: created[0], castRequest: requestId});
    }
  } finally { running.delete(key); }
}

// Intercept only our explicit activities before native / Midi consumption. The GM
// commits the entire group and its actual payment once, after the last placement.
const actionsById = new Map(Object.entries(ACTIONS).map(([name, id]) => [id, name]));
export function interceptSummon(activity, usage = {}) {
  if (usage.khuzoeInternalActivity || [usage.workflow?.workflowOptions, usage.midiOptions?.workflowOptions].some(o => o?.khuzoeInternalActivity || o?.khuzoeSummonRoll)) return;
  const candidate = activity?.item;
  const actor = candidate?.actor;
  if (!actor) return;
  const item = actor.items?.get?.(candidate.id) ?? candidate;
  if (item.flags?.[MODULE]?.summonedPower && summonState(actor)) {
    const state = summonState(actor);
    void (async () => {
      const source = await fromUuid(state.item);
      if (source && (source.isOwner || game.user.isGM)) await manageSummons(source, summonDefinition(source), {direct: actor, directPower: item.flags[MODULE].summonedPower});
    })().catch(warn);
    return false;
  }
  if (item.flags?.cat?.automation?.source !== MODULE) return;
  const def = summonDefinition(item);
  if (!def) return;
  const activityId = activity.id ?? activity._id;
  const action = intrinsic(def.identifier, () => Object.keys(ACTIONS).find(k => ACTIONS[k] === activityId),
    () => actionsById.get(activityId), def.rules, def.type);
  if (action) {
    if (actor.isOwner || game.user.isGM) void use(item, def, action).catch(warn);
    return false;
  }
}

async function manageHP(actor, change) {
  const s = summonState(actor);
  if (s?.key === "cannon" && change.flags?.[MODULE]?.campaignSummon?.destroyed) { await dismiss(actor); return; }
  if (!s || change.system?.attributes?.hp?.value === undefined) return;
  const hp = Number(actor.system.attributes.hp.value);
  const event=legacy("summon.health",{kind:s.key??null,hp,disabled:!!s.disabledAtZero,repairable:!!s.repairable});
  if(event==="dismiss")await dismiss(actor);
  else if(event!=="keep")await actor.update({[`flags.${MODULE}.campaignSummon.disabledAtZero`]:event==="disable"});
}
async function finishSummonDamage(w) {
  if (!w || w.aborted) return;
  for (const target of values(w.targets)) {
    const actor=target.actor, state=summonState(actor);
    if(!state || !actor.system?.attributes?.hp) continue;
    const health=actor.system.attributes.hp;
    const formula=companion("repair",{kind:state.key??null,spell:w.item?.system?.identifier??null,
      healing:w.activity?.type==="heal",hp:health.value,maximum:effectiveMaximum(health)});
    if(!formula)continue;
    const roll = await new Roll(formula).evaluate();
    await roll.toMessage({flavor: "Mending · Torretta", speaker: ChatMessage.getSpeaker({actor})});
    const hp=actor.system.attributes.hp;
    await updateDocumentSafely(actor,{"system.attributes.hp.value":companion("restore",{maximum:effectiveMaximum(hp),hp:hp.value,amount:roll.total})});
  }
}
async function finishCombatUpdate(combat) {
  if (!combat || !isCombatExecutor()) return;
  const batches = new Set(woodlandTokens(combat).map(t => summonState(t.actor).batch));
  for (const batch of batches) await groupInitiative(combat, batch);
  if (!combat.started) return;
  const restore = values(combat.combatants).flatMap(c => {
    const tie = c.flags?.[MODULE]?.extraTie;
    return tie && tie.round < combat.round ? [{_id: c.id, ...(c.initiative === tie.temporary ? {initiative: tie.original} : {}),
      [`flags.${MODULE}.-=extraTie`]: null}] : [];
  });
  if (restore.length) await combat.updateEmbeddedDocuments("Combatant", restore);
  const expired = values(combat.combatants).filter(c => c.flags?.[MODULE]?.extraRound != null && c.flags[MODULE].extraRound < combat.round);
  if (expired.length) await combat.deleteEmbeddedDocuments("Combatant", expired.map(c => c.id));
}
const prompted = new Set();
async function offerNythera(actor) {
  if (!canReturnWithNythera(actor)) { prompted.delete(actor?.uuid); return; }
  const player = values(game.users).find(u => u.active && !u.isGM && actor.testUserPermission(u, "OWNER")) ?? game.users.activeGM;
  if (!player || player.id !== game.user.id || prompted.has(actor.uuid)) return;
  const ny = summonsOf(actor, "nythera").find(a => summonToken(a) && a.system.attributes.hp.value > 0);
  if (!ny) return;
  prompted.add(actor.uuid);
  const source = await fromUuid(summonState(ny).item);
  if (source && await summonDialog(source.name, "<p>Consumare Nythera e tornare nella sua posizione con i suoi PF rimasti?</p>", "Rinasci")) {
    await sendSummon(source, "return", {sceneId: canvas.scene.id, summons: [ny.uuid]});
  }
}
export function registerSummonHooks() {
  setupSummonSocket(controlSummon);
  globalThis.libWrapper?.register(MODULE, "CONFIG.DND5E.activityTypes.attack.documentClass.prototype.getAttackData", linkedBallistaAttackData, "MIXED");
  Hooks.on("dnd5e.preConfigureInitiative", (actor, config) => {
    if (summonState(actor)?.key === "woodland") delete config.options.fixed;
  });
  Hooks.on("dnd5e.preUseActivity", interceptSummon);
  onCombat("midi-qol.preTargetingV2", data => interceptSummon(data?.workflow?.activity, data?.usage));
  Hooks.on("renderApplicationV2", (app, html) => {
    const item = app.document;
    if (item?.documentName !== "Item" || !item.actor || !item.isOwner || !summonDefinition(item)) return;
    const header = html.querySelector?.(".window-header");
    if (!header || header.querySelector("[data-summon-settings]")) return;
    const def = summonDefinition(item), button = document.createElement("button");
    button.type = "button"; button.dataset.summonSettings = "";
    button.textContent = ["cannon", "hand"].includes(def.key) ? "Immagine token" : "Associa Actor";
    button.title = button.textContent + " · " + item.name;
    button.onclick = event => { event.preventDefault(); void use(item, def, "config").catch(warn); };
    const close = header.querySelector('[data-action="close"]');
    header.insertBefore(button, close?.parentElement === header ? close : null);
  });
  onCombat("midi-qol.RollComplete", w => { void finishSummonDamage(w).catch(warn); });
  Hooks.on("dnd5e.preApplyDamage", (actor, amount, changes) => {
    const state = summonState(actor);
    if (state && companion("destroy",{kind:state.key??null,repairable:!!state.repairable,amount:Number(amount)||0,hp:actor.system.attributes.hp.value})) {
      changes[`flags.${MODULE}.campaignSummon.destroyed`] = true;
    }
  });
  Hooks.on("deleteActiveEffect", e => { if (isCombatExecutor()) void concentrationEnded(e).catch(warn); });
  Hooks.on("updateActiveEffect", (e,c) => {
    if ((c.disabled === true || c.duration?.expired) && isCombatExecutor()) void concentrationEnded(e).catch(warn);
  });
  Hooks.on("createActiveEffect", e => { if (e.statuses?.has("dead")) void offerNythera(e.parent).catch(warn); });
  Hooks.on("updateActor", (a,c) => {
    if (isCombatExecutor() && summonState(a)) void withDocumentLock(a,"summonHP", () => manageHP(a,c)).catch(warn);
    if (c.system?.attributes?.death || c.system?.attributes?.hp) void offerNythera(a).catch(warn);
  });
  Hooks.on("combatStart", combat => { void finishCombatUpdate(combat).catch(warn); });
  Hooks.on("updateCombat", (combat,c) => { if ("turn" in c || "round" in c) void finishCombatUpdate(combat).catch(warn); });
  Hooks.on("createCombatant", c => {
    const state = summonState(c.actor);
    if (!state) void finishCombatUpdate(c.parent).catch(warn);
    else if (state.key === "woodland" && c.flags?.[MODULE]?.extraRound == null && c._source.group !== state.batch && isCombatExecutor()) {
      void groupInitiative(c.parent, state.batch).catch(warn);
    }
  });
  Hooks.on("deleteToken", (t, options) => {
    if (options?.cat?.summonRemove || !isCombatExecutor()) return;
    const actor = game.actors.get(t.actorId);
    const state = summonState(actor);
    // A cannon's paid Actor stays recoverable after its token is removed, also when CAT is not indexing it.
    if (state && state.key !== "cannon" && !values(game.scenes).some(scene => summonToken(actor, scene))) void dismiss(actor).catch(warn);
  });
  const expire = () => {
    if (!isCombatExecutor()) return;
    for (const a of values(game.actors)) {
      const end = summonState(a)?.endsAt;
      if (end && end <= game.time.worldTime) void withDocumentLock(a, "expiry", () => game.actors.has(a.id) && dismiss(a)).catch(warn);
    }
  };
  Hooks.on("updateWorldTime", expire);
  expire();
  if (isCombatExecutor()) void resizeExistingCannons().catch(warn);
  for (const combat of values(game.combats)) if (combat.started || combat.active) void finishCombatUpdate(combat).catch(warn);
}
export function registerSummonAutomations(api) { return SUMMONS.map(d => api.registerAutomation(d)); }
