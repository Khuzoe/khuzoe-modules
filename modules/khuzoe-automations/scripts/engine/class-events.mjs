import {prepareTalents,protectedByTalent} from "./talent-events.mjs";
import {prepareSubclass,subclassEvasion,subclassConcentration,subclassAvoidance} from "./subclass-events.mjs";
import {definition,ownerClass,featureLevel,level,values,scope,mod,norm,monkSpeed,martialDie,spellClass,matchingEffect,turnKey} from "./class-model.mjs";
import {single,recover,rechargeAtRest} from "./class-resources.mjs";
import {state,live,discard,advance} from "./spell-tools.mjs";
import {restoreGroup} from "./restoration.mjs";

let enabled=()=>false;
export const choice=f=>f?.flags?.[scope]?.classChoice??{};
const report=e=>console.warn("Khuzoe | Privilegio di classe",e);
const studied=new WeakMap(),rolled=new WeakSet(),finished=new WeakSet();
const alive=a=>!["unconscious","incapacitated","stunned","paralyzed","petrified","dead"].some(s=>a?.statuses?.has(s));
export function features(a){
 const out=new Map();
 if(!a||!enabled())return out;
 for(const f of values(a.itemTypes?.feat??a.items)){
   const s=definition(f);
   if(!s||f.disabled||f.isSuppressed||f.flags?.[scope]?.manualOnly||!enabled(f,s))continue;
   out.set(s.id,f);
   if(["order","strikeChoice","deft"].includes(s.op)&&choice(f).option)out.set(choice(f).option,f);
 }
 return out;
}
const equipment=a=>values(a.itemTypes?.equipment??a.items).filter(t=>t.type==="equipment"&&t.system.equipped).map(t=>t.system.type?.value);
const armed=a=>values(a.itemTypes?.weapon??a.items).filter(t=>t.type==="weapon"&&t.system.equipped);
const boost=(obj,k,n)=>{if(obj&&Number(obj[k]??0)<n)obj[k]=n;};
const style=set=>choice(set.get("fighting-style")).option;
const add=(obj,k,value)=>{if(obj)obj[k]=obj[k]?[obj[k],value].join(" + "):String(value);};
const noArmor=e=>!e.some(x=>["light","medium","heavy","shield"].includes(x));
// Run on prepared data only, once per preparation, before derived AC & skills.
// No updates, dynamic evaluation of expressions, or persistent item mutation.
export function prepareClass(a){
 const set=features(a);
 if(!set.size)return;
 const s=a.system,e=equipment(a),ac=s.attributes?.ac,m=s.attributes?.movement;
 const naked=noArmor(e),heavy=e.includes("heavy"),armored=heavy||e.includes("light")||e.includes("medium");
 const unarmored=set.get("unarmored-defense");
 if(unarmored&&!armored&&["default",""].includes(ac?.calc)){
   const cls=ownerClass(unarmored);
   if(cls==="barbarian")ac.calc="unarmoredBarb";
   if(cls==="monk"&&naked)ac.calc="unarmoredMonk";
 }
 if(style(set)==="defense"&&armored)add(ac,"bonus",1);
 for(const id of ["infuse-item","replicate-magic-item"]){
   const b=choice(set.get(id)),t=b.item&&a.items?.get?.(b.item);
   if(t?.type==="equipment"&&t.system.equipped&&b.bonus&&!t.system.armor?.magicalBonus)add(ac,"bonus",b.bonus);
 }
 const monk=set.get("unarmored-movement");
 const roving=(set.has("roving")||set.has("roving-2014"))&&!heavy;
 const feet=(set.has("fast-movement")&&!heavy?10:0)+(monk&&naked?monkSpeed(featureLevel(monk)):0)+(roving?set.has("roving")?10:5:0);
 if(m&&feet&&m.walk>0){
    m.walk=Number(m.walk)+feet*(m.units==="m"?.3:1);
    if(roving)for(const mode of ["climb","swim"])boost(m,mode,m.walk);
 }
 for(const f of set.values()){
   const c=choice(f),op=definition(f)?.op;
   if(op==="ability")for(const k of c.stats??[]){
     const stat=s.abilities?.[k];
     if(stat&&Number.isFinite(stat.value))stat.value++;
   }
   if(["expertise","proficiency","deft"].includes(op))for(const k of c.skills??[])boost(s.skills?.[k],"value",op==="proficiency"?1:2);
   if(op==="sharp"&&c.stat)boost(s.abilities?.[c.stat],"proficient",1);
 }
 if(set.has("tool-expertise"))for(const tool of Object.values(s.tools??{}))if(tool.value===1)tool.value=2;
 if(set.has("protector")||set.has("warden")){
   s.traits?.weaponProf?.value?.add?.("mar");
   s.traits?.armorProf?.value?.add?.(set.has("protector")?"hvy":"med");
 }
 if(set.has("magician")||set.has("thaumaturge")){
   const n=Math.max(1,Math.floor((Number(s.abilities?.wis?.value??10)-10)/2));
   for(const k of ["arc",...(set.has("magician")?["nat"]:[]),...(set.has("thaumaturge")?["rel"]:[])])add(s.skills?.[k]?.bonuses,"check",n);
 }
 for(const [id,delta] of [["indomitable",2],["second-wind",2]]){
   if(!set.has(id+"-improvement"))continue;
   const f=values(a.items).find(t=>norm(t.system?.identifier)===norm(id));
   if(f?.system?.uses&&Number(f.system.uses.max)===1)f.system.uses.max=delta;
 }
}
export function classEvasion(w,t,abilities){
 return (w.saveActivity?.damage?.onSave??w.activity?.damage?.onSave)==="half"&&(
    values(abilities).includes("dex")&&(features(t?.actor).has("evasion")||subclassEvasion(t?.actor))||subclassAvoidance(w,t?.actor));
}
const mark=(a,t)=>values(t?.actor?.effects).some(e=>live(e)&&(
 state(e)?.identifier==="hunters-mark"||norm(e.name)==="huntersmark")&&e.origin?.startsWith(a.uuid+"."));
const target=w=>values(w?.targets??globalThis.game?.user?.targets).map(t=>t.document??t);
const unarmed=it=>it?.system?.type?.value==="unarmed"||["unarmedstrike","unarmed"].includes(norm(it?.system?.identifier));
const martial=(a,it,f)=>unarmed(it)||choice(f.get("dedicated-weapon")).item===it?.id&&!!it?.id||
 (["simpleM","simplem"].includes(it?.system?.type?.value)&&!it.system.properties?.has?.("two")&&!it.system.properties?.has?.("hvy"))||it?.system?.type?.baseItem==="shortsword";
const itemChoice=(a,id)=>values(a.items).filter(t=>t.flags?.[scope]?.classChoice?.item===id&&definition(t)&&!t.flags?.[scope]?.manualOnly&&enabled(t,definition(t))).map(choice);
const named=(a,id)=>values(a?.effects).find(e=>live(e)&&state(e)?.classKind===id);
export const protectedConcentration=a=>protectedByTalent(a)||subclassConcentration(a)||features(a).has("focused-casting")||features(a).has("relentless-hunter")&&values(a.concentration?.items).some(t=>norm(t.system?.identifier)==="huntersmark");
export function classRoll(kind,c){
 const r=c?.rolls?.[0],act=c?.subject,w=c?.workflow??act?.workflow;
 if(!enabled()||!r||rolled.has(c)||w?.aborted)return;
 const it=act?.item,a=it?.actor??act;
 if(!a?.system)return;
 rolled.add(c);
 const f=features(a),o=r.options??={},p=r.parts??=[],k=c.ability??c.abilityId;
 if(kind==="save"){
   if(k==="dex"&&f.has("danger-sense")&&alive(a)&&!a.statuses?.has("blinded")&&!a.statuses?.has("deafened")&&c.visible!==false)o.advantage=true;
   if(f.has("lands-stride")&&["entangle","plantgrowth","ensnaringstrike","wrathofnature","graspingvine"].includes(norm((c.item??w?.item)?.system?.identifier)))o.advantage=true;
   if(f.has("soul-of-artifice")){
     const n=values(a.items).filter(t=>t.system?.attuned).length;
     if(n)p.push(String(n));
   }
   if(named(a,"countercharm")&&["charmed","frightened"].some(id=>c.condition===id||values((w?.item??c.item)?.effects).some(e=>e.statuses?.has?.(id))))o.advantage=true;
   return;
 }
 if(kind==="check"||kind==="skill"){
   if(f.has("indomitable-might")&&k==="str"){
     const base=Number(a.system.abilities.str.value);
     const bonus=p.reduce((v,s)=>v+Number(r.data?.[String(s).replace(/^@/,"")]??s),0);
     if(base)o.minimum=Math.max(o.minimum??0,base-(p.length&&Number.isFinite(bonus)?bonus:mod(a,k)));
   }
   return;
 }
 const ts=target(w),melee=act?.attack?.type?.value==="melee",weapon=it?.type==="weapon"||act?.attack?.type?.classification==="weapon";
 const canUseMartial=martial(a,it,f)&&noArmor(equipment(a))&&!w?.workflowOptions?.khuzoeInternalActivity;
 const dex=canUseMartial&&(f.has("martial-arts")||f.has("dexterous-attacks"))&&act.ability==="str"&&mod(a,"dex")>mod(a,"str");
 const extras=it?.id?itemChoice(a,it.id):[];
 if(kind==="attack"){
   if(dex)p.push(String(mod(a,"dex")-mod(a,"str")));
   if(weapon&&style(f)==="archery"&&String(it.system.type?.value).endsWith("R"))p.push("2");
   if(weapon&&choice(f.get("martial-role")).option==="attacker")p.push("2");
   if(weapon)for(const x of extras)if(x.bonus)p.push(String(x.bonus));
   if(it?.type==="spell"&&spellClass(it)==="sorcerer"&&named(a,"innate"))o.advantage=true;
   const miss=studied.get(a);
   if(ts.length===1&&(f.has("precise-hunter")&&mark(a,ts[0])||f.has("studied-attacks")&&miss?.uuid===ts[0].uuid&&miss?.until>=Number(globalThis.game?.time?.worldTime??0)))o.advantage=true;
   if(ts.some(t=>alive(t.actor)&&features(t.actor).has("elusive")))o.advantage=false;
   return;
 }
 if(kind!=="damage")return;
 const healing=o.type==="healing";
 if(it?.type==="spell"&&o.type!=="temphp"){
   const cls=spellClass(it),cantrip=Number(it.system.level)===0;
   const ab=a.system.attributes.spellcasting??"int";
   let n=0;
   if(!healing&&cantrip){
     const key=cls==="cleric"?"potent-spellcasting":cls==="druid"?"potent-spellcasting":null;
     if(key&&f.has(key))n=mod(a,"wis");
     else if(f.has("potent-cantrips")&&ownerClass(f.get("potent-cantrips"))==="spellcaster-sidekick")n=mod(a,ab);
   }
   if(it.system.school&&choice(f.get("empowered-spells")).school===it.system.school)n+=mod(a,ab);
   if(n)p.push(String(n));
   const meta=named(a,"transmute");
   if(meta&&!healing&&["acid","cold","fire","lightning","poison","thunder"].includes(o.type)){
      o.type=state(meta).damageType;o.types=[o.type];
   }
   return;
 }
 if(!weapon||healing)return;
 if(dex)p.push(String(mod(a,"dex")-mod(a,"str")));
 const addDie=(parts,type)=>c.rolls.push({parts:[parts],data:{},options:{type,types:[type],properties:["mgc"],critical:{allow:true}}});
 if(melee&&((f.has("improved-divine-smite")&&!unarmed(it))||f.has("radiant-strikes")))addDie("1d8","radiant");
 if(melee){
   const b=[...f].filter(([id])=>id.startsWith("brutal-critical"));
   const count=Math.max(0,...b.map(([id,item])=>Number(id.match(/-(\d)-/)?.[1])||1+Number(featureLevel(item)>=13)+Number(featureLevel(item)>=17)));
   if(count){const crit=o.critical??={};crit.bonusDice=Math.max(crit.bonusDice??0,count);}
   if(style(f)==="dueling"&&!it.system.properties?.has?.("two")&&armed(a).length===1)p.push("2");
 }
 if(!melee&&style(f)==="thrown"&&it.system.properties?.has?.("thr"))p.push("2");
 let magic=unarmed(it)&&f.has("ki-empowered-strikes");
 for(const x of extras)if(x.bonus){p.push(String(x.bonus));magic=true;}
 if(magic)o.properties=[...new Set([...(o.properties??[]),"mgc"])];
 const arts=f.get("martial-arts-die")??f.get("martial-arts");
 if(canUseMartial&&arts&&typeof p[0]==="string"){
   const die=martialDie(featureLevel(arts),!!f.get("martial-arts-die"));
   p[0]=p[0].replace(/^1d(4|6|8|10|12)\b/,(_,n)=>"1d"+Math.max(Number(n),die)).replace(/^1(?=\s*(?:\+|$))/,"1d"+die);
 }
 if(w?.hitTargets?.size===1){
   const t=values(w.hitTargets)[0];
   const e=values(t?.actor?.effects).find(e=>live(e)&&state(e)?.classKind==="favored"&&e.origin?.startsWith(a.uuid+"."));
   const turn=turnKey();
   if(e&&(!turn||turn!==state(e).turn)&&(!turn||game.combat.combatant?.actor?.uuid===a.uuid)){
     p.push("1d"+state(e).die);
     if(turn)void advance(e,{turn}).catch(report);
   }
 }
}
export async function classFinished(w){
 if(!enabled()||!w||w.aborted||finished.has(w))return;
 if(!w.attackRoll&&norm(w.item.system?.identifier)!=="patientdefense"&&w.item.type!=="spell")return;
 finished.add(w);
 const a=w.item.actor,set=w.attackRoll||w.item.type==="feat"?features(a):new Map(),id=norm(w.item.system?.identifier);
 if(w.attackRoll&&set.has("studied-attacks")){
   const ts=target(w);
   if(ts.length===1){
     if(!w.hitTargets?.size)studied.set(a,{uuid:ts[0].uuid,until:Number(game.time?.worldTime??0)+6});
     else if(studied.get(a)?.uuid===ts[0].uuid)studied.delete(a);
   }
 }
 if(id==="patientdefense"&&set.has("heightened-focus")&&w.token){
   await restoreGroup({item:w.item,targets:[w.token],cancelled:()=>w.aborted,instance:w},"2d"+martialDie(level(a,"monk"),true),"temphp");
 }
 if(w.item.type==="spell"){
   for(const e of values(a.effects)){
     if(["transmute","extend","quick","careful","distant","subtle","twin"].includes(state(e)?.classKind)&&live(e))await discard(e);
   }
 }
}
export async function onInitiative(a){
 const set=features(a);
 for(const [id,key,n] of [["perfect-self","ki",4],["perfect-focus","ki",4],["superior-inspiration","bardic",1]]){
   const item=set.get(id);
   if(!item)continue;
   const f=single(a,key,item);
   if(!f||id!=="perfect-focus"&&Number(f.system.uses.value)>0)continue;
   await recover(a,f,n,n);
 }
}
const configured=new WeakSet();
export function classUse(act,usage){
 const it=act?.item,a=it?.actor;
 if(!a||!enabled())return;
 const stored=a.items?.get?.(it.id)?.system.activities?.get?.(act.id);
 if(it.type==="spell"&&stored&&stored!==act&&!usage?.workflow?.workflowOptions?.khuzoeInternalActivity&&!configured.has(act)){
   configured.add(act);
   if(spellClass(it)==="sorcerer"&&named(a,"innate")&&act.save?.dc!==stored.save?.dc&&typeof act.save?.dc?.value==="number")act.save.dc.value+=1;
   if(named(a,"quick")&&act.activation!==stored.activation&&act.activation?.type==="action")act.activation.type="bonus";
   if(named(a,"extend")&&act.duration!==stored.duration&&Number(act.duration?.value)>0&&["minute","hour"].includes(act.duration.units)){
     act.duration.value=String(Math.min(act.duration.units==="hour"?24:1440,2*Number(act.duration.value)));
   }
   if(named(a,"distant")&&act.range!==stored.range&&act.range&&Number(act.range.value)>0)act.range.value=Number(act.range.value)*2;
 }
 if(norm(it.system.identifier)!=="wildshape")return;
 const f=features(a);
 if(norm(it.system.identifier)==="wildshape"&&f.has("archdruid")&&usage?.consume)usage.consume.resources=false;
}
export function registerClassEvents(allowed){
 enabled=allowed;
 if(!globalThis.Hooks?.on)return;
 const hook=(name,fn)=>Hooks.on(name,(...args)=>{
   try{const task=fn(...args);if(task?.catch)void task.catch(report);}catch(e){report(e);}
 });
 if(globalThis.libWrapper?.register&&globalThis.CONFIG?.Actor?.documentClass?.prototype?.applyActiveEffects){
   try{libWrapper.register(scope,"CONFIG.Actor.documentClass.prototype.applyActiveEffects",function(wrapped,phase,...args){
      const result=wrapped(phase,...args);
      if(phase==="initial"&&enabled())try{prepareClass(this);prepareSubclass(this);prepareTalents(this);}catch(e){report(e);}
      return result;
   },"WRAPPER");}catch(e){report(e);}
 }
 for(const [key,kind] of Object.entries({SavingThrow:"save",AbilityCheck:"check",Skill:"skill",Attack:"attack",Damage:"damage"}))
   hook("dnd5e.preRoll"+key+"V2",c=>classRoll(kind,c));
 hook("dnd5e.preUseActivity",classUse);
 hook("preUpdateActor",(a,d,opt)=>{
   const hp=d.system?.attributes?.hp,old=a.system?.attributes?.hp;
   if(opt&&hp&&old&&(hp.value<old.value||hp.temp<old.temp)&&Number(hp.value??old.value)>0&&protectedConcentration(a)){
      opt.noConcentrationCheck=true;(opt.dnd5e??={}).concentrationCheck=false;
   }
 });
 hook("dnd5e.restCompleted",(a,result)=>{if(enabled())return rechargeAtRest(a,result,features(a));});
 hook("combatStart",async c=>{
   if(!enabled()||!game.user.isGM||game.users?.activeGM&&game.user!==game.users.activeGM)return;
   for(const a of new Set(values(c.combatants).map(it=>it.actor).filter(Boolean)))await onInitiative(a);
 });
 hook("updateToken",async(t,d,opt,user)=>{
   if(!enabled()||user!==game.user.id||!t.actor||!(["x","y","elevation"].some(k=>k in d)))return;
   const hidden=named(t.actor,"hide");if(hidden)await discard(hidden);
 });
}
export function classCareful(w){
 if(!enabled()||w?.aborted||w?.item?.type!=="spell"||!w.failedSaves?.size)return;
 const ids=state(named(w.item.actor,"careful"))?.selected;
 if(!Array.isArray(ids))return;
 for(const t of values(w.failedSaves))if(ids.includes(t.actor?.uuid)){
   w.failedSaves.delete(t);(w.saves??=new Set()).add(t);
 }
}
