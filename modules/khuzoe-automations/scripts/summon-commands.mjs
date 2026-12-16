import {khuzoeLog} from "./diagnostics.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {effectiveMaximum, writeBalances} from "./automation-runtime.mjs";
import {runSnapshotActivityData} from "./activity-compat.mjs";
import {CANNON_SIZE, canReturnWithNythera, MODULE, cannonModes, feature, isProp, modes, propImage, summonState, values} from "./summon-profiles.mjs";
import {ballistaAttackFormula, objectPower} from "./summon-models.mjs";
import {actorTurn, dismiss, markCasterAction, redeployCannon, sendSummon, summonToken, summonsOf, turnId} from "./summon-service.mjs";
import {pickPoint, select, summonDialog} from "./summon-dialog.mjs";

const statePath = "flags." + MODULE + ".campaignSummon.";
const bonusPath = "flags." + MODULE + ".summonBonus";
async function spendBonus(owner, flexible = false) {
  const turn = actorTurn(owner);
  if (!turn) return null;
  const old = owner.flags?.[MODULE]?.summonBonus;
  const midiUsed = Number(owner.flags?.["midi-qol"]?.actions?.bonusActionsUsed ?? 0);
  const max = Number(owner.flags?.["midi-qol"]?.actions?.bonusActionsMax ?? 1);
  const used = Math.max(old?.turn === turn ? old.used : 0, midiUsed);
  if (!flexible && used >= max) throw Error("Azione bonus già utilizzata.");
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
  const ids = [...new Set(args.summons ?? [])];
  const chosen = ids.map(id => owned.find(a => a.uuid === id));
  if (!ids.length) throw Error("Scegli un’evocazione.");
  if (def.key === "cannon" && action === "dismiss") {
    // Two players can dismiss the same clone. Reject live foreign Actors and ignore clones already gone.
    for (const [i, id] of ids.entries()) {
      if (!chosen[i] && (typeof id !== "string" || !/^Actor\.[A-Za-z0-9]{16}$/.test(id) || game.actors.has(id.slice(6)))) {
        throw Error("La torretta non appartiene a questa evocazione.");
      }
    }
    for (const actor of chosen.filter(Boolean)) await dismiss(actor);
    return true;
  }
  if (!scene || chosen.some(a => !a)) throw Error("Evocazione non disponibile.");
  const first = chosen[0], state = summonState(first);
  if (def.key === "cannon" && action === "redeploy" && chosen.length === 1) return redeployCannon(first, scene, args.point);
  if (chosen.some(a => !summonToken(a, scene))) throw Error("Evocazione non presente in questa scena.");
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
    if (def.key !== "nythera" || chosen.length !== 1) throw Error("Capacità non disponibile.");
    if (!canReturnWithNythera(owner)) throw Error("Rinasci si può usare solo dopo la morte di Ran’Dra.");
    const token = summonToken(owner, scene), target = summonToken(first, scene), hp = Number(first.system.attributes.hp.value);
    if (!token || hp <= 0) throw Error("Servono il token di Ran’Dra e una Nythera con PF residui.");
    const before = {x: token.x, y: token.y, elevation: token.elevation};
    const destination = {x: target.x, y: target.y, elevation: target.elevation};
    try {
      await token.update(destination, {animate: false});
      if (Object.entries(destination).some(([field, value]) => token[field] !== value)
        || !canReturnWithNythera(owner) || Number(first.system.attributes.hp.value) !== hp) {
        throw Error("Rinasci interrotto. Verifica la posizione e le condizioni dei personaggi.");
      }
      const restored = Math.min(hp, effectiveMaximum(owner.system.attributes.hp));
      if (!(restored > 0) || !await writeBalances(owner, {"system.attributes.hp.value": restored,
        "system.attributes.death.success": 0, "system.attributes.death.failure": 0}, {local: true, event: "Rinasci"})) {
        throw Error("Rinasci interrotto. Verifica i PF di Ran’Dra.");
      }
    } catch (e) { await token.update(before, {animate: false}); throw e; }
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
    await combatService().setBonusActionUsed?.(owner);
    return true;
  }
  if (!isProp(def.key) || !["command", "firstStrike", "detonate"].includes(action)) throw Error("Comando sconosciuto.");
  if (action === "firstStrike" && (def.key !== "hand" || !state.firstStrike || state.firstStrike.turn !== turnId()
      || state.firstStrike.request !== args.castRequest || game.time.worldTime >= state.endsAt)) throw Error("Attacco iniziale già risolto o scaduto.");
  if (action === "detonate" && (def.key !== "cannon" || !feature(owner, "Explosive Cannon"))) throw Error("Detonazione non disponibile.");
  if (action === "detonate" && chosen.length !== 1) throw Error("Scegli una torretta per la detonazione.");
  if (def.key === "hand" && chosen.length !== 1) throw Error("Scegli una Mano Tonante.");
  const manualHand = def.key === "hand" && action === "command" && args.manualHand === true;
  if (def.key === "hand" && action === "command" && !manualHand && state.castTurn && state.castTurn === actorTurn(owner))
    throw Error("La Mano può usare l’azione bonus dal turno successivo. All’evocazione dispone dello Schiaffone iniziale.");
  if (chosen.some(a => Number(a.system.attributes.hp.value) <= 0)) throw Error("La torretta è disattivata.");
  const targetLists = chosen.map(a => [...new Set(args.targets?.[a.id] ?? [])].map(id => scene.tokens.get(id)).filter(t => t?.actor));
  if (targetLists.some(list => !list.length)) throw Error("Scegli i bersagli per ogni evocazione.");
  const useBonus = action === "command", previous = useBonus ? await spendBonus(owner, manualHand) : null;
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
      if (used) await combatService().setBonusActionUsed?.(owner);
      else await owner.update({[bonusPath]: previous});
    }
  }
  return Boolean(used);
}

export async function manageSummons(item, def, {readyHand, castRequest, direct, directPower} = {}) {
  const scene = globalThis.canvas?.scene, cannon = def.key === "cannon";
  const all = summonsOf(item.actor, def.key);
  const local = all.filter(a => scene && summonToken(a, scene));
  const owned = cannon ? all : local;
  const unplaced = cannon ? owned.filter(a => !values(game.scenes).some(s => summonToken(a, s))) : [];
  // The GM may acknowledge a cast before the player's client has rendered the new documents.
  if (readyHand && !owned.some(a => a.uuid === readyHand)) owned.push({id: readyHand.split(".").at(-1), uuid: readyHand, name: item.name});
  if (!owned.length) return khuzoeLog.info(cannon ? "Nessuna torretta da gestire." : "Nessuna evocazione di questa capacità nella scena.");
  const commands = [["dismiss", "Congeda"]];
  if (isProp(def.key) && local.length) commands.unshift(["command", "Comanda · azione bonus"]);
  if (def.key === "nythera" && canReturnWithNythera(item.actor)) commands.unshift(["return", "Rinasci con i PF residui di Nythera"]);
  if (def.level && feature(item.actor, "Muovere le Pedine")) commands.unshift(["pedine", "Muovere le Pedine · turno aggiuntivo"]);
  if (cannon) {
    if (scene && unplaced.length) commands.push(["redeploy", "Ripiazza torretta senza token"]);
    if (local.length && feature(item.actor, "Switch Rapido")) commands.push(["switch", "Switch Rapido"]);
    if (local.length && feature(item.actor, "Explosive Cannon")) commands.push(["detonate", "Detonazione"]);
  }
  let action = readyHand ? "firstStrike" : directPower === "detonate" ? "detonate" : direct ? "command" : null;
  let chosen = readyHand ? [owned.find(a => a.uuid === readyHand)] : direct ? [direct] : [];
  let mode;
  if (def.key === "hand" && !action && local.length === 1 && game.user.targets?.size) {
    action = "command";
    chosen = [local[0]];
  }
  if (!action) {
    const candidates = action => action === "redeploy" ? unplaced : action === "dismiss" ? owned : local;
    const choices = action => {
      const actors = candidates(action);
      const rows = actors.map(a => {
        const location = !cannon || local.includes(a) ? "" : unplaced.includes(a) ? " · senza token" : " · altra scena";
        return [a.uuid, `${a.name} (${a.system.attributes.hp.value} PF)${location}`];
      });
      if (actors.length > 1 && (cannon || def.level) && !["redeploy", "switch", "detonate"].includes(action)) {
        if (cannon && action === "dismiss") rows.push(["all", "Tutte le torrette elencate"]);
        else rows.unshift(["all","Tutte"]);
      }
      return rows;
    };
    const fields = select("action","Comando",commands) + select("summon","Evocazione",choices(commands[0][0]))
      + (commands.some(([k])=>k==="switch") ? select("mode","Cannone per Switch Rapido",cannonModes(item.actor).map(m => [m,modes[m]])) : "");
    const f = await summonDialog(item.name, fields, "Continua", el => {
      if (!cannon) return;
      const command = el.querySelector('[name="action"]'), summon = el.querySelector('[name="summon"]');
      command.onchange = () => {
        const previous = summon.value;
        const rows = choices(command.value);
        summon.replaceChildren(...rows.map(([value, name]) => new Option(name, value)));
        if (previous !== "all" && rows.some(([value]) => value === previous)) summon.value = previous;
      };
    });
    if (!f) return;
    action = f.get("action"); mode = f.get("mode");
    const available = candidates(action);
    chosen = f.get("summon") === "all" ? available : available.filter(a => a.uuid === f.get("summon"));
    if (action === "switch" && chosen.length !== 1) throw Error("Scegli una sola torretta per Switch Rapido.");
  }
  if (!chosen.length || chosen.some(a => !a)) return;
  if (action === "redeploy") {
    if (!scene || chosen.length !== 1) return;
    const [actor] = chosen;
    const point = await pickPoint(item.actor, actor.prototypeToken?.texture?.src ?? actor.img, actor.name, CANNON_SIZE);
    if (!point || scene !== canvas.scene) return;
    return sendSummon(item, action, {sceneId: scene.id, summons: [actor.uuid], point});
  }
  const targets = {};
  if (["firstStrike","command","detonate"].includes(action)) {
    const selected = new Set(values(game.user.targets).map(t => (t.document ?? t).id));
    const tokens = values(scene.tokens).filter(t => t.actor && (!t.hidden || game.user.isGM));
    for (const a of chosen) {
      if (def.key === "hand") {
        const ids = tokens.filter(t => selected.has(t.id)).map(t => t.id);
        if (!ids.length) {
          if (action !== "firstStrike") khuzoeLog.info("Seleziona un bersaglio sulla scena, poi usa Schiaffone Tonante.");
          return;
        }
        targets[a.id] = ids;
        continue;
      }
      const fields = select("targets","Bersagli · selezione multipla",tokens.map(t => [t.id,t.name])).replace('name="targets"', 'name="targets" multiple size="6"');
      const form = await summonDialog(a.name, fields, action === "firstStrike" ? "Schiaffone iniziale" : "Usa", el => {
        for (const o of el.querySelectorAll("option")) o.selected = selected.has(o.value);
      });
      if (!form) return;
      targets[a.id] = form.getAll("targets");
      if (!targets[a.id].length) throw Error("Scegli almeno un bersaglio.");
    }
  }
  return sendSummon(item, action, {sceneId: scene?.id, summons: chosen.map(a => a.uuid), mode, targets, castRequest, manualHand: def.key === "hand" && action === "command"});
}
