import {khuzoeLog} from "../diagnostics.mjs";
import {values,mod,norm,prof,turnKey} from "./class-model.mjs";
import {plans,markSkills} from "../blocks/rolls.mjs";
import {activeTalents,affinities,bloodied,doubleBlade,enabled,equipped,fightingStyles} from "./talent-passives.mjs";
import {tagged} from "./subclass-effects.mjs";
import {state,live} from "./spell-tools.mjs";
const rolled=new WeakSet(),prompted=new WeakSet(),turns=new WeakMap();
const physical=new Set(["bludgeoning","piercing","slashing"]);
function once(a,key){
 const turn=turnKey();if(!turn)return true;
 if(!turns.has(a))turns.set(a,new Map());
 if(turns.get(a).get(key)===turn)return false;
 turns.get(a).set(key,turn);return true;
}
// The system calculates previews and may cancel before actually applying a heal.
// Resolve the allowance only on confirmed HP gain, even if Midi rebuilt the options.
const healing=new WeakMap();
export function pendingHealing(a,amount,updates,options){
 if(!options||typeof options!=="object")return;
 healing.delete(options);
 const turn=turnKey(),hp=a?.system?.attributes?.hp?.value;
 const next=updates?.["system.attributes.hp.value"]??updates?.system?.attributes?.hp?.value;
 if(turn&&enabled()&&next>hp&&activeTalents(a).has(144)&&mod(a,"con")>0)
    healing.set(options,{a,turn,hp});
}
export function recordHealing(a,amount,options){
 const pending=healing.get(options);
 if(!pending)return;
 healing.delete(options);
 if(a===pending.a&&pending.turn===turnKey()&&a.system.attributes.hp.value>pending.hp)once(a,"fortitude");
}
const isMelee=(it,act)=>act?.attack?.type?.value?act.attack.type.value==="melee":/M$/.test(it?.system?.type?.value);
export function applies(k,it,act){
 if(it?.type!=="weapon")return false;
 const melee=isMelee(it,act);
 if(k==="powerSwing")return melee&&it.system.properties?.has?.("hvy");
 if(k==="powerShot")return !melee;
 return ["offhand","rally","precise","radiant"].includes(k);
}
const manip=(r,fn)=>{
 if(r.parts)r.parts=r.parts.map(v=>typeof v==="string"?v.replace(/\b(\d*)d(\d+)\b/gi,fn):v);
};
const minimum=(r,n)=>manip(r,die=>die+"min"+n);
const reroll=(r,n)=>manip(r,die=>die+"r<="+n);
function hitDie(a,f,r){
 if(!f.has(215)&&!f.has(230)&&!f.has(24))return;
 const policy=plans.runSync("talentRoll.hitDie",{
   bountiful:f.has(215),healer:f.has(230),durable:f.has(24),constitution:mod(a,"con")
 });
 if(policy.maximize)manip(r,(_,n,d)=>String(Number(n||1)*Number(d)));
 else if(policy.minimum)minimum(r,policy.minimum);
 if(policy.minimumTotal&&typeof r.parts?.[0]==="string")r.parts[0]="max("+policy.minimumTotal+", "+r.parts[0]+")";
}
function bonusCheck(c,f,p){
 const skill=c.skill??c.skillId,tool=c.tool??c.toolId;
 for(let k=0;k<markSkills.length;k++){
   if(!f.has(k+192))continue;
   const sides=plans.runSync("talentRoll.mark"+(k+192),{
     skill:typeof skill==="string"?skill:null,tool:typeof tool==="string"?tool:null,greater:f.has(k+240)
   });
   if(sides)p.push("1d"+sides);
 }
}
function savingThrow(c,a,f,o,w){
 const source=c.item??w?.item??c.activity?.item;
 const poisonSave=f.has(81),sunEyes=f.has(267)||!!tagged(a,"sunEyes"),resolve=!!tagged(a,"resolve"),antiScry=f.has(212);
 const tempest=source?.type==="spell"&&activeTalents(source.actor).has(228);
 if(!poisonSave&&!sunEyes&&!resolve&&!antiScry&&!tempest)return;
 const against=id=>c.condition===id||values(source?.effects).some(e=>e.statuses?.has?.(id));
 const types=tempest?values((w?.activity??c.activity)?.damage?.parts).flatMap(part=>values(part.types)):[];
 const save=plans.runSync("talentRoll.save",{
   poisonSave,sunEyes,resolve,antiScry,tempest,
   poisoned:poisonSave&&against("poisoned"),blind:sunEyes&&against("blinded"),
   charmed:resolve&&against("charmed"),frightened:resolve&&against("frightened"),
   scrying:antiScry&&norm(source?.system?.identifier)==="scrying",thunder:types.includes("thunder"),lightning:types.includes("lightning")
 });
 if(save.advantage)o.advantage=true;
 if(save.disadvantage)o.disadvantage=true;
}
function finesse(a,it,k,p){
 if(!doubleBlade(it)||k!=="str")return;
 const bonus=plans.runSync("talentRoll.finesse",{doubleBlade:true,ability:k,dex:mod(a,"dex"),str:mod(a,"str")});
 if(bonus)p.push(String(bonus));
}
function damage(c,w,it,a,f,k,style,fx){
 const r=c.rolls[0],o=r.options,p=r.parts;
 if(f.has(243)){
   const spell=norm(it?.system?.identifier);
   for(const heal of c.rolls){
     const n=plans.runSync("talentRoll.healingDice",{greater:true,spell,type:heal.options?.type??null});
     if(n)minimum(heal,n);
   }
 }
 if(["temphp","healing"].includes(o.type))return;
 const melee=isMelee(it,c.subject),weapon=it?.type==="weapon",spell=it?.type==="spell",prop=k=>it?.system?.properties?.has?.(k);
 const active=key=>fx.has(key)&&applies(key,it,c.subject);
 if(spell){
   const types=affinities(f);
   for(const roll of c.rolls){
     const type=roll.options?.type;
     if(type==="fire"&&f.has(74))reroll(roll,1);
     if(types.includes(type))minimum(roll,2);
   }
 }
 if(weapon){
    if(style.has("dueling")||style.has("thrown")||style.has("great")){
      const policy=plans.runSync("talentRoll.weapon",{
        melee,two:!!prop("two"),throwable:!!prop("thr"),versatile:!!prop("ver"),bothHands:!!c.versatile,
        dueling:style.has("dueling"),weapons:style.has("dueling")&&melee?equipped(a,"weapon").length:0,
        thrown:style.has("thrown"),great:style.has("great"),modern:f.has(117)
      });
      if(policy.bonus)p.push(String(policy.bonus));
      if(policy.minimum)minimum(r,policy.minimum);
      else if(policy.reroll)reroll(r,policy.reroll);
    }
    if(f.has(94))finesse(a,it,k,p);
    if(active("powerSwing")||active("powerShot"))p.push("10");
    if(active("precise"))p.push("1d8");
    if(active("rally"))p.push("1d8");
    if(active("offhand")&&style.has("two")&&!p.some(v=>String(v).includes("@mod")))p.push(String(Math.max(0,mod(a,k))));
    if(active("radiant")){o.type="radiant";o.types=["radiant"];}
    const infusion=state(fx.get("chromatic"));
    if(infusion?.weapon&&infusion.weapon===it.id&&infusion.element)c.rolls.push({parts:["1d4"],data:r.data??{},options:{type:infusion.element,types:[infusion.element],properties:["mgc"],critical:{allow:true}}});
 }
 if(f.has(214)&&bloodied(a)&&(weapon||c.subject?.type==="attack"||w?.attackRoll)&&once(a,"bloodshed"))p.push(String(prof(a)));
 const max=state(fx.get("maximize"));
 if(max?.talentRow)for(const roll of c.rolls)if(max.maxTypes?.includes(roll.options?.type)){
    roll.options.maximize=true;
    manip(roll,(_,n,d)=>String(Number(n||1)*Number(d)));
 }
}
// A single config may pass through multiple preRoll hooks for skills and saves.
export function talentRoll(kind,c){
 const r=c?.rolls?.[0],act=c?.subject,w=c?.workflow??act?.workflow;
 const it=act?.item,a=it?.actor??act;
 if(!enabled()||!r||!a?.system||rolled.has(c)||w?.aborted||w?.workflowOptions?.khuzoeInternalActivity)return;
 rolled.add(c);
 const f=activeTalents(a),o=r.options??={},p=r.parts??=[],k=c.ability??c.abilityId??act.ability;
 if(kind==="HitDie")return hitDie(a,f,r);
 if(kind==="DeathSave"){if(f.has(211))o.disadvantage=true;return;}
 if(kind==="SavingThrow"||kind==="Concentration")return savingThrow(c,a,f,o,w,p,k);
 if(kind!=="Attack"&&kind!=="Damage")return bonusCheck(c,f,p);
 const style=fightingStyles(a,f),fx=new Map();
 for(const e of values(a.effects)){
    const s=state(e);
    if(s?.talentRow&&live(e))for(const tag of s.subTags??[])fx.set(tag,e);
 }
 if(kind==="Damage")return damage(c,w,it,a,f,k,style,fx);
 const targets=values(w?.targets??game.user?.targets).map(t=>t.actor).filter(Boolean);
 const target=targets.length===1?targets[0]:null;
 const opportunity=!!target&&!!(c.isOpportunityAttack||w?.isOpportunityAttack);
 const weapon=it?.type==="weapon";
 const attack=f.has(68)||f.has(259)||f.has(264)||opportunity||style.has("archery")
   ?plans.runSync("talentRoll.attack",{
     elven:f.has(68),ability:typeof k==="string"?k:null,
     desperate:f.has(259),bloodied:f.has(259)&&bloodied(a),alluring:f.has(264),charmed:!!target?.statuses?.has("charmed"),
     opportunity,nimble:opportunity&&activeTalents(target).has(128),
     archery:style.has("archery"),rangedWeapon:weapon&&/R$/.test(it.system.type?.value)
   }):null;
 if(attack?.accuracy)o.elvenAccuracy=true;
 if(attack?.advantage)o.advantage=true;
 if(attack?.disadvantage)o.disadvantage=true;
 if(weapon){
   if(f.has(94))finesse(a,it,k,p);
   if(attack?.bonus)p.push(String(attack.bonus));
   if(["powerSwing","powerShot"].some(key=>fx.has(key)&&applies(key,it,act)))p.push("-5");
   if(fx.has("precise"))o.advantage=true;
 }
 // Only remove an explicit, isolated range penalty. Never erase simultaneous
 // sources of disadvantage such as a condition, an effect or a GM override.
 const reasons=values(c.disadvantageSources??w?.disadvantageSources);
 if(reasons.length===1){
   const cause=norm(reasons[0]?.id??reasons[0]);
   const ignore=plans.runSync("talentRoll.range",{
     cause,count:reasons.length,weapon,throwable:!!it?.system?.properties?.has?.("thr"),
     sharpshooter:f.has(14),bomber:f.has(231),crossbow:f.has(21),gunner:f.has(80),
     revealed:cause==="invisible"&&(fx.has("seeInvisible")||!!tagged(target,"revealed",a))
   });
   if(ignore){o.disadvantage=false;c.disadvantage=false;}
 }
}
export function natural(kind,rolls,detail){
 const roll=rolls?.[0],act=detail?.subject,a=act?.item?.actor??act;
 if(!enabled()||!roll||!a?.isOwner||prompted.has(roll))return;
 const die=roll.dice?.find(d=>d.faces===20)?.results?.find(r=>r.active!==false&&!r.discarded)?.result;
 if(die!==1&&die!==20)return;
 prompted.add(roll);
 const f=activeTalents(a),notes=[];
 if(die===1)for(const row of [204,205,206,207,210,212])if(f.has(row))notes.push(f.get(row).name);
 if(f.has(61)&&["Attack","SavingThrow"].includes(kind))notes.push(f.get(61).name);
 if(kind==="Attack"&&die===20&&f.has(135))notes.push(f.get(135).name);
 if(notes.length)khuzoeLog.info("Khuzoe · "+die+" naturale · "+notes.join(", "));
}
export function calculate(a,damages,options={}){
 if(!enabled()||options.ignore===true||!Array.isArray(damages))return;
 const f=activeTalents(a);
 const item=options.item??options.workflow?.item??options.activity?.item;
 const from=activeTalents(item?.actor),spell=item?.type==="spell";
 let armor=f.has(10)?plans.runSync("talentRoll.armor",{
   heavy:equipped(a,"equipment").some(t=>t.system.type?.value==="heavy"),spell
 }):0;
 const affinity=affinities(from);
 let used=false;
 for(const t of damages){
   if(t.value<=0)continue;
   if((t.type==="healing"&&f.has(144))||(t.type==="temphp"&&f.has(215))){
     const turn=turnKey();
     const bonus=plans.runSync("talentRoll.restore",{
       type:t.type,fortitude:f.has(144),bountiful:f.has(215),constitution:mod(a,"con"),used,
       eligible:options.only!=="damage"&&options.invertHealing!==false&&(!turn||turns.get(a)?.get("fortitude")!==turn)
     });
     if(bonus){t.value+=bonus;if(t.type==="healing")used=true;}
   }
   if(armor&&physical.has(t.type)){
     const amount=plans.runSync("talentRoll.physical",{type:t.type,budget:armor,amount:t.value,
       magical:!!(t.properties?.has?.("mgc")||item?.system?.properties?.has?.("mgc")||item?.system?.magicalBonus)});
     armor-=amount;t.value-=amount;
   }
   if(physical.has(t.type)&&from.has(135)||t.type==="poison"&&from.has(91)||t.type==="radiant"&&from.has(262)||
     t.type==="necrotic"&&from.has(211)&&norm(item?.system.identifier)==="chilltouch"||spell&&affinity.includes(t.type)){
      const ignore=options.ignore??={};
      if(ignore.resistance!==true)(ignore.resistance??=new Set()).add(t.type);
   }
 }
}
