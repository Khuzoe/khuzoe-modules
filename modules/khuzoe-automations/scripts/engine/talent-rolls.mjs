import {khuzoeLog} from "../diagnostics.mjs";
import {values,mod,norm,prof,turnKey} from "./class-model.mjs";
import {plans} from "../blocks/rolls.mjs";
import {response} from "../blocks/response-events.mjs";
import {activeTalents,affinities,bloodied,doubleBlade,enabled,equipped,fightingStyles} from "./talent-passives.mjs";
import {tagged} from "./subclass-effects.mjs";
import {state,live} from "./spell-tools.mjs";
const rolled=new WeakSet(),prompted=new WeakSet(),turns=new WeakMap();
const features=f=>response("features",{talents:[...f.keys()]});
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
 if(turn&&enabled()&&next>hp&&response("trackHealing",{turn:!!turn,gain:next>hp,enabled:features(activeTalents(a)).fortitude,constitution:mod(a,"con")}))
    healing.set(options,{a,turn,hp});
}
export function recordHealing(a,amount,options){
 const pending=healing.get(options);
 if(!pending)return;
 healing.delete(options);
 const key=response("confirmHealing",{sameActor:a===pending.a,sameTurn:pending.turn===turnKey(),gain:a?.system?.attributes?.hp?.value>pending.hp});
 if(key)once(a,key);
}
const isMelee=(it,act)=>act?.attack?.type?.value?act.attack.type.value==="melee":/M$/.test(it?.system?.type?.value);
const weaponFacts=(it,act)=>({weapon:it?.type==="weapon",melee:isMelee(it,act),heavy:!!it?.system?.properties?.has?.("hvy")});
export function applies(k,it,act){
 return response("applies",{tag:k??null,...weaponFacts(it,act)});
}
function weaponChanges(it,act,fx,style,k,parts){
 const infusion=state(fx.get("chromatic"));
 return response("weapon",{...weaponFacts(it,act),tags:[...fx.keys()],twoWeapon:style.has("two"),
    modifier:mod(it.actor,k),hasModifier:parts.some(v=>String(v).includes("@mod")),
    infused:!!infusion?.weapon&&infusion.weapon===it.id,element:infusion?.element??null});
}
const manip=(r,fn)=>{
 if(r.parts)r.parts=r.parts.map(v=>typeof v==="string"?v.replace(/\b(\d*)d(\d+)\b/gi,fn):v);
};
const minimum=(r,n)=>manip(r,die=>die+"min"+n);
const reroll=(r,n)=>manip(r,die=>die+"r<="+n);
function hitDie(a,f,r){
 const {bountiful,healer,durable}=features(f);
 const policy=plans.runSync("talentRoll.hitDie",{bountiful,healer,durable,constitution:mod(a,"con")});
 if(policy.maximize)manip(r,(_,n,d)=>String(Number(n||1)*Number(d)));
 else if(policy.minimum)minimum(r,policy.minimum);
 if(policy.minimumTotal&&typeof r.parts?.[0]==="string")r.parts[0]="max("+policy.minimumTotal+", "+r.parts[0]+")";
}
function bonusCheck(c,f,p){
 const skill=c.skill??c.skillId,tool=c.tool??c.toolId;
 for(const {base,greater} of response("marks",{talents:[...f.keys()]}).filter(Boolean)){
   const sides=plans.runSync("talentRoll.mark"+base,{
     skill:typeof skill==="string"?skill:null,tool:typeof tool==="string"?tool:null,greater
   });
   if(sides)p.push("1d"+sides);
 }
}
function savingThrow(c,a,f,o,w){
 const source=c.item??w?.item??c.activity?.item;
 const {poisonSave,sunEyes:inherent,antiScry}=features(f);
 const sunEyes=inherent||!!tagged(a,"sunEyes"),resolve=!!tagged(a,"resolve");
 const tempest=source?.type==="spell"&&features(activeTalents(source.actor)).tempest;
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
 const bonus=plans.runSync("talentRoll.finesse",{doubleBlade:doubleBlade(it),ability:typeof k==="string"?k:null,dex:mod(a,"dex"),str:mod(a,"str")});
 if(bonus)p.push(String(bonus));
}
function damage(c,w,it,a,f,k,style,fx){
 const r=c.rolls[0],o=r.options,p=r.parts;
 const feats=features(f);
 if(feats.greaterHealing){
   const spell=norm(it?.system?.identifier);
   for(const heal of c.rolls){
     const n=plans.runSync("talentRoll.healingDice",{greater:true,spell,type:heal.options?.type??null});
     if(n)minimum(heal,n);
   }
 }
 if(!response("damage",{type:o.type??null}))return;
 const melee=isMelee(it,c.subject),weapon=it?.type==="weapon",spell=it?.type==="spell",prop=k=>it?.system?.properties?.has?.(k);
 if(weapon){
    if(style.has("dueling")||style.has("thrown")||style.has("great")){
      const policy=plans.runSync("talentRoll.weapon",{
        melee,two:!!prop("two"),throwable:!!prop("thr"),versatile:!!prop("ver"),bothHands:!!c.versatile,
        dueling:style.has("dueling"),weapons:style.has("dueling")&&melee?equipped(a,"weapon").length:0,
        thrown:style.has("thrown"),great:style.has("great"),modern:feats.modern
      });
      if(policy.bonus)p.push(String(policy.bonus));
      if(policy.minimum)minimum(r,policy.minimum);
      else if(policy.reroll)reroll(r,policy.reroll);
    }
    if(feats.finesse)finesse(a,it,k,p);
    const change=weaponChanges(it,c.subject,fx,style,k,p);
    if(change.damage)p.push(String(change.damage));
    for(const die of change.dice)if(die)p.push(die);
    if(change.ability!==null)p.push(String(change.ability));
    if(change.convert){o.type=change.convert;o.types=[change.convert];}
    const bonus=change.bonus;
    if(bonus)c.rolls.push({parts:[bonus.formula],data:r.data??{},options:{type:bonus.type,types:[bonus.type],
      properties:bonus.magic?["mgc"]:[],critical:{allow:bonus.critical}}});
 }
 const bonus=response("bloodshed",{enabled:feats.bloodshed,bloodied:feats.bloodshed&&bloodied(a),weapon,
   attack:c.subject?.type==="attack"||!!w?.attackRoll,proficiency:prof(a)},{"turn.claim":({key})=>once(a,key)});
 if(bonus)p.push(String(bonus));
 const max=state(fx.get("maximize"));
 if(!spell&&!max?.talentRow)return;
 const affinity=spell?affinities(f):[],maximize=max?.talentRow?max.maxTypes??[]:[];
 for(const roll of c.rolls){
    const policy=response("dice",{type:roll.options?.type??null,spell,flames:feats.flames,affinity,maximize});
    if(policy.reroll)reroll(roll,policy.reroll);
    if(policy.minimum)minimum(roll,policy.minimum);
    if(policy.maximize){
      roll.options.maximize=true;
      manip(roll,(_,n,d)=>String(Number(n||1)*Number(d)));
    }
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
 if(kind==="DeathSave"){if(response("death",{talents:[...f.keys()]}))o.disadvantage=true;return;}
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
 const feats=features(f);
 const attack=plans.runSync("talentRoll.attack",{
     elven:feats.elven,ability:typeof k==="string"?k:null,
     desperate:feats.desperate,bloodied:feats.desperate&&bloodied(a),alluring:feats.alluring,charmed:!!target?.statuses?.has("charmed"),
     opportunity,nimble:opportunity&&features(activeTalents(target)).nimble,
     archery:style.has("archery"),rangedWeapon:weapon&&/R$/.test(it.system.type?.value)
   });
 if(attack?.accuracy)o.elvenAccuracy=true;
 if(attack?.advantage)o.advantage=true;
 if(attack?.disadvantage)o.disadvantage=true;
 if(weapon){
   if(feats.finesse)finesse(a,it,k,p);
   if(attack?.bonus)p.push(String(attack.bonus));
   const change=weaponChanges(it,act,fx,style,k,p);
   if(change.attack)p.push(String(change.attack));
   if(change.advantage)o.advantage=true;
 }
 // Only remove an explicit, isolated range penalty. Never erase simultaneous
 // sources of disadvantage such as a condition, an effect or a GM override.
 const reasons=values(c.disadvantageSources??w?.disadvantageSources);
 if(reasons.length===1){
   const cause=norm(reasons[0]?.id??reasons[0]);
   const ignore=plans.runSync("talentRoll.range",{
     cause,count:reasons.length,weapon,throwable:!!it?.system?.properties?.has?.("thr"),
     sharpshooter:feats.sharpshooter,bomber:feats.bomber,crossbow:feats.crossbow,gunner:feats.gunner,
     revealed:cause==="invisible"&&(fx.has("seeInvisible")||!!tagged(target,"revealed",a))
   });
   if(ignore){o.disadvantage=false;c.disadvantage=false;}
 }
}
export function natural(kind,rolls,detail){
 const roll=rolls?.[0],act=detail?.subject,a=act?.item?.actor??act;
 if(!enabled()||!roll||!a?.isOwner||prompted.has(roll))return;
 const die=roll.dice?.find(d=>d.faces===20)?.results?.find(r=>r.active!==false&&!r.discarded)?.result;
 if(!Number.isFinite(die))return;
 prompted.add(roll);
 const f=activeTalents(a);
 const notes=response("natural",{kind,die,talents:[...f.keys()]}).filter(Boolean).map(row=>f.get(row).name);
 if(notes.length)khuzoeLog.info("Khuzoe · "+die+" naturale · "+notes.join(", "));
}
export function calculate(a,damages,options={}){
 if(!enabled()||options.ignore===true||!Array.isArray(damages))return;
 const f=activeTalents(a);
 const item=options.item??options.workflow?.item??options.activity?.item;
 const from=activeTalents(item?.actor),spell=item?.type==="spell";
 const feats=features(f);
 let armor=feats.armor?plans.runSync("talentRoll.armor",{
   heavy:equipped(a,"equipment").some(t=>t.system.type?.value==="heavy"),spell
 }):0;
 const affinity=affinities(from),talents=[...from.keys()],identifier=norm(item?.system?.identifier);
 let used=false;
 for(const t of damages){
   if(t.value<=0)continue;
   if(feats.fortitude||feats.bountiful){
     const turn=turnKey();
     const bonus=plans.runSync("talentRoll.restore",{
       type:t.type??null,fortitude:feats.fortitude,bountiful:feats.bountiful,constitution:mod(a,"con"),used,
       eligible:options.only!=="damage"&&options.invertHealing!==false&&(!turn||turns.get(a)?.get("fortitude")!==turn)
     });
     if(bonus){t.value+=bonus;if(t.type==="healing")used=true;}
   }
   if(armor&&Number.isFinite(t.value)){
     const amount=plans.runSync("talentRoll.physical",{type:t.type??null,budget:armor,amount:t.value,
       magical:!!(t.properties?.has?.("mgc")||item?.system?.properties?.has?.("mgc")||item?.system?.magicalBonus)});
     armor-=amount;t.value-=amount;
   }
   if(talents.length&&response("ignore",{type:t.type??null,talents,affinity,spell,identifier})){
      const ignore=options.ignore??={};
      if(ignore.resistance!==true)(ignore.resistance??=new Set()).add(t.type);
   }
 }
}
