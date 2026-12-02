import {runSnapshotActivityData} from "./activity-compat.mjs";
import {MODULE, cannonModes, feature, isProp, modes, propImage, summonState, values} from "./summon-profiles.mjs";
import {ballistaAttackFormula, objectPower} from "./summon-models.mjs";
import {actorTurn, dismiss, markCasterAction, sendSummon, summonToken, summonsOf, turnId} from "./summon-service.mjs";
import {select, summonDialog} from "./summon-dialog.mjs";

const statePath = "flags." + MODULE + ".campaignSummon.";
const bonusPath = "flags." + MODULE + ".summonBonus";
async function spendBonus(owner) {
  const turn = actorTurn(owner);
  if (!turn) return null;
  const old = owner.flags?.[MODULE]?.summonBonus;
  const midiUsed = Number(owner.flags?.["midi-qol"]?.actions?.bonusActionsUsed ?? 0);
  const max = Number(owner.flags?.["midi-qol"]?.actions?.bonusActionsMax ?? 1);
  const used = Math.max(old?.turn === turn ? old.used : 0, midiUsed);
  if (used >= max) throw Error("Azione bonus già utilizzata.");
  await owner.update({[bonusPath]: {turn, used: used + 1}});
  return old ?? null;
}
async function attackWith(sourceItem, summoned, targets, user, key) {
  const power = values(summoned.items).find(i => i.flags?.[MODULE]?.summonedPower === key);
  const activity = values(power?.system.activities)[0];
  if (!activity) throw Error("Azione dell’evocazione non disponibile.");
  const data = activity.toObject();
  // The receiving client can also roll from this snapshot if it cannot resolve the summoner.
  if (key === "ballista") data.attack = {...data.attack, flat: true, bonus: ballistaAttackFormula(sourceItem)};
  const result = await runSnapshotActivityData(data, power, targets, {userId: user.id,
    workflowOptions: {khuzoeManualTarget: true, khuzoeSummonRoll: true}});
  return result && !result.aborted;
}
export async function controlSummon(item, def, action, args, user) {
  const owner = item.actor, scene = game.scenes.get(args.sceneId);
  const owned = summonsOf(owner, def.key);
  const chosen = [...new Set(args.summons ?? [])].map(id => owned.find(a => a.uuid === id));
  if (!scene || !chosen.length || chosen.some(a => !a || !summonToken(a, scene))) throw Error("Evocazione non presente in questa scena.");
  const first = chosen[0], state = summonState(first);
  if (action === "dismiss") {
    for (const a of chosen) await dismiss(a);
    return true;
  }
  if (action === "switch") {
    if (def.key !== "cannon" || !feature(owner, "Switch Rapido") || !cannonModes(owner).includes(args.mode)) throw Error("Cambio non disponibile.");
    const turn = actorTurn(owner);
    if (chosen.length !== 1 || [state.mode, state.previousMode].includes(args.mode) || (turn && state.switchTurn === turn)) throw Error("Scegli un cannone diverso dai due più recenti. È consentito un cambio per turno.");
    const power = values(first.items).find(i => i.flags?.[MODULE]?.summonedPower === state.mode);
    if (!power) throw Error("Cannone attivo non trovato.");
    const img = propImage(item, args.mode), data = objectPower(item, "cannon", args.mode, img);
    const token = summonToken(first, scene);
    await power.update(data, {diff: false});
    await first.update({name: "Torretta · " + modes[args.mode], img, "prototypeToken.texture.src": img,
      [statePath + "mode"]: args.mode, [statePath + "previousMode"]: state.mode, [statePath + "switchTurn"]: turn});
    await token.update({name: first.name, "texture.src": img});
    return true;
  }
  if (action === "return") {
    if (def.key !== "nythera") throw Error("Capacità non disponibile.");
    const token = summonToken(owner, scene), target = summonToken(first, scene), hp = Number(first.system.attributes.hp.value);
    if (!token || hp <= 0) throw Error("Servono il token di Ran’Dra e una Nythera con PF residui.");
    const before = {x: token.x, y: token.y, elevation: token.elevation};
    await token.update({x: target.x, y: target.y, elevation: target.elevation}, {animate: false});
    try { await owner.update({"system.attributes.hp.value": Math.min(hp, owner.system.attributes.hp.max),
      "system.attributes.death.success": 0, "system.attributes.death.failure": 0}); }
    catch (e) { await token.update(before, {animate: false}); throw e; }
    await dismiss(first);
    for (const status of ["dead", "unconscious"]) if (owner.statuses.has(status)) await owner.toggleStatusEffect(status, {active: false});
    return true;
  }
  if (action === "pedine") {
    const combat = game.combat, current = combat?.combatant;
    if (!def.level || !feature(owner, "Muovere le Pedine") || !current || current.actor?.uuid !== owner.uuid) throw Error("Usa Muovere le Pedine durante il turno di Lila.");
    if (chosen.some(a => summonState(a).extraTurn)) throw Error("Turno aggiuntivo già utilizzato per questa evocazione.");
    const remaining = combat.turns.slice(combat.turn + 1);
    const tied = remaining.filter(c => c.initiative === current.initiative);
    const next = remaining.find(c => c.initiative != null && c.initiative < current.initiative);
    const lower = next ? (current.initiative + next.initiative) / 2 : Number(current.initiative) - 0.01;
    const gap = (current.initiative - lower) / (chosen.length + 1);
    const stamp = turnId();
    const previous = await spendBonus(owner);
    const added = [];
    try {
      if (tied.length) await combat.updateEmbeddedDocuments("Combatant", tied.map(c => ({_id: c.id, initiative: lower,
        [`flags.${MODULE}.extraTie`]: {round: combat.round, original: current.initiative, temporary: lower}})));
      for (const [index, a] of chosen.entries()) {
        const [c] = await combat.createEmbeddedDocuments("Combatant", [{tokenId: summonToken(a, scene).id, sceneId: scene.id, actorId: a.id,
          initiative: Number(current.initiative) - (index + 1) * gap, flags: {[MODULE]: {extraRound: combat.round, extraCaster: owner.uuid}}}]);
        added.push(c.id); await a.update({[statePath + "extraTurn"]: stamp});
      }
    } catch (e) {
      if (added.length) await combat.deleteEmbeddedDocuments("Combatant", added);
      if (tied.length) await combat.updateEmbeddedDocuments("Combatant", tied.map(c => ({_id: c.id, initiative: current.initiative, [`flags.${MODULE}.-=extraTie`]: null})));
      for (const a of chosen) if (summonState(a).extraTurn === stamp) await a.update({[statePath + "extraTurn"]: null});
      await owner.update({[bonusPath]: previous}); throw e;
    }
    await MidiQOL.setBonusActionUsed?.(owner);
    return true;
  }
  if (!isProp(def.key) || !["command", "firstStrike", "detonate"].includes(action)) throw Error("Comando sconosciuto.");
  if (action === "firstStrike" && (def.key !== "hand" || !state.firstStrike || state.firstStrike.turn !== turnId()
      || state.firstStrike.request !== args.castRequest || game.time.worldTime >= state.endsAt)) throw Error("Attacco iniziale già risolto o scaduto.");
  if (action === "detonate" && (def.key !== "cannon" || !feature(owner, "Explosive Cannon"))) throw Error("Detonazione non disponibile.");
  if (action === "detonate" && chosen.length !== 1) throw Error("Scegli una torretta per la detonazione.");
  if (def.key === "hand" && chosen.length !== 1) throw Error("Scegli una Mano Tonante.");
  if (def.key === "hand" && action === "command" && state.castTurn && state.castTurn === actorTurn(owner)) throw Error("La Mano può usare l’azione bonus dal turno successivo. All’evocazione dispone dello Schiaffone iniziale.");
  if (chosen.some(a => Number(a.system.attributes.hp.value) <= 0)) throw Error("La torretta è disattivata.");
  const targetLists = chosen.map(a => [...new Set(args.targets?.[a.id] ?? [])].map(id => scene.tokens.get(id)).filter(t => t?.actor));
  if (targetLists.some(list => !list.length)) throw Error("Scegli i bersagli per ogni evocazione.");
  const useBonus = action === "command", previous = useBonus ? await spendBonus(owner) : null;
  let used = false;
  try {
    for (const [i,a] of chosen.entries()) {
      const key = action === "detonate" ? "detonate" : summonState(a).mode;
      if (await attackWith(item, a, targetLists[i], user, key)) {
        used = true;
        if (action === "firstStrike") await a.update({[statePath + "firstStrike"]: null});
        if (action === "detonate") await dismiss(a);
      }
    }
  } finally {
    if (action === "detonate" && used) await markCasterAction(owner);
    if (useBonus && actorTurn(owner)) {
      if (used) await MidiQOL.setBonusActionUsed?.(owner);
      else await owner.update({[bonusPath]: previous});
    }
  }
  return Boolean(used);
}

export async function manageSummons(item, def, {readyHand, castRequest, direct, directPower} = {}) {
  const scene = canvas.scene, owned = summonsOf(item.actor, def.key).filter(a => summonToken(a, scene));
  // The GM may acknowledge a cast before the player's client has rendered the new documents.
  if (readyHand && !owned.some(a => a.uuid === readyHand)) owned.push({id: readyHand.split(".").at(-1), uuid: readyHand, name: item.name});
  if (!owned.length) return ui.notifications.info("Nessuna evocazione di questa capacità nella scena.");
  const commands = [["dismiss", "Congeda"]];
  if (isProp(def.key)) commands.unshift(["command", "Comanda · azione bonus"]);
  if (def.key === "nythera") commands.unshift(["return", "Rinasci con i PF residui di Nythera"]);
  if (def.level && feature(item.actor, "Muovere le Pedine")) commands.unshift(["pedine", "Muovere le Pedine · turno aggiuntivo"]);
  if (def.key === "cannon") {
    if (feature(item.actor, "Switch Rapido")) commands.push(["switch", "Switch Rapido"]);
    if (feature(item.actor, "Explosive Cannon")) commands.push(["detonate", "Detonazione"]);
  }
  let action = readyHand ? "firstStrike" : directPower === "detonate" ? "detonate" : direct ? "command" : null;
  let chosen = readyHand ? [owned.find(a => a.uuid === readyHand)] : direct ? [direct] : [];
  let mode;
  if (!action) {
    const choices = owned.map(a => [a.uuid, a.name + " (" + a.system.attributes.hp.value + " PF)"]);
    if (owned.length > 1 && (def.key === "cannon" || def.level)) choices.unshift(["all","Tutte"]);
    const fields = select("action","Comando",commands) + select("summon","Evocazione",choices)
      + (commands.some(([k])=>k==="switch") ? select("mode","Cannone per Switch Rapido",cannonModes(item.actor).map(m => [m,modes[m]])) : "");
    const f = await summonDialog(item.name, fields, "Continua");
    if (!f) return;
    action = f.get("action"); mode = f.get("mode");
    chosen = f.get("summon") === "all" ? owned : owned.filter(a => a.uuid === f.get("summon"));
    if (action === "switch" && chosen.length !== 1) throw Error("Scegli una sola torretta per Switch Rapido.");
  }
  if (!chosen.length || chosen.some(a => !a)) return;
  const targets = {};
  if (["firstStrike","command","detonate"].includes(action)) {
    const selected = new Set(values(game.user.targets).map(t => (t.document ?? t).id));
    const tokens = values(scene.tokens).filter(t => t.actor && (!t.hidden || game.user.isGM));
    for (const a of chosen) {
      const fields = select("targets","Bersagli · selezione multipla",tokens.map(t => [t.id,t.name])).replace('name="targets"', 'name="targets" multiple size="6"');
      const form = await summonDialog(a.name, fields, action === "firstStrike" ? "Schiaffone iniziale" : "Usa", el => {
        for (const o of el.querySelectorAll("option")) o.selected = selected.has(o.value);
      });
      if (!form) return;
      targets[a.id] = form.getAll("targets");
      if (!targets[a.id].length) throw Error("Scegli almeno un bersaglio.");
    }
  }
  return sendSummon(item, action, {sceneId: scene.id, summons: chosen.map(a => a.uuid), mode, targets, castRequest});
}
