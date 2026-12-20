import {values,norm,scope,mod,prof,spellClass,turnKey} from "./class-model.mjs";
import {plans as progression} from "../blocks/progression.mjs";
import {grantPassives} from "./grants.mjs";
import {passiveEvents} from "../blocks/grants.mjs";
import {rank,subclass,subChoices,feats,setSubclassPolicy} from "./subclass-model.mjs";
import {tagged} from "./subclass-effects.mjs";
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
export function subclassConcentration(a){
 if(!feats(a).has(333))return false;
 const active=concentration(a);
 return progression.runSync("progress.conjuration",{count:active.length,allConjuration:active.every(it=>it.system?.school==="con")});
}
export const subclassAvoidance=(w,a)=>enabled()&&!!tagged(a,"spellavoid")&&!a?.statuses?.has("incapacitated")&&(w?.item?.type==="spell"||w?.item?.system?.properties?.has?.("mgc"));
export const subclassEvasion=a=>enabled()&&!!(feats(a).has(864)||tagged(a,"evade"));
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
 for(const key of [143,503,502,122,202,245,1252,862,879])if(f.has(key))tokens.add(passiveEvents[key]);
 grantPassives(a,tokens,{
   heavy,bare,shield,allowShield:f.has(1252),
   get concentrating(){return concentration(a).length>0;},
   get level(){return rank(a,subclass(f.get(245)));}
 });
}
function onceTurn(a,key){
 const turn=turnKey();
 if(!turn)return true;
 if(!once.has(a))once.set(a,new Map());
 if(once.get(a).get(key)===turn)return false;
 once.get(a).set(key,turn);return true;
}
function roll(kind,c){
 const r=c?.rolls?.[0],act=c?.subject,w=c?.workflow??act?.workflow;
 const it=act?.item,a=it?.actor??act;
 if(!enabled()||!r||!a?.system||rolled.has(c)||w?.aborted||w?.workflowOptions?.khuzoeInternalActivity)return;
 rolled.add(c);
 const f=feats(a),o=r.options??={},p=r.parts??=[],k=c.ability??c.abilityId??act.ability??a.system.skills?.[c.skill]?.ability;
 const effects=new Map();
 for(const e of values(a.effects)){
    const tags=state(e)?.subTags;
    if(tags&&live(e))for(const tag of tags)effects.set(tag,e);
 }
 const has=n=>f.has(n),specific=n=>subChoices(f.get(n)),trait=k=>effects.get(k);
 const skill=c.skill??c.skillId,bonus=n=>{if(n)p.push(String(n));};
 const to=values(w?.targets??globalThis.game?.user?.targets).map(t=>t.actor).filter(Boolean);
 const target=to.length===1?to[0]:null;
 const weapon=it?.type==="weapon",spell=it?.type==="spell",cls=spellClass(it);
 const match=(n)=>it?.id&&specific(n).item===it.id;
 const cha=mod(a,"cha"),int=mod(a,"int"),wis=mod(a,"wis");
 const crit=n=>{if(o.critical==null||typeof o.critical==="object")(o.critical??={}).threshold=Math.min(n,o.critical?.threshold??20);};
 if(kind!=="damage"){
   if(trait("normal")){o.advantage=false;o.disadvantage=false;}
   if(trait("trance")&&["save","check","skill","attack"].includes(kind)){o.minimum=Math.max(10,o.minimum??0);o.advantage=o.disadvantage=false;}
   if(trait("bond")&&onceTurn(a,"bond"))bonus("1d4");
 }
 if(kind==="save"||kind==="concentration"){
   const source=c.item??w?.item;
   const against=id=>c.condition===id||values(source?.effects).some(e=>e.statuses?.has?.(id));
   if(trait("corona")&&source?.type==="spell"&&values(w?.activity?.damage?.parts??c.activity?.damage?.parts).some(p=>values(p.types).some(k=>["fire","radiant"].includes(k))))o.disadvantage=true;
   if([329,1045,147,1120,240,717].some(has)&&progression.runSync("progress.save",{
     features:[...f.keys()],spell:source?.type==="spell",fear:against("frightened"),charm:against("charmed"),
     stun:against("stunned"),paralysis:against("paralyzed")
   }))o.advantage=true;
   if(has(122)&&concentration(a).length)bonus(2);
   if(trait("brave")&&against("frightened"))o.advantage=true;
   if(kind==="concentration"||c.concentration){
     if(trait("bladesong"))bonus(Math.max(1,int));
     if(trait("dragonchecks"))o.minimum=Math.max(10,o.minimum??0);
   }
   if(trait("curse"+k))o.disadvantage=true;
   return;
 }
 if(kind==="check"||kind==="skill"){
   if([468,600,422].some(has)){
     const grant=progression.runSync("progress.skill",{skill:typeof skill==="string"?skill:null,features:[...f.keys()]});
     if(grant.advantage)o.advantage=true;
     if(grant.minimum)o.minimum=Math.max(grant.minimum,o.minimum??0);
   }
   if(trait("mentaldie")&&["int","wis","cha"].includes(k))bonus("1d"+state(trait("mentaldie")).bardDie);
   if(trait("dragonchecks")&&["int","wis"].includes(k))o.minimum=Math.max(10,o.minimum??0);
   if([202,595,749].some(has))progression.runSync("progress.ability",{features:[...f.keys()],ability:typeof k==="string"?k:null,
     trained:safeskill(a,skill)>0||!!c.proficient,proficiency:prof(a),wisdom:wis,skill:typeof skill==="string"?skill:null},{"roll.bonus":({value})=>bonus(value)});
   return;
 }
 const hex=target&&tagged(target,"hexcurse",a);
 if(weapon&&["str","dex"].includes(k)){
   const magical=it.system.properties?.has?.("mgc")||it.system.magicalBonus;
   if([159,431,44,1167].some(has))progression.runSync("progress.weapon",{ability:k,modifier:mod(a,k),cha,int,magical:!!magical,
     charisma:!!match(159),intelligence:has(431),enchanted:!!match(44),linked:!!match(1167)},{"roll.bonus":({value})=>bonus(value)});
 }
 if(kind==="attack"){
   const limit=progression.runSync("progress.critical",{immune:!!target&&feats(target).has(537),weapon,
     improved:has(203),marked:!!(hex||trait("crit"))});
   if(limit===21){if(o.critical==null||typeof o.critical==="object")(o.critical??={}).threshold=limit;}
   else if(limit)crit(limit);
   if(target&&tagged(target,"enmity",a))o.advantage=true;
   const mark=trait("protect");
   if(mark&&target&&(state(mark).subKey===1149?target.uuid===state(mark).creator:target.uuid!==state(mark).creator))o.disadvantage=true;
   if(weapon&&has(200))bonus(progression.runSync("progress.weaponStyle",{style:specific(200).style??null,attack:true,ranged:String(it.system.type?.value).endsWith("R")}));
   return;
 }
 if(kind!=="damage"||o.type==="temphp")return;
 const healing=o.type==="healing";
 if(!healing&&hex)bonus(prof(a));
 if(weapon){
   if(progression.runSync("progress.magic",{features:[...f.keys()],bow:!!it.system.type?.baseItem?.includes("bow"),
     linked:!!match(682),transformed:!!a.isPolymorphed,enchanted:!!match(44)})){
     if(o.properties?.add)o.properties.add("mgc");
     else o.properties=[...new Set([...(o.properties??[]),"mgc"])];
   }
   if(target&&tagged(target,"prey",a)&&onceTurn(a,"prey"))bonus("1d6");
   if(trait("planar")){o.type="force";o.types=["force"];bonus(rank(a,{cls:"ranger"})>=11?"2d8":"1d8");}
   if(trait("grave")){o.type="necrotic";o.types=["necrotic"];if(trait("dread")){const die=String(p[0]).match(/d\d+/)?.[0];if(die)bonus("1"+die);}}
   if(has(200))bonus(progression.runSync("progress.weaponStyle",{style:specific(200).style??null,damage:true,melee:act.attack?.type?.value==="melee",
     two:!!it.system.properties?.has?.("two"),weapons:values(a.itemTypes?.weapon).filter(t=>t.system.equipped).length}));
 }
 if(weapon&&trait("forceweapon")){o.type="force";o.types=["force"];}
 if(weapon&&trait("cleaver")&&state(trait("cleaver")).element){
   o.type=state(trait("cleaver")).element;o.types=[o.type];
 }
 if(!spell)return;
 const first=key=>{if(!w)return true;if(!once.has(w))once.set(w,new Map());const used=once.get(w);if(used.has(key))return false;used.set(key,true);return true;};
 const applyBonus=id=>progression.runSync("progress.damage"+id,{class:cls??null,type:o.type??null,int,cha,
   alchemy:!!trait("alchemy"),wildfire:!!trait("wildfire"),focus:id===425&&!!a.items?.has?.(specific(425).item),element:specific(246).element??null},
   {"event.claim":({id})=>first(id),"roll.bonus":({value})=>bonus(value)});
 for(const id of [10,106,425])if(has(id))applyBonus(id);
 if(has(481)&&trait("spirits")||has(1208))progression.runSync("progress.spirits",{
   class:cls??null,limited:has(1208),level:Number(it.system.level)||0
 },{"event.claim":({scope})=>scope==="workflow"?first(481):onceTurn(a,"spirits"),"roll.bonus":({value})=>bonus(value)});
 if(healing)return;
 if(has(909))progression.runSync("progress.evocation",{class:cls??null,school:it.system.school??null,int},
   {"event.claim":()=>first(909),"roll.bonus":({value})=>bonus(value)});
 for(const id of [156,248])if(has(id))applyBonus(id);
 const max=state(trait("maximize"))?.maxTypes;
 if(max?.includes(o.type)||max?.includes("all"))o.maximize=true;
 const shift=trait("psychicspell")?"psychic":state(trait("transpose"))?.element;
 if(shift){o.type=shift;o.types=[shift];}
}
const safeskill=(a,id)=>Number(a.system.skills?.[id]?.value??0);

export async function subclassFinished(w){
 if(!enabled()||!w?.item?.actor||w.aborted||seen.has(w))return;
 seen.add(w);
 const item=w.item,a=item.actor,magic=item.type==="spell",hit=w.hitTargets?.size;
 if(!magic&&!w.attackRoll)return;
 for(const e of values(a.effects)){
   const tags=state(e)?.subTags;
   if(!tags||!live(e))continue;
   if(magic&&tags.some(k=>["transpose","psychicspell"].includes(k)||k==="quicken"&&state(e).subKey===509)||magic&&w.damageRolls?.length&&tags.includes("maximize")||hit&&tags.includes("planar"))await discard(e);
 }
 if(!magic||!a.isOwner)return;
 const f=feats(a),n=Number(w.castData?.castLevel??item.system.level??0),school=item.system.school;
 const i={item,owner:a,cancelled:()=>w.aborted,instance:w,rule:{id:"subclass"}};
 if(f.has(1266))await progression.run("progress.mark",{spell:norm(item.system.identifier),level:rank(a,{cls:"ranger"})},{
   "dice.roll":({number,faces,bonus})=>throwDice({...i,item:f.get(1266)},number+"d"+faces+"+"+bonus),
   "hp.restore":({amount:value,type})=>restoreActor(a,{value,type},w)
 });
 if(!n||w.activity?.consumption?.spellSlot===false||w.usage?.consume?.spellSlot===false)return;
 if(f.has(841))await progression.run("progress.abjuration",{school:school??null,level:n},{"resource.restore":({amount})=>recover(a,f.get(841),amount)});
 if(f.has(116)||f.has(1048)){
   let slot;
   await progression.run("progress.divination",{school:school??null,level:n},{
     "slot.choose":async({minimum,maximum})=>{
       const slots=[];
       for(let rank=minimum;rank<=maximum;rank++){
         const key="spell"+rank,s=a.system.spells?.[key];
         if(s?.value<s?.max)slots.push({key,rank,value:Number(s.value),label:rank+"°"});
       }
       slot=await choose(i,"Divinazione Esperta · recupera uno slot",slots);
       return !!slot;
     },
     "slot.restore":({amount})=>exchange(i,null,slot,amount,0)
   });
 }
}
const gm=()=>enabled()&&game.user?.isGM&&(!game.users?.activeGM||game.user===game.users.activeGM);
async function initiative(c){
 if(!gm())return;
 for(const a of new Set(values(c.combatants).map(t=>t.actor).filter(Boolean))){
   const f=feats(a);
   for(const [n,id] of [[108,"combatsuperiority"],[599,"fightingspirit"],[558,"arcaneshot"]]){
     if(!f.has(n))continue;
     let pools;
     await progression.run("progress.recover."+id,{},{
       "resource.inspect":({pool})=>{
         pools=values(a.items).filter(t=>norm(t.system.identifier)===pool&&t.system.uses?.max);
         return {count:pools.length,remaining:pools.length===1?left(pools[0]):null};
       },
       "resource.restore":({amount,ceiling})=>recover(a,pools[0],amount,ceiling)
     });
   }
 }
 await turn(c);
}
async function turn(c){
 if(!gm()||!c.started)return;
 const turn=turnKey(c),a=c.combatant?.actor;
 if(!turn||!a||rounds.get(c)===turn)return;
 rounds.set(c,turn);
 const f=feats(a),hp=a.system.attributes.hp;
 if(f.has(895))await progression.run("progress.heroic",{inspired:!!a.system.attributes.inspiration},{
   "inspiration.grant":()=>a.update({"system.attributes.inspiration":true})
 });
 if(!hp||hp.value<=0)return;
 const regen=state(tagged(a,"regen"))?.regen;
 const heal=async value=>{if(value>0)await restoreActor(a,{value,type:"healing"},{});};
 if(f.has(204))await progression.run("progress.survivor",{hp:hp.value,maximum:hp.effectiveMax??hp.max??0,con:mod(a,"con")},{"hp.restore":({amount})=>heal(amount)});
 if(regen)await heal(regen);
}
async function rest(a,result={}){
 if(!enabled()||!a?.isOwner||game.users?.activeGM&&game.user!==game.users.activeGM)return;
 const f=feats(a);
 if(f.has(1240))await progression.run("progress.dread",{available:f.has(1238)},{"resource.restore":({amount})=>recover(a,f.get(1238),amount)});
 for(const it of f.values()){
   const c=subChoices(it);
   if(c.runes?.length)await it.setFlag(scope,"subChoice.runes",[]);
   if(result.longRest||result.type==="long"){
     if(c.portent)await it.unsetFlag(scope,"subChoice.portent");
     if(c.overchannel)await it.unsetFlag(scope,"subChoice.overchannel");
     if(c.item&&subclass(it).n===44)await it.unsetFlag(scope,"subChoice.item");
   }
 }
}
function resistance(a,damages,options){
 if(!enabled()||options?.ignore===true)return;
 const item=options?.item??options?.workflow?.item??options?.activity?.item;
 if(!item?.actor)return;
 const f=feats(item.actor),spell=item.type==="spell";
 if(!f.has(794)&&!f.has(795)&&!f.has(1264)&&!f.has(268))return;
 const bypass=progression.runSync("progress.bypass",{features:[...f.keys()],spell,weapon:item.type==="weapon",
   ranger:f.has(1264)&&(spellClass(item)==="ranger"||subclass(item)?.cls==="ranger"),immune:!!a.system.traits?.di?.value?.has("fire"),
   ignored:options.ignore?.immunity===true||!!options.ignore?.immunity?.has?.("fire")});
 for(const [type,skip] of [["fire",bypass.fire],["cold",bypass.cold],["necrotic",f.has(268)&&progression.runSync("progress.necrotic",{spell,class:spellClass(item)??null})]]){
   if(!skip||!damages.some(t=>t.type===type))continue;
   const obj=options.ignore??={};
   if(type==="fire"&&bypass.halve){
     (obj.immunity??=new Set()).add(type);
     for(const t of damages)if(t.type===type)t.value=Math.floor(t.value/2);
   }
   if(obj.resistance!==true)(obj.resistance??=new Set()).add(type);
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
    if(!a||!enabled()||act.item.type!=="spell"||!(tagged(a,"quicken")||tagged(a,"elder")&&spellClass(act.item)==="paladin"))return;
    const original=a.items?.get?.(act.item.id)?.system.activities?.get?.(act.id);
    if(original&&original!==act&&original.activation!==act.activation&&act.activation?.type==="action")act.activation.type="bonus";
 });
 hook("dnd5e.preCalculateDamage",resistance);
 hook("combatStart",initiative);
 hook("updateCombat",(c,d)=>{if("round" in d||"turn" in d)return turn(c);});
 hook("combatTurnChange",turn);
 hook("combatTurnEnd",async(c,t)=>{
    if(!gm())return;
    const a=(t?.actor??c?.combatant?.actor),hp=a?.system?.attributes?.hp;
    if(!a||!feats(a).has(728)||!hp?.value)return;
    await progression.run("progress.protector",{hp:hp.value,maximum:hp.effectiveMax??hp.max??0,level:rank(a,{cls:"paladin"})},{
      "dice.roll":({number,faces,bonus})=>throwDice({item:feats(a).get(728),rule:{id:"subclass"}},number+"d"+faces+"+"+bonus),
      "hp.restore":({amount:value,type})=>restoreActor(a,{value,type},{})
    });
 });
 hook("dnd5e.restCompleted",rest);
}
