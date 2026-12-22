import {values,norm,scope,mod,prof,spellClass,turnKey} from "./class-model.mjs";
import {plans as progression} from "../blocks/progression.mjs";
import {plans as effects} from "../blocks/effect-events.mjs";
import {grantPassives} from "./grants.mjs";
import {rank,subclass,subChoices,feats,setSubclassPolicy} from "./subclass-model.mjs";
import {recover,left,exchange} from "./class-resources.mjs";
import {live,state,discard,choose,throwDice} from "./spell-tools.mjs";
import {restoreActor} from "./restoration.mjs";

let enabled=()=>false;
const seen=new WeakSet(),rolled=new WeakSet(),rounds=new WeakMap(),once=new WeakMap();
const report=e=>console.warn("Khuzoe | Sottoclasse",e);
export {feats};
const add=(obj,k,n)=>{if(obj&&n)obj[k]=obj[k]?obj[k]+" + "+n:String(n);};
const floor=(obj,k,n)=>{if(obj&&!(Number(obj[k])>=n))obj[k]=n;};
const concentration=a=>values(a?.concentration?.items);
const string=x=>typeof x==="string"?x:null;
const names=x=>values(x).filter(t=>typeof t==="string");
const readLevel=a=>({class:cls})=>rank(a,{cls});
function* active(a){
 for(const e of values(a?.effects)){
   const data=state(e);
   if(Array.isArray(data?.subTags)&&live(e))yield {e,data};
 }
}
function tags(a){
 const result=new Set();
 for(const {data} of active(a)){
   for(const tag of data.subTags)if(typeof tag==="string")result.add(tag);
 }
 return [...result];
}
// Keep only JSON fields that describe a modifier. Never send live effects or
// actor documents to the execution engine. The compatibility hooks for rolls
// use the last active copy of a tag, the turn hook uses the first.
function modifiers(a,first=false){
 const details=Object.create(null);
 for(const {data} of active(a)){
   const fact={};
   if(typeof data.creator==="string")fact.creator=data.creator;
   if(Number.isFinite(data.subKey))fact.subKey=data.subKey;
   if(typeof data.element==="string")fact.element=data.element;
   if(Number.isFinite(data.regen))fact.regen=data.regen;
   if(Number(data.bardDie)>0&&Number.isFinite(Number(data.bardDie)))fact.bardDie=Number(data.bardDie);
   if(Array.isArray(data.maxTypes))fact.maxTypes=names(data.maxTypes);
   for(const tag of data.subTags){
     if(typeof tag!=="string"||["__proto__","prototype","constructor"].includes(tag))continue;
     if(!first||!Object.hasOwn(details,tag))details[tag]=fact;
   }
 }
 return {tags:Object.keys(details),details};
}
export function subclassConcentration(a){
 return effects.evaluate("effects.concentration",{features:[...feats(a).keys()],schools:concentration(a).map(it=>string(it.system?.school))});
}
export const subclassAvoidance=(w,a)=>enabled()&&effects.evaluate("effects.avoidance",{
 tags:tags(a),statuses:names(a?.statuses),item:string(w?.item?.type),magical:!!w?.item?.system?.properties?.has?.("mgc")
});
export const subclassEvasion=a=>enabled()&&effects.evaluate("effects.evasion",{features:[...feats(a).keys()],tags:tags(a)});
export function prepareSubclass(a){
 const f=feats(a);
 if(!f.size)return;
 const s=a.system,{ac}=s.attributes??{};
 const armor=values(a.itemTypes?.equipment??a.items).filter(it=>it.type==="equipment"&&it.system.equipped).map(it=>it.system.type?.value);
 const {heavy,bare,shield}=progression.runSync("progress.armor",{armor:armor.filter(Boolean)});
 const tokens=new Set();
 const grants={
   "proficiency.floor":({group,keys,minimum})=>{
     for(const k of keys)if(group==="tool")tokens.add("tool:"+k);else floor(s.skills?.[k],"value",minimum);
   },
   "trait.add":({key,values})=>{for(const v of values)s.traits?.[key]?.value?.add?.(v);},
   "armor.bonus":({amount})=>add(ac,"bonus",amount)
 };
 for(const [n,it] of f){
   const d=subclass(it),c=subChoices(it);
   if(d.pass)for(const k of d.pass.split(","))tokens.add(k);
   if(!(c.skill||c.language||c.tool||c.element||c.style||c.item))continue;
   const gear=c.item?a.items.get(c.item):null;
   progression.runSync("progress.subChoices",{row:n,bare,skills:values(c.skill),languages:values(c.language),tools:values(c.tool),
     element:c.element??null,style:c.style??null,equipped:!!gear?.system.equipped,equipment:gear?.type==="equipment",
     magic:!!gear?.system.armor?.magicalBonus},grants);
 }
 const {levelSource,allowShield}=effects.runSync("effects.passives",{features:[...f.keys()]},{"passive.add":({tag})=>{tokens.add(tag);}});
 grantPassives(a,tokens,{
   heavy,bare,shield,allowShield,
   get concentrating(){return concentration(a).length>0;},
   get level(){return levelSource?rank(a,subclass(f.get(levelSource))):0;}
 });
}
function claim(owner,key,instance){
 if(!owner||!instance)return true;
 if(!once.has(owner))once.set(owner,new Map());
 if(once.get(owner).get(key)===instance)return false;
 once.get(owner).set(key,instance);
 return true;
}
function roll(kind,c){
 const r=c?.rolls?.[0],act=c?.subject,w=c?.workflow??act?.workflow;
 const it=act?.item,a=it?.actor??act;
 if(!enabled()||!r||!a?.system||rolled.has(c)||w?.aborted||w?.workflowOptions?.khuzoeInternalActivity)return;
 rolled.add(c);
 const f=feats(a),o=r.options??={},p=r.parts??=[];
 const ability=string(c.ability??c.abilityId??act.ability??a.system.skills?.[c.skill]?.ability),skill=string(c.skill??c.skillId);
 const source=c.item??w?.item;
 const to=values(w?.targets??globalThis.game?.user?.targets).map(t=>t.actor).filter(Boolean);
 const target=to[0];
 const choices={};
 for(const [row,feat] of f){
   const selected=subChoices(feat);
   if(!selected.item&&!selected.style&&!selected.element)continue;
   choices[row]={matched:!!it?.id&&selected.item===it.id,owned:!!a.items?.has?.(selected.item),
     style:string(selected.style),element:string(selected.element)};
 }
 const bonus=n=>{if(n)p.push(String(n));};
 effects.runSync("effects.roll",{
   kind,features:[...f.keys()],...modifiers(a),ability,skill,choices,
   owner:string(a.uuid),targetCount:to.length,target:string(target?.uuid),
   targetEffects:Array.from(active(target),({data})=>({creator:string(data.creator),tags:names(data.subTags)})),
   targetFeatures:target&&kind==="attack"?[...feats(target).keys()]:[],
   critical:Number.isFinite(o.critical?.threshold)?o.critical.threshold:null,
   trained:Number(a.system.skills?.[skill]?.value)>0||!!c.proficient,modifier:mod(a,ability),proficiency:prof(a),
   int:mod(a,"int"),cha:mod(a,"cha"),wis:mod(a,"wis"),
   source:string(source?.type),conditions:[string(c.condition),...values(source?.effects).flatMap(e=>names(e.statuses))].filter(Boolean),
   damageTypes:values(w?.activity?.damage?.parts??c.activity?.damage?.parts).flatMap(part=>names(part.types)),
   concentrating:!!concentration(a).length,concentration:!!c.concentration,
   item:string(it?.type),class:spellClass(it),type:string(o.type),level:Number(it?.system?.level)||0,school:string(it?.system?.school),
   magical:!!(it?.system?.properties?.has?.("mgc")||it?.system?.magicalBonus),transformed:!!a.isPolymorphed,
   ranged:String(it?.system?.type?.value).endsWith("R"),melee:act.attack?.type?.value==="melee",
   bow:!!it?.system?.type?.baseItem?.includes?.("bow"),two:!!it?.system?.properties?.has?.("two"),
   weapons:values(a.itemTypes?.weapon).filter(t=>t.system.equipped).length
 },{
   "level.read":readLevel(a),
   "event.claim":({scope,id})=>scope==="turn"?claim(a,id,turnKey()):claim(w,id,true),
   "roll.mode":mode=>{Object.assign(o,mode);},
   "roll.bonus":({value})=>bonus(value),
   "roll.dice":({number,faces,copyPart})=>{
     const sides=faces??String(p[copyPart]).match(/d(\d+)/)?.[1];
     if(sides)bonus(number+"d"+sides);
   },
   "roll.minimum":({value})=>{o.minimum=Math.max(value,o.minimum??0);},
   "roll.critical":({threshold})=>{
     if(o.critical==null||typeof o.critical==="object")(o.critical??={}).threshold=threshold;
   },
   "roll.property":({key})=>{
     if(o.properties?.add)o.properties.add(key);
     else o.properties=[...new Set([...(o.properties??[]),key])];
   },
   "roll.convert":({type})=>{o.type=type;o.types=[type];},
   "roll.maximize":({value})=>{o.maximize=value;}
 });
}

export async function subclassFinished(w){
 if(!enabled()||!w?.item?.actor||w.aborted||seen.has(w))return;
 seen.add(w);
 const item=w.item,a=item.actor;
 const finish={item:string(item.type),attack:!!w.attackRoll,hit:!!w.hitTargets?.size,damage:!!w.damageRolls?.length};
 for(const {e,data} of active(a)){
   if(effects.evaluate("effects.expire",{...finish,tags:names(data.subTags),subKey:Number(data.subKey)||null}))await discard(e);
 }
 if(!a.isOwner)return;
 const f=feats(a),i={item,owner:a,cancelled:()=>w.aborted,instance:w,rule:{id:"subclass"}};
 let slot;
 await effects.run("effects.finish",{
   item:finish.item,features:[...f.keys()],level:Number(w.castData?.castLevel??item.system?.level)||0,
   identifier:norm(item.system?.identifier),school:string(item.system?.school),
   consumed:w.activity?.consumption?.spellSlot!==false&&w.usage?.consume?.spellSlot!==false
 },{
   "level.read":readLevel(a),
   "dice.roll":({row,number,faces,bonus})=>throwDice({...i,item:f.get(row)},number+"d"+faces+"+"+bonus),
   "hp.restore":({amount:value,type})=>restoreActor(a,{value,type},w),
   "resource.restore":({row,amount})=>recover(a,f.get(row),amount),
   "slot.choose":async({minimum,maximum,missing})=>{
     const slots=[];
     for(let rank=minimum;rank<=maximum;rank++){
       const key="spell"+rank,s=a.system.spells?.[key];
       if(s&&(!missing||s.value<s.max))slots.push({key,rank,value:Number(s.value),label:rank+"°"});
     }
     slot=await choose(i,"Divinazione Esperta · recupera uno slot",slots);
     return !!slot;
   },
   "slot.restore":({amount})=>exchange(i,null,slot,amount,0)
 });
}
const gm=()=>enabled()&&game.user?.isGM&&(!game.users?.activeGM||game.user===game.users.activeGM);
async function initiative(c){
 if(!gm())return;
 for(const a of new Set(values(c.combatants).map(t=>t.actor).filter(Boolean))){
   let pools;
   await effects.run("effects.init",{features:[...feats(a).keys()]},{
     "resource.inspect":({pool})=>{
       pools=values(a.items).filter(t=>norm(t.system.identifier)===pool&&t.system.uses?.max);
       return {count:pools.length,remaining:pools.length===1?left(pools[0]):null};
     },
     "resource.restore":({amount,ceiling})=>recover(a,pools[0],amount,ceiling)
   });
 }
 await turn(c);
}
const health=hp=>({hp:Number(hp?.value)||0,maximum:Number(hp?.effectiveMax??hp?.max)||0});
async function turn(c){
 if(!gm()||!c.started)return;
 const turn=turnKey(c),a=c.combatant?.actor;
 if(!turn||!a||rounds.get(c)===turn)return;
 rounds.set(c,turn);
 await effects.run("effects.start",{features:[...feats(a).keys()],...modifiers(a,true),...health(a.system.attributes.hp),
   inspired:!!a.system.attributes.inspiration,con:mod(a,"con")},{
   "inspiration.grant":()=>a.update({"system.attributes.inspiration":true}),
   "hp.restore":({amount:value,type})=>restoreActor(a,{value,type},{})
 });
}
async function rest(a,result={}){
 if(!enabled()||!a?.isOwner||game.users?.activeGM&&game.user!==game.users.activeGM)return;
 const f=feats(a);
 await effects.run("effects.rest",{features:[...f.keys()]},{"resource.restore":({row,amount})=>recover(a,f.get(row),amount)});
 for(const [row,it] of f){
   const c=subChoices(it);
   await effects.run("effects.reset",{row,long:!!result.longRest||result.type==="long",runes:!!c.runes?.length,
     portent:!!c.portent,overchannel:!!c.overchannel,item:!!c.item},{
     "choice.write":({key,value})=>it.setFlag(scope,"subChoice."+key,structuredClone(value)),
     "choice.clear":({key})=>it.unsetFlag(scope,"subChoice."+key)
   });
 }
}
function resistance(a,damages,options){
 if(!enabled()||options?.ignore===true)return;
 const item=options?.item??options?.workflow?.item??options?.activity?.item;
 if(!item?.actor)return;
 const features=[...feats(item.actor).keys()];
 if(!features.length)return;
 const shared={features,item:string(item.type),class:spellClass(item),subclass:string(subclass(item)?.cls)};
 // Resolve against a snapshot. All parts of the same type share the original
 // ignore flags even when the first one changes the pending application.
 const changes=damages.map(({type,value})=>effects.runSync("effects.resistance",{
   ...shared,type:string(type),amount:Number(value)||0,immune:!!a.system.traits?.di?.value?.has?.(type),
   ignored:options.ignore?.immunity===true||!!options.ignore?.immunity?.has?.(type)
 }));
 for(const [index,change] of changes.entries()){
   if(!change)continue;
   const part=damages[index],obj=options.ignore??={};
   if(change.ignoreImmunity)(obj.immunity??=new Set()).add(part.type);
   if(change.ignoreResistance&&obj.resistance!==true)(obj.resistance??=new Set()).add(part.type);
   if(change.amount!==part.value)part.value=change.amount;
 }
}
export function registerSubclass(check){
 enabled=check;setSubclassPolicy(check);
 if(!globalThis.Hooks?.on)return;
 const hook=(name,fn)=>Hooks.on(name,(...args)=>{
   try{const task=fn(...args);if(task?.catch)void task.catch(report);}catch(e){report(e);}
 });
 for(const [name,kind] of Object.entries({SavingThrow:"save",AbilityCheck:"check",Concentration:"concentration",Skill:"skill",Attack:"attack",Damage:"damage"}))hook("dnd5e.preRoll"+name+"V2",c=>roll(kind,c));
 hook("dnd5e.preUseActivity",act=>{
    const a=act?.item?.actor;
    if(!a||!enabled())return;
    const type=effects.evaluate("effects.activate",{item:string(act.item.type),tags:tags(a),class:spellClass(act.item),activation:string(act.activation?.type)});
    if(!type)return;
    const original=a.items?.get?.(act.item.id)?.system.activities?.get?.(act.id);
    if(original&&original!==act&&original.activation!==act.activation)act.activation.type=type;
 });
 hook("dnd5e.preCalculateDamage",resistance);
 hook("combatStart",initiative);
 hook("updateCombat",(c,d)=>{if("round" in d||"turn" in d)return turn(c);});
 hook("combatTurnChange",turn);
 hook("combatTurnEnd",async(c,t)=>{
    if(!gm())return;
    const a=t?.actor??c?.combatant?.actor;
    if(!a)return;
    const features=feats(a);
    await effects.run("effects.end",{features:[...features.keys()],...health(a.system?.attributes?.hp)},{
      "level.read":readLevel(a),
      "dice.roll":({row,number,faces,bonus})=>throwDice({item:features.get(row),rule:{id:"subclass"}},number+"d"+faces+"+"+bonus),
      "hp.restore":({amount:value,type})=>restoreActor(a,{value,type},{})
    });
 });
 hook("dnd5e.restCompleted",rest);
}
