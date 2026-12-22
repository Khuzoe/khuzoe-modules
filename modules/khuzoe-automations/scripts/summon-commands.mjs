import {legacy,plans as legacyPlans} from "./blocks/legacy-classes.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {effectiveMaximum, writeBalances} from "./automation-runtime.mjs";
import {runSnapshotActivityData} from "./activity-compat.mjs";
import {CANNON_SIZE, canReturnWithNythera, MODULE, cannonModes, feature, modes, propImage, summonState, values} from "./summon-profiles.mjs";
import {ballistaAttackFormula, objectPower} from "./summon-models.mjs";
import {actorTurn, dismiss, markCasterAction, redeployCannon, sendSummon, summonToken, summonsOf, turnId} from "./summon-service.mjs";
import {pickPoint, select, summonDialog} from "./summon-dialog.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {displace} from "./composer/areas.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";

import {companion} from "./blocks/companions.mjs";
const route=(kind,action,count,mode=null,extraTurn=false)=>companion("route",{kind,action:action??null,count,mode,extraTurn});
function checkSwitch(owner,kind,count,state,mode,turn) {
  return companion("switch",{kind,count,mode:mode??null,modes:cannonModes(owner),enabled:!!feature(owner,"Switch Rapido"),
    current:state?.mode??null,previous:state?.previousMode??null,spent:!!turn&&state?.switchTurn===turn,
    otherTurn:!!game.combat?.started&&game.combat.combatant?.actor?.uuid!==owner.uuid});
}
const statePath = "flags." + MODULE + ".campaignSummon.";
const targetPolicy=(kind,action,mode=null)=>companion("targets",{kind,action,mode});
const bonusPath = "flags." + MODULE + ".summonBonus";
async function spendBonus(owner, flexible = false) {
  const turn = actorTurn(owner);
  if (!turn) return null;
  const old = owner.flags?.[MODULE]?.summonBonus;
  const midiUsed = Number(owner.flags?.["midi-qol"]?.actions?.bonusActionsUsed ?? 0);
  const max = Number(owner.flags?.["midi-qol"]?.actions?.bonusActionsMax ?? 1);
  const used=companion("bonus",{current:old?.turn===turn,used:old?.used??0,recorded:midiUsed,flexible,max});
  if (used===null) throw Error("Azione bonus già utilizzata.");
  await owner.update({[bonusPath]: {turn, used}});
  return old ?? null;
}
export async function pushBallista(summoned, target, result) {
  if(!result||result.aborted||!target?.actor||!target.uuid)return false;
  const hit = values(result.hitTargets).some(t => (t.document ?? t).uuid === target.uuid)
    || values(result.hitTargetUuids).includes(target.uuid);
  return legacyPlans.run("legacy.ballista",{hit,object:target.actor.system?.details?.type?.value==="object",
    vehicle:target.actor.type==="vehicle"},{
    "movement.push":async({feet,range})=>{
      const scene=target.parent,cannon=summonToken(summoned,scene);
      const valid=()=>cannon&&cannon!==target&&scene===globalThis.canvas?.scene&&
        scene.tokens.get(target.id)===target&&scene.tokens.get(cannon.id)===cannon&&
        summonState(summoned)?.mode==="ballista"&&tokenDistanceFeet(cannon,target)<=range+0.001;
      return !!(valid()&&await displace(cannon,target,{action:"push",amount:feet},valid));
    }
  });
}
async function attackWith(sourceItem, summoned, targets, user, {power:key,linked}) {
  const power = values(summoned.items).find(i => i.flags?.[MODULE]?.summonedPower === key);
  const activity = values(power?.system.activities)[0];
  if (!activity) throw Error("Azione dell’evocazione non disponibile.");
  const data = activity.toObject();
  // The receiving client can also roll from this snapshot if it cannot resolve the summoner.
  if (linked) data.attack = {...data.attack, flat: true, bonus: ballistaAttackFormula(sourceItem)};
  const result = await runSnapshotActivityData(data, power, targets, {userId: user.id,
    workflowOptions: {khuzoeManualTarget: true, khuzoeSummonRoll: true}});
  // This is the GM-side command handler. The hit belongs to this snapshot
  // only. A blocked or failed push must never reimburse a completed attack.
  if (linked) {
    try { await pushBallista(summoned, targets[0], result); }
    catch (error) { console.warn("Khuzoe | Ballista", error); khuzoeLog.warn("Controlla la spinta della Ballista. Non ripetere l'attacco."); }
  }
  return result && !result.aborted;
}
export async function controlSummon(item, def, action, args, user) {
  const owner = item.actor, scene = game.scenes.get(args.sceneId);
  const owned = summonsOf(owner, def.key);
  const ids = [...new Set(args.summons ?? [])];
  const chosen = ids.map(id => owned.find(a => a.uuid === id));
  if (!ids.length) throw Error("Scegli un’evocazione.");
  const commandRoute=route(def.key,action,ids.length);
  if (commandRoute.scope === "owned") {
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
  if (action==="redeploy") {
    if(commandRoute.scope!=="unplaced"||!commandRoute.valid)throw Error("Scegli una torretta da ripiazzare.");
    return redeployCannon(first,scene,args.point);
  }
  if (chosen.some(a => !summonToken(a, scene))) throw Error("Evocazione non presente in questa scena.");
  if (action === "dismiss") {
    for (const a of chosen) await dismiss(a);
    return true;
  }
  if (action === "switch") {
    const turn = actorTurn(owner);
    const check=checkSwitch(owner,def.key,chosen.length,state,args.mode,turn);
    if (check!=="ok") throw Error(({unavailable:"Cambio non disponibile.",turn:"Switch Rapido è disponibile nel tuo turno.",
      recent:"Scegli un cannone diverso dai due più recenti. È consentito un cambio per turno."})[check]);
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
    const token = summonToken(owner, scene), target = summonToken(first, scene), hp = Number(first.system.attributes.hp.value);
    const revival=companion("revive",{kind:def.key,count:chosen.length,allowed:canReturnWithNythera(owner),
      present:!!token,remaining:Number.isFinite(hp)?hp:0});
    if(typeof revival==="string")throw Error(({missing:"Capacità non disponibile.",alive:"Rinasci si può usare solo dopo la morte di Ran’Dra.",
      absent:"Servono il token di Ran’Dra e una Nythera con PF residui."})[revival]);
    const before = {x: token.x, y: token.y, elevation: token.elevation};
    const destination = {x: target.x, y: target.y, elevation: target.elevation};
    try {
      await token.update(destination, {animate: false});
      if (Object.entries(destination).some(([field, value]) => token[field] !== value)
        || !canReturnWithNythera(owner) || Number(first.system.attributes.hp.value) !== hp) {
        throw Error("Rinasci interrotto. Verifica la posizione e le condizioni dei personaggi.");
      }
      const restored=legacy("return.hp",{remaining:hp,maximum:effectiveMaximum(owner.system.attributes.hp)});
      if (!(restored > 0) || !await writeBalances(owner, {"system.attributes.hp.value": restored,
        "system.attributes.death.success": revival.success, "system.attributes.death.failure": revival.failure}, {local: true, event: "Rinasci"})) {
        throw Error("Rinasci interrotto. Verifica i PF di Ran’Dra.");
      }
    } catch (e) { await token.update(before, {animate: false}); throw e; }
    await dismiss(first);
    for (const status of revival.clear) if (owner.statuses.has(status)) await owner.toggleStatusEffect(status, {active: false});
    return true;
  }
  if (action === "pedine") {
    const {extraTurns,turn}=await import("./mf-lila-rules.mjs");
    const source=feature(owner, "Muovere le Pedine");
    if(!route(def.key,action,chosen.length,null,!!source).valid||!await extraTurns(owner,chosen.map(a=>summonToken(a,scene)),source,turn()))
      throw Error("Muovere le Pedine richiede il tuo turno, un’azione bonus e fate disponibili entro 120 ft.");
    return true;
  }
  const decision=companion("attack",{
    kind:def.key,action:action??null,count:chosen.length,manual:args.manualHand===true,
    pending:!!state.firstStrike,sameTurn:state.firstStrike?.turn===turnId(),sameRequest:state.firstStrike?.request===args.castRequest,
    expired:game.time.worldTime>=state.endsAt,explosive:!!feature(owner,"Explosive Cannon"),
    castTurn:!!state.castTurn&&state.castTurn===actorTurn(owner),broken:chosen.some(a=>Number(a.system.attributes.hp.value)<=0)
  });
  if(typeof decision==="string")throw Error(({
    unknown:"Comando sconosciuto.",expired:"Attacco iniziale già risolto o scaduto.",disabled:"Detonazione non disponibile.",
    oneTurret:"Scegli una torretta per la detonazione.",oneHand:"Scegli una Mano Tonante.",
    wait:"La Mano può usare l’azione bonus dal turno successivo. All’evocazione dispone dello Schiaffone iniziale.",
    broken:"La torretta è disattivata."
  })[decision]);
  if (decision.range && scene.grid?.measurePath) {
    const caster = summonToken(owner, scene);
    if (!caster || chosen.some(a=>tokenDistanceFeet(caster,summonToken(a,scene))>decision.range+0.001))
      throw Error("Per comandare le torrette devi essere entro "+decision.range+" ft da ciascuna.");
  }
  // Recheck the player's snapshot before charging the bonus action on the GM.
  const targetLists = chosen.map(a => {
    const ids = args.targets?.[a.id];
    if (!Array.isArray(ids) || !ids.length) throw Error("Scegli i bersagli per ogni evocazione.");
    const list = [...new Set(ids)].map(id => scene.tokens.get(id));
    if (list.some(t => !t?.actor || (t.hidden && !user.isGM))) throw Error("Bersaglio non disponibile.");
    const {range,single}=targetPolicy(def.key,action,summonState(a).mode);
    if(range && scene.grid?.measurePath && list.some(t=>tokenDistanceFeet(summonToken(a,scene),t)>range+0.001))
      throw Error("La Ballista ha gittata "+range+" ft dalla torretta.");
    if(single && list.length!==1) throw Error("Questo attacco richiede un solo bersaglio.");
    return list;
  });
  const useBonus=decision.bonus, previous=useBonus?await spendBonus(owner,decision.flexible):null;
  let used = false;
  try {
    for (const [i,a] of chosen.entries()) {
      const attack=route(def.key,action,chosen.length,summonState(a).mode);
      if (await attackWith(item, a, targetLists[i], user, attack)) {
        used = true;
        if (decision.consumeFirst) await a.update({[statePath + "firstStrike"]: null});
        if (decision.dismiss) await dismiss(a);
      }
    }
  } finally {
    if (decision.action && used) await markCasterAction(owner);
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
  const owned = route(def.key,"dismiss",0).scope==="owned" ? all : local;
  const unplaced = route(def.key,"redeploy",0).scope==="unplaced" ? owned.filter(a => !values(game.scenes).some(s => summonToken(a, s))) : [];
  // The GM may acknowledge a cast before the player's client has rendered the new documents.
  if (readyHand && !owned.some(a => a.uuid === readyHand)) owned.push({id: readyHand.split(".").at(-1), uuid: readyHand, name: item.name});
  if (!owned.length) return khuzoeLog.info(cannon ? "Nessuna torretta da gestire." : "Nessuna evocazione di questa capacità nella scena.");
  const labels={dismiss:"Congeda",command:"Comanda · azione bonus",return:"Rinasci con i PF residui di Nythera",
    pedine:"Muovere le Pedine · turno aggiuntivo",redeploy:"Ripiazza torretta senza token",switch:"Switch Rapido",detonate:"Detonazione"};
  const commands=companion("options",{kind:def.key,local:!!local.length,unplaced:!!scene&&!!unplaced.length,
    return:canReturnWithNythera(item.actor),extraTurn:!!feature(item.actor,"Muovere le Pedine"),
    switch:!!feature(item.actor,"Switch Rapido"),explosive:!!feature(item.actor,"Explosive Cannon")
  }).filter(Boolean).map(key=>[key,labels[key]]);
  const selection=action=>companion("choices",{kind:def.key,action:action??null,first:!!readyHand,detonate:directPower==="detonate",
    direct:!!direct,local:local.length,targeted:!!game.user.targets?.size});
  let action=selection().direct;
  let chosen = readyHand ? [owned.find(a=>a.uuid===readyHand)] : direct ? [direct] : action==="command"?[local[0]]:[];
  let mode;
  if (!action) {
    const candidates = action => ({unplaced,owned,local})[route(def.key,action,0).scope];
    const choices = action => {
      const actors = candidates(action);
      const rows = actors.map(a => {
        const location = !cannon || local.includes(a) ? "" : unplaced.includes(a) ? " · senza token" : " · altra scena";
        return [a.uuid, `${a.name} (${a.system.attributes.hp.value} PF)${location}`];
      });
      if (actors.length > 1 && selection(action).group) {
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
      const mode = el.querySelector('[name="mode"]');
      const refreshMode = () => {
        if (!mode) return;
        const group = mode.closest?.(".form-group") ?? mode;
        group.hidden = command.value !== "switch";
        if (group.hidden) return;
        const active = summonState(local.find(a => a.uuid === summon.value));
        const turn=actorTurn(item.actor);
        mode.replaceChildren(...cannonModes(item.actor).filter(k => checkSwitch(item.actor,def.key,1,active,k,turn)==="ok")
          .map(k => new Option(modes[k],k)));
      };
      if (summon) summon.onchange = refreshMode;
      refreshMode();
      command.onchange = () => {
        const previous = summon.value;
        const rows = choices(command.value);
        summon.replaceChildren(...rows.map(([value, name]) => new Option(name, value)));
        if (previous !== "all" && rows.some(([value]) => value === previous)) summon.value = previous;
        refreshMode();
      };
    });
    if (!f) return;
    action = f.get("action"); mode = f.get("mode");
    const available = candidates(action);
    chosen = f.get("summon") === "all" ? available : available.filter(a => a.uuid === f.get("summon"));
    if (action === "switch" && !route(def.key,action,chosen.length).valid) throw Error("Scegli una sola torretta per Switch Rapido.");
  }
  if (!chosen.length || chosen.some(a => !a)) return;
  if (action === "redeploy") {
    if (!scene || !route(def.key,action,chosen.length).valid) return;
    const [actor] = chosen;
    const point = await pickPoint(item.actor, actor.prototypeToken?.texture?.src ?? actor.img, actor.name, CANNON_SIZE);
    if (!point || scene !== canvas.scene) return;
    return sendSummon(item, action, {sceneId: scene.id, summons: [actor.uuid], point});
  }
  const targets = {};
  if (targetPolicy(def.key,action).required) {
    if (!scene || scene !== globalThis.canvas?.scene) return;
    for (const a of chosen) {
      const {single}=targetPolicy(def.key,action,summonState(a)?.mode);
      const ids = await pickSceneTargets({sceneId: scene.id, title: a.name, max: single ? 1 : scene.tokens.size},
        chosen.length === 1);
      if (!ids?.length || scene !== globalThis.canvas?.scene) return;
      targets[a.id] = ids;
    }
  }
  return sendSummon(item, action, {sceneId: scene?.id, summons: chosen.map(a => a.uuid), mode, targets, castRequest, manualHand:selection(action).manual});
}
