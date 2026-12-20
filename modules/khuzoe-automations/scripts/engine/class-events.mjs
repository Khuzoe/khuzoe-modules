import {prepareGear,includesDivineSmite} from "../mf-gear-passive.mjs";
import {plans,aliasChoices,rollEvents} from "../blocks/classes.mjs";
import {prepareTalents,protectedByTalent} from "./talent-events.mjs";
import {prepareSubclass,subclassEvasion,subclassConcentration,subclassAvoidance} from "./subclass-events.mjs";
import {definition,ownerClass,featureLevel,level,values,scope,mod,norm,martialDie,spellClass,turnKey} from "./class-model.mjs";
import {single,recover,rechargeAtRest} from "./class-resources.mjs";
import {state,live,discard,advance} from "./spell-tools.mjs";
import {restoreGroup} from "./restoration.mjs";

let enabled=()=>false;
const compute=(name,input,ports)=>plans.runSync("class."+name,input,ports);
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
   if(aliasChoices.has(s.id)&&choice(f).option)out.set(choice(f).option,f);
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
 const monk=set.get("unarmored-movement"), ids=[...set.keys()];
 const armor=compute("armor",{features:ids,heavy,armored,unarmored:naked,metric:m?.units==="m",
   style:style(set)??null,defense:unarmored?ownerClass(unarmored)??null:null,rank:monk?featureLevel(monk):0});
 if(armor.calc&&["default",""].includes(ac?.calc))ac.calc=armor.calc;
 if(armor.armorBonus)add(ac,"bonus",armor.armorBonus);
 for(const id of ["infuse-item","replicate-magic-item"]){
   const b=choice(set.get(id)),t=b.item&&a.items?.get?.(b.item);
   if(!t||!b.bonus)continue;
   const amount=compute("armor.bonus",{equipment:t.type==="equipment",equipped:!!t.system.equipped,bonus:b.bonus,magical:!!t.system.armor?.magicalBonus});
   if(amount)add(ac,"bonus",amount);
 }
 if(m&&armor.speed&&m.walk>0){
    m.walk=Number(m.walk)+armor.speed;
    for(const mode of armor.modes)boost(m,mode,m.walk);
 }
 for(const f of set.values()){
   const c=choice(f),op=definition(f)?.op;
   if(!["ability","expertise","proficiency","deft","sharp"].includes(op))continue;
   const bonus=compute("choiceBonus",{kind:op});
   if(bonus.ability)for(const k of c.stats??[]){
     const stat=s.abilities?.[k];
     if(stat&&Number.isFinite(stat.value))stat.value+=bonus.ability;
   }
   if(bonus.skill)for(const k of c.skills??[])boost(s.skills?.[k],"value",bonus.skill);
   if(bonus.save&&c.stat)boost(s.abilities?.[c.stat],"proficient",bonus.save);
 }
 compute("training",{features:ids,wisdom:Number(s.abilities?.wis?.value??10)||0},{
   "proficiency.grant":({kind,key})=>{s.traits?.[kind+"Prof"]?.value?.add?.(key);},
   "proficiency.upgrade":({from,to})=>{for(const tool of Object.values(s.tools??{}))if(tool.value===from)tool.value=to;},
   "skill.bonus":({key,value})=>add(s.skills?.[key]?.bonuses,"check",value),
   "resource.upgrade":({id,from,to})=>{
     const f=values(a.items).find(t=>norm(t.system?.identifier)===norm(id));
     if(f?.system?.uses&&Number(f.system.uses.max)===from)f.system.uses.max=to;
   }
 });
}
export function classEvasion(w,t,abilities){
 if((w.saveActivity?.damage?.onSave??w.activity?.damage?.onSave)!=="half")return false;
 const dex=values(abilities).includes("dex");
 const evasion=dex&&(features(t?.actor).has("evasion")||!!subclassEvasion(t?.actor));
 return compute("evasion",{half:true,dex,evasion,avoidance:!evasion&&!!subclassAvoidance(w,t?.actor)});
}
const mark=(a,t)=>values(t?.actor?.effects).some(e=>live(e)&&(
 state(e)?.identifier==="hunters-mark"||norm(e.name)==="huntersmark")&&e.origin?.startsWith(a.uuid+"."));
const target=w=>values(w?.targets??globalThis.game?.user?.targets).map(t=>t.document??t);
const unarmed=it=>it?.system?.type?.value==="unarmed"||["unarmedstrike","unarmed"].includes(norm(it?.system?.identifier));
const martial=(a,it,f,w)=>compute("weapon.eligible",{
 unarmed:unarmed(it),dedicated:!!it?.id&&choice(f.get("dedicated-weapon")).item===it.id,
 simple:["simpleM","simplem"].includes(it?.system?.type?.value),two:!!it?.system?.properties?.has?.("two"),
 heavy:!!it?.system?.properties?.has?.("hvy"),shortsword:it?.system?.type?.baseItem==="shortsword",
 internal:!!w?.workflowOptions?.khuzoeInternalActivity,unarmored:noArmor(equipment(a))
});
const itemChoice=(a,id)=>values(a.items).filter(t=>t.flags?.[scope]?.classChoice?.item===id&&definition(t)&&!t.flags?.[scope]?.manualOnly&&enabled(t,definition(t))).map(choice);
const named=(a,id)=>values(a?.effects).find(e=>live(e)&&state(e)?.classKind===id);
export function protectedConcentration(a){
 if(protectedByTalent(a)||subclassConcentration(a))return true;
 const f=features(a);
 return compute("concentration",{protected:false,features:[...f.keys()],mark:f.has("relentless-hunter")&&
   values(a.concentration?.items).some(t=>norm(t.system?.identifier)==="huntersmark")});
}
export function classRoll(kind,c){
 const r=c?.rolls?.[0],act=c?.subject,w=c?.workflow??act?.workflow;
 if(!enabled()||!r||rolled.has(c)||w?.aborted)return;
 const it=act?.item,a=it?.actor??act;
 if(!a?.system)return;
 rolled.add(c);
 const f=features(a),o=r.options??={},p=r.parts??=[],k=c.ability??c.abilityId;
 if(kind==="save"){
   const countercharm=!!named(a,"countercharm");
   const result=compute("save",{features:[...f.keys()],ability:k??null,
      aware:alive(a)&&!a.statuses?.has("blinded")&&!a.statuses?.has("deafened")&&c.visible!==false,
      source:norm((c.item??w?.item)?.system?.identifier),attuned:f.has("soul-of-artifice")?values(a.items).filter(t=>t.system?.attuned).length:0,
      countercharm,fearOrCharm:countercharm&&["charmed","frightened"].some(id=>c.condition===id||
        values((w?.item??c.item)?.effects).some(e=>e.statuses?.has?.(id)))});
   if(result.advantage)o.advantage=true;
   if(result.bonus)p.push(String(result.bonus));
   return;
 }
 if(kind==="check"||kind==="skill"){
   if(f.has("indomitable-might")&&k==="str"){
     const base=Number(a.system.abilities.str.value);
     const bonus=p.reduce((v,s)=>v+Number(r.data?.[String(s).replace(/^@/,"")]??s),0);
     if(base)o.minimum=compute("might",{features:[...f.keys()],ability:k,strength:base,
       minimum:Number(o.minimum)||0,bonus:p.length&&Number.isFinite(bonus)?bonus:mod(a,k)});
   }
   return;
 }
 const ts=target(w),melee=act?.attack?.type?.value==="melee",weapon=it?.type==="weapon"||act?.attack?.type?.classification==="weapon";
 const canUseMartial=martial(a,it,f,w);
 const dex=canUseMartial&&compute("dexterity",{features:[...f.keys()],martial:true,ability:act.ability??null,dex:mod(a,"dex"),str:mod(a,"str")});
 const extras=it?.id?itemChoice(a,it.id):[];
 if(kind==="attack"){
   if(dex)p.push(String(dex));
   const miss=studied.get(a);
   compute("attack",{features:[...f.keys()],weapon,style:style(f)??null,role:choice(f.get("martial-role")).option??null,
     ranged:String(it?.system?.type?.value).endsWith("R"),sorcery:it?.type==="spell"&&spellClass(it)==="sorcerer",
     innate:it?.type==="spell"&&!!named(a,"innate"),marked:ts.length===1&&f.has("precise-hunter")&&mark(a,ts[0]),
     studied:ts.length===1&&miss?.uuid===ts[0].uuid&&miss?.until>=Number(globalThis.game?.time?.worldTime??0),
     elusive:ts.some(t=>alive(t.actor)&&features(t.actor).has("elusive"))},{
       "roll.add":({value})=>{p.push(String(value));},"roll.advantage":({value})=>{o.advantage=value;}
   });
   if(weapon)for(const x of extras)if(x.bonus)p.push(String(x.bonus));
   return;
 }
 if(kind!=="damage")return;
 const healing=o.type==="healing";
 if(it?.type==="spell"&&o.type!=="temphp"){
   const cls=spellClass(it),cantrip=Number(it.system.level)===0;
   const ab=a.system.attributes.spellcasting??"int";
   const bonus=compute("spell",{features:[...f.keys()],class:cls,healing,cantrip,modifier:mod(a,ab),wisdom:mod(a,"wis"),
     potentSidekick:f.has("potent-cantrips")&&ownerClass(f.get("potent-cantrips"))==="spellcaster-sidekick",
     empowered:!!it.system.school&&choice(f.get("empowered-spells")).school===it.system.school,
     type:o.type??null,transmute:state(named(a,"transmute"))?.damageType??null});
   if(bonus.bonus)p.push(String(bonus.bonus));
   if(bonus.type){o.type=bonus.type;o.types=[o.type];}
   return;
 }
 if(!weapon||healing)return;
 if(dex)p.push(String(dex));
 let magic=false;
 compute("weapon",{features:[...f.keys()],melee,unarmed:unarmed(it),style:style(f)??null,
   embedded:f.has("improved-divine-smite")&&includesDivineSmite(act,c.rolls),twoHanded:!!it.system.properties?.has?.("two"),
   thrown:!!it.system.properties?.has?.("thr"),weapons:style(f)==="dueling"?armed(a).length:0},{
   "roll.add":({value})=>{p.push(String(value));},
   "damage.addDice":({count,sides,type,critical,magical})=>{
     c.rolls.push({parts:[count+"d"+sides],data:{},options:{type,types:[type],properties:magical?["mgc"]:[],critical:{allow:critical}}});
   },
   "damage.property":({property})=>{magic=property==="mgc";}
 });
 if(melee){
   const b=[...f].filter(([id])=>id.startsWith("brutal-critical"));
   const count=Math.max(0,...b.map(([id,item])=>compute("brutal",{fixed:Number(id.match(/-(\d)-/)?.[1])||null,rank:featureLevel(item)})));
   if(count){const crit=o.critical??={};crit.bonusDice=Math.max(crit.bonusDice??0,count);}
 }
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
   if(e&&compute("mark.bonus",{active:true,turn:!!turn,used:turn===state(e).turn,own:game.combat?.combatant?.actor?.uuid===a.uuid})){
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
 const ts=w.attackRoll?target(w):[],single=ts.length===1;
 const {study,temp,expire}=compute("finish",{rank:level(a,"monk"),features:[...set.keys()],attack:!!w.attackRoll,
   single,same:single&&studied.get(a)?.uuid===ts[0].uuid,miss:!w.hitTargets?.size,spell:w.item.type==="spell",
   defense:id==="patientdefense",token:!!w.token});
 if(study>0)studied.set(a,{uuid:ts[0].uuid,until:Number(game.time?.worldTime??0)+study});
 if(study<0)studied.delete(a);
 if(temp)await restoreGroup({item:w.item,targets:[w.token],cancelled:()=>w.aborted,instance:w},temp.count+"d"+temp.sides,"temphp");
 if(expire.length)for(const e of values(a.effects)){
    if(expire.includes(state(e)?.classKind)&&live(e))await discard(e);
 }
}
export async function onInitiative(a){
 const set=features(a);
 if(!set.size)return;
 await plans.run("class.initiative",{features:[...set.keys()]},{
   "resource.recover":async({feature,pool,count,limit,empty})=>{
     const f=single(a,pool,set.get(feature));
     if(f&&(!empty||!(Number(f.system.uses.value)>0)))await recover(a,f,count,limit);
   }
 });
}
const configured=new WeakSet();
export function classUse(act,usage){
 const it=act?.item,a=it?.actor;
 if(!a||!enabled())return;
 const stored=a.items?.get?.(it.id)?.system.activities?.get?.(act.id);
 if(it.type==="spell"&&stored&&stored!==act&&!usage?.workflow?.workflowOptions?.khuzoeInternalActivity&&!configured.has(act)){
   configured.add(act);
   const bonus=compute("metamagic",{sorcery:spellClass(it)==="sorcerer",innate:!!named(a,"innate"),
     quick:!!named(a,"quick"),extend:!!named(a,"extend"),distant:!!named(a,"distant"),
     activation:act.activation?.type??null,duration:Number(act.duration?.value)||0,units:act.duration?.units??null,
     range:Number(act.range?.value)||0});
   if(bonus.dc&&act.save?.dc!==stored.save?.dc&&typeof act.save?.dc?.value==="number")act.save.dc.value+=bonus.dc;
   if(bonus.activation&&act.activation!==stored.activation)act.activation.type=bonus.activation;
   if(bonus.duration&&act.duration!==stored.duration)act.duration.value=String(bonus.duration);
   if(bonus.range&&act.range!==stored.range)act.range.value=bonus.range;
 }
 if(norm(it.system.identifier)!=="wildshape")return;
 const f=features(a);
 if(usage?.consume&&!compute("shapeCost",{feature:norm(it.system.identifier),features:[...f.keys()]}))usage.consume.resources=false;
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
      if(phase==="initial"&&enabled())try{prepareClass(this);prepareSubclass(this);prepareTalents(this);prepareGear(this);}catch(e){report(e);}
      return result;
   },"WRAPPER");}catch(e){report(e);}
 }
 for(const [key,kind] of Object.entries(rollEvents))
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
 for(const t of values(w.failedSaves))if(compute("careful",{protected:ids,target:t.actor?.uuid??null})){
   w.failedSaves.delete(t);(w.saves??=new Set()).add(t);
 }
}
