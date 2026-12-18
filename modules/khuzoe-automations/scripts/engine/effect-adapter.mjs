import {toolkit} from "../runtime/provider.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {distanceInScene} from "../movement-compat.mjs";
import {nativeSenseKey} from "../sense-ranges.mjs";

import {updateDocumentSafely} from "../cat-compat.mjs";
export {updateDocumentSafely as writeSpellDocument};
export const removeSpellEffect=e=>toolkit().utils.documentUtils.deleteDocument(e);
export const condition=(actor,id)=>toolkit().utils.actorUtils.applyConditions(actor,[id]);
export const concentrationOf=item=>toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item);
export const linkSpell=(parent,docs)=>toolkit().utils.documentUtils.makeDependent(parent,docs);
export const expiryFlags=(specialDuration=[])=>({dae:{expiryMode:"delete",specialDuration}});
export async function resumeEffects(actor,state){
 for(const id of state.suspended??[]){
  const e=actor.effects.get(id);
  if(e?.disabled&&!e.duration?.expired&&!e.transfer)await updateDocumentSafely(e,{disabled:false});
 }
}
const ability = new Set(["str","dex","con","int","wis","cha"]);
const change = (key,value,type="add")=>({key,value:String(value),type,priority:20});
const midi = name=>change("flags.midi-qol."+name,1,"override");
const bonus = (name,n)=>change("system.bonuses."+name,n);

export function effectChanges(steps,token) {
  const movement = token.actor?.system?.attributes?.movement ?? {};
  const modes=["walk","fly","climb","swim","burrow"].filter(m=>Number(movement[m])>0);
  const move=(mode,value,type)=>change("system.attributes.movement."+mode,value,type);
  const feet=n=>distanceInScene(n,token);
  return steps.flatMap(([op,a,b])=>{
    switch(op) {
      case "field":return change(nativeSenseKey(a),b[0],b[1]);
      case "mode":return midi(a);
      case "cap":return modes.map(m=>move(m,feet(a),"downgrade"));
      case "score":return change("system.abilities."+a+".value",b,"override");
      case "penalty":return midi("disadvantage."+a);
      case "bypass":return change("system.traits.dr.bypasses",a);
      case "initiative":return change("system.attributes.init.bonus",a);
      case "maximum":return change("system.attributes.hp.tempmax",a);
      case "magicSaves":return midi("magicResistance.all");
      case "minimum":return change("flags.midi-qol.min.ability.check."+a,b,"upgrade");
      case "rangedDefence":return [midi("grants.disadvantage.attack.rwak"),midi("grants.disadvantage.attack.rsak")];
      case "meleeDamage":return ["mwak","msak"].map(k=>bonus(k+".damage",a));
      case "proficient":return change("system.abilities."+a+".proficient",1,"upgrade");
      case "respiration":return change("flags.khuzoe-automations.airSupply",a,"override");
      case "mobility":return change("system.attributes.movement.special",a);
      case "specialSense":return change("system.attributes.senses.special",a);
      case "weaponHit":return ["mwak","rwak"].map(k=>bonus(k+".attack",a));
      case "speed": return modes.map(m=>move(m,Math.max(-Number(movement[m]),feet(a))));
      case "speedFactor": return modes.map(m=>move(m,a,"multiply"));
      case "speedSet": return move(a,feet(b),"override");
      case "speedMatch": return move(a,Number(movement.walk)||0,"upgrade");
      case "hover": return change("system.attributes.movement.hover","true","override");
      case "strength": return change("system.abilities.str.value",a,"upgrade");
      case "deathSave": return midi("advantage.deathSave");
      case "skill": return change("system.skills."+a+".bonuses.check",b);
      case "speedMin": return move(a,feet(b),"upgrade");
      case "sense": return change("system.attributes.senses.ranges."+a,feet(b),"upgrade");
      case "floor": return change("system.attributes.ac.min",a,"upgrade");
      case "armor": return change("system.attributes.ac.calc",a,"override");
      case "ac": return change("system.attributes.ac.bonus",a);
      case "trait": return change("system.traits."+a+".value",b);
      case "defence": return midi("grants.disadvantage.attack.all");
      case "grantHit":return change("flags.midi-qol.grants.attack.bonus.all",a);
      case "grantAdvantage": return midi("grants.advantage.attack.all");
      case "weaponAdvantage":return [midi("advantage.attack.mwak"),midi("advantage.attack.rwak")];
      case "attackAdvantage":return midi("advantage.attack.all");
      case "checkAdvantage":return midi("advantage.ability.check."+a);
      case "curse":return [midi("disadvantage.ability.check."+a),midi("disadvantage.ability.save."+a)];
      case "light":return [change("token.light.bright",feet(a),"upgrade"),change("token.light.dim",feet(b),"upgrade")];
      case "strengthAttack": return midi("advantage.attack.str");
      case "saveAdvantage": return midi("advantage.ability.save."+a);
      case "saveBonus": return change("system.abilities."+a+".bonuses.save",b);
      case "allChecks": return bonus("abilities.check",a);
      case "allSaves": return bonus("abilities.save",a);
      case "attacks": return ["mwak","rwak","msak","rsak"].map(k=>bonus(k+".attack",a));
      case "weaponDamage": return ["mwak","rwak"].map(k=>bonus(k+".damage",a));
      default: throw Error("Operazione effetto non valida");
    }
  });
}

export async function repeatSave({document,token,actor},afterDamage=false) {
  const state=document?.flags?.["khuzoe-automations"]?.expandedSpell;
  const stat=afterDamage===true?state?.damageSave:state?.repeat;
  if (!ability.has(stat) || !state.engine32 || !Number.isFinite(state.dc) || state.dc<1) return;
  if (document.disabled || document.isSuppressed || document.duration?.expired) return;
  actor??=document.parent;
  const target=token??{actor};
  if ((target.document??target).actor !== actor) return;
  const result=await rollTargetSavingThrow(target,stat,state.dc,{isMagicSave:true,saveItemUuid:document.origin,advantage:afterDamage===true&&!!state.damageAdvantage});
  if (!result?.success || !Array.from(actor.effects?.values?.()??[]).includes(document)) return;
  await toolkit().utils.documentUtils.deleteDocument(document);
}

const ended = new WeakSet();
export async function onHasteEnded(effect, actor, state) {
  if (state?.after!=="lethargy" || !state.engine32 || ended.has(effect) || effect.disabled) return;
  ended.add(effect);
  if (Array.from(actor.effects?.values?.()??[]).some(e=>e!==effect && !e.disabled && e.flags?.["khuzoe-automations"]?.expandedSpell?.identifier==="haste")) return;
  // Bookkeeping only. Never prevent the player from moving or using an action.
  return toolkit().utils.effectUtils.createEffects(actor,[{
    name:"Haste · recupero fino alla fine del prossimo turno", type:"base",img:effect.img,
    transfer:false,system:{changes:[]},duration:{units:"seconds",value:6,expiry:"turnEnd",expired:false},
    flags:{dae:{expiryMode:"delete",specialDuration:["turnEnd"]}}
  }],{rules:String(state.edition)});
}

export function attachedEffect(token,input,rule,choice,createEffect) {
  const {item,level,abilityMod,dc,cancelled}=input;
  const actor=token.actor;
  return withDocumentLock(actor,"rule/"+rule.id, async()=>{
    if(cancelled())return;
    const steps=[...(rule.changes??[])],statuses=[...(rule.statuses??[])];
    if(rule.choice) {
      if(!rule.choice.includes(choice))return;
      if(["blinded","deafened"].includes(choice))statuses.push(choice);
      else if(rule.curse)steps.push(["curse",choice]);
      else steps.push(["trait","dr",choice]);
    }
    const concentrationItem=rule.concentration&&!(rule.curse&&level>=5)?item:undefined;
    if(concentrationItem && !toolkit()?.utils?.effectUtils?.getConcentrationEffect?.(item.actor,item)) {
      throw Error("Concentrazione non disponibile. Verifica gli effetti del lanciatore.");
    }
    const state={...rule.extraState,engine32:true,kind:rule.heroism?"heroism":rule.beacon?"beacon":"supplement",edition:rule.edition,level};
    let seconds=rule.seconds;
    for(const [slot,duration] of Object.entries(rule.durations??{}))if(Number(slot)<=level)seconds=duration;
    if(rule.heroism)state.amount=abilityMod;
    if(rule.repeat)Object.assign(state,{repeat:rule.repeat,dc});
    if(rule.damageSave)Object.assign(state,{damageSave:rule.damageSave,damageAdvantage:!!rule.damageAdvantage,dc});
    if(rule.after)state.after=rule.after;
    if(rule.elementHit){
      const combat=game.combat;
      state.kind="element-hit";state.element=rule.elementHit;
      state.createdTurn=combat?.started?[combat.id,combat.round,combat.turn].join("."):"";
    }
    const changes=effectChanges(steps,token);
    const created=await createEffect(actor,item,{identifier:rule.id,state,seconds,...(rule.label?{name:item.name+" · "+rule.label}:{}),...(rule.elementHit?{name:item.name+" · colpo successivo"}:{}),
      statuses,concentrationItem,effectChanges:changes,specialDuration:rule.expiry??[],macroGroups:rule.beacon||rule.damageSave||rule.extraState?.rollHook?["roll","combat","effect"]:["combat","effect"]});
    if(!created?.length) throw Error("Effetto non applicato");
    if(rule.curse&&level===9)await created[0].update({"duration.value":null});
    if (rule.prone) await toolkit().utils.actorUtils.applyConditions(actor,["prone"]);
    return created;
  });
}
