import {values,norm,scope,mod,prof,spellClass,turnKey,addMaximumHP} from "./class-model.mjs";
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
export const subclassConcentration=a=>feats(a).has(333)&&concentration(a).length>0&&concentration(a).every(it=>it.system?.school==="con");
export const subclassAvoidance=(w,a)=>enabled()&&!!tagged(a,"spellavoid")&&!a?.statuses?.has("incapacitated")&&(w?.item?.type==="spell"||w?.item?.system?.properties?.has?.("mgc"));
export const subclassEvasion=a=>enabled()&&!!(feats(a).has(864)||tagged(a,"evade"));
export function prepareSubclass(a){
 const f=feats(a);
 if(!f.size)return;
 const s=a.system,{movement:m,ac,init,hp,senses}=s.attributes??{};
 const ranges=senses?.ranges;
 const armor=values(a.itemTypes?.equipment??a.items).filter(it=>it.type==="equipment"&&it.system.equipped).map(it=>it.system.type?.value);
 const heavy=armor.includes("heavy"),bare=!armor.some(k=>["heavy","light","medium"].includes(k));
 const stat=k=>Math.floor((Number(s.abilities?.[k]?.value??10)-10)/2);
 const feet=(n,obj=m)=>n*(obj?.units==="m"?.3:1);
 const trait=(key,v)=>s.traits?.[key]?.value?.add?.(v);
 const tokens=new Set();
 for(const [n,it] of f){
   const d=subclass(it),c=subChoices(it);
   if(d.pass)for(const k of d.pass.split(","))tokens.add(k);
   if(c.skill)for(const k of c.skill)floor(s.skills?.[k],"value",n===269?2:1);
   if(c.language)for(const k of c.language)trait("languages",k);
   if(c.tool)for(const k of c.tool)tokens.add("tool:"+k);
   if([249,822].includes(n)&&c.element)trait("dr",c.element);
   if(n===200&&c.style==="defense"&&!bare)add(ac,"bonus",1);
   if(n===44&&c.item){
     const gear=a.items.get(c.item);
     if(gear?.system.equipped&&gear.type==="equipment"&&!gear.system.armor?.magicalBonus)add(ac,"bonus",1);
   }
 }
 for(const t of tokens){
   const [key,v]=t.split(":");
   switch(key){
    case "skill":case "expert":floor(s.skills?.[v],"value",key==="expert"?2:1);break;
    case "saveprof":floor(s.abilities?.[v],"proficient",1);break;
    case "weapon":case "armor":trait(key+"Prof",v);break;
    case "lang":trait("languages",v);break;
    case "tool":{
      const id=v==="herbalism"?"herb":v;
      const tool=globalThis.CONFIG?.DND5E?.tools?.[id];
      if(s.tools&&tool?.ability){
        s.tools[id]??={value:0,ability:tool.ability,bonuses:{check:""}};
        floor(s.tools[id],"value",1);
      }
      break;
    }
    case "dr":case "di":case "ci":trait(key,v);break;
    case "physical":for(const type of ["piercing","slashing","bludgeoning"])trait("dr",type);s.traits?.dr?.bypasses?.add?.("mgc");break;
    case "spellresist":trait("dr","spell");break;
    case "initiative":add(init,"bonus",v==="B"?prof(a):stat(({H:"cha",I:"int",W:"wis"})[v]));break;
    case "initadv":floor(init?.roll,"mode",1);break;
    case "blind":floor(ranges,"blindsight",feet(+v,senses));break;
    case "dark":floor(ranges,"darkvision",feet(+v,senses));break;
    case "walk":case "speed":if(m?.walk>0)m.walk=Number(m.walk)+feet(+v);break;
    case "fly":case "swim":case "climb":floor(m,key,v?feet(+v):Number(m?.walk));break;
    
   }
 }
 if(f.has(143)&&ranges)floor(ranges,"darkvision",ranges.darkvision>0?Number(ranges.darkvision)+feet(30,senses):feet(60,senses));
 if(f.has(503)&&heavy)add(ac,"bonus",1);
 if(f.has(502)&&heavy){for(const k of ["bludgeoning","piercing","slashing"])trait("dr",k);s.traits?.dr?.bypasses?.add?.("mgc");}
 if(f.has(122)&&concentration(a).length)add(ac,"bonus",2);
 if(f.has(202)&&!init?.value)add(init,"bonus",Math.ceil(prof(a)/2));
 if(f.has(245)){
   const L=rank(a,subclass(f.get(245)));
   addMaximumHP(hp,L);
   if(bare&&ac&&["","default"].includes(ac.calc))ac.calc="draconic";
 }
 if((f.has(1252)||(f.has(862)||f.has(879))&&!armor.includes("shield"))&&bare&&ac&&["default",""].includes(ac.calc)){
    ac.calc="custom";ac.formula="10 + @abilities.dex.mod + @abilities.cha.mod";
 }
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
   if((has(329)||has(1045))&&source?.type==="spell")o.advantage=true;
   if(has(122)&&concentration(a).length)bonus(2);
   if(trait("brave")&&against("frightened"))o.advantage=true;
   if((has(147)||has(1120))&&(against("frightened")||against("charmed"))||has(240)&&against("frightened")||has(717)&&(against("stunned")||against("paralyzed")))o.advantage=true;
   if(kind==="concentration"||c.concentration){
     if(trait("bladesong"))bonus(Math.max(1,int));
     if(trait("dragonchecks"))o.minimum=Math.max(10,o.minimum??0);
   }
   if(trait("curse"+k))o.disadvantage=true;
   return;
 }
 if(kind==="check"||kind==="skill"){
   if(has(422)&&skill==="ste")o.advantage=true;
   if(trait("mentaldie")&&["int","wis","cha"].includes(k))bonus("1d"+state(trait("mentaldie")).bardDie);
   if(has(468)&&["dec","per"].includes(skill)||has(600)&&skill==="ins"||trait("dragonchecks")&&["int","wis"].includes(k))o.minimum=Math.max(10,o.minimum??0);
   if(has(202)&&["str","dex","con"].includes(k)&&!(safeskill(a,skill)>0)&&!c.proficient)bonus(Math.ceil(prof(a)/2));
   if(has(595)&&skill==="per")bonus(wis);
   if(has(749)&&k==="cha")bonus(Math.max(1,wis));
   return;
 }
 const hex=target&&tagged(target,"hexcurse",a);
 if(weapon&&["str","dex"].includes(k)){
   const magical=it.system.properties?.has?.("mgc")||it.system.magicalBonus;
   if(match(159))bonus(cha-mod(a,k));
   else if(has(431)&&magical&&int>mod(a,k))bonus(int-mod(a,k));
   if(match(44)&&!magical)bonus(1);
   if(match(1167))bonus(1);
 }
 if(kind==="attack"){
   if(target&&feats(target).has(537)){if(o.critical==null||typeof o.critical==="object")(o.critical??={}).threshold=21;}
   else if(weapon&&has(203))crit(18);
   else if(hex||trait("crit"))crit(19);
   if(target&&tagged(target,"enmity",a))o.advantage=true;
   const mark=trait("protect");
   if(mark&&target&&(state(mark).subKey===1149?target.uuid===state(mark).creator:target.uuid!==state(mark).creator))o.disadvantage=true;
   if(weapon&&specific(200).style==="archery"&&String(it.system.type?.value).endsWith("R"))bonus(2);
   return;
 }
 if(kind!=="damage"||o.type==="temphp")return;
 const healing=o.type==="healing";
 if(!healing&&hex)bonus(prof(a));
 if(weapon){
   if(has(559)&&it.system.type?.baseItem?.includes("bow")||has(681)&&match(682)||has(102)&&a.isPolymorphed||match(44)){
     if(o.properties?.add)o.properties.add("mgc");
     else o.properties=[...new Set([...(o.properties??[]),"mgc"])];
   }
   if(target&&tagged(target,"prey",a)&&onceTurn(a,"prey"))bonus("1d6");
   if(trait("planar")){o.type="force";o.types=["force"];bonus(rank(a,{cls:"ranger"})>=11?"2d8":"1d8");}
   if(trait("grave")){o.type="necrotic";o.types=["necrotic"];if(trait("dread")){const die=String(p[0]).match(/d\d+/)?.[0];if(die)bonus("1"+die);}}
   if(specific(200).style==="dueling"&&act.attack?.type?.value==="melee"&&!it.system.properties?.has?.("two")&&values(a.itemTypes?.weapon).filter(t=>t.system.equipped).length===1)bonus(2);
 }
 if(weapon&&trait("forceweapon")){o.type="force";o.types=["force"];}
 if(weapon&&trait("cleaver")&&state(trait("cleaver")).element){
   o.type=state(trait("cleaver")).element;o.types=[o.type];
 }
 if(!spell)return;
 const first=key=>{if(!w)return true;if(!once.has(w))once.set(w,new Map());const used=once.get(w);if(used.has(key))return false;used.set(key,true);return true;};
 if(has(10)&&trait("alchemy")&&cls==="artificer"&&(healing||["acid","fire","necrotic","poison"].includes(o.type))&&first(10))bonus(Math.max(1,int));
 if(has(106)&&trait("wildfire")&&cls==="druid"&&(healing||o.type==="fire")&&first(106))bonus("1d8");
 if(has(425)&&a.items?.has?.(specific(425).item)&&cls==="artificer"&&!healing&&first(425))bonus("1d8");
 if((has(481)&&trait("spirits")||has(1208))&&cls==="bard"&&first(481)&&(!has(1208)||Number(it.system.level)>0&&onceTurn(a,"spirits")))bonus("1d6");
 if(healing)return;
 if(has(909)&&cls==="wizard"&&it.system.school==="evo"&&first(909))bonus(int);
 if(has(156)&&["fire","radiant"].includes(o.type)&&first(156))bonus(cha);
 if(has(248)&&specific(246).element===o.type&&first(248))bonus(cha);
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
 if(f.has(1266)&&norm(item.system.identifier)==="huntersmark"){
    const value=await throwDice({...i,item:f.get(1266)},"1d10+"+rank(a,{cls:"ranger"}));
    await restoreActor(a,{value,type:"temphp"},w);
 }
 if(!n||w.activity?.consumption?.spellSlot===false||w.usage?.consume?.spellSlot===false)return;
 if(f.has(841)&&school==="abj")await recover(a,f.get(841),2*n);
 if((f.has(116)||f.has(1048))&&n>=2&&school==="div"){
   const slots=[];
   for(let rank=1;rank<Math.min(n,6);rank++){
     const key="spell"+rank,slot=a.system.spells?.[key];
     if(slot?.value<slot?.max)slots.push({key,rank,value:Number(slot.value),label:rank+"°"});
   }
   const slot=await choose(i,"Divinazione Esperta · recupera uno slot",slots);
   if(slot)await exchange(i,null,slot,1,0);
 }
}
const gm=()=>enabled()&&game.user?.isGM&&(!game.users?.activeGM||game.user===game.users.activeGM);
async function initiative(c){
 if(!gm())return;
 for(const a of new Set(values(c.combatants).map(t=>t.actor).filter(Boolean))){
   const f=feats(a);
   for(const [n,id] of [[108,"combatsuperiority"],[599,"fightingspirit"],[558,"arcaneshot"]]){
     if(!f.has(n))continue;
     const pools=values(a.items).filter(t=>norm(t.system.identifier)===id&&t.system.uses?.max);
     if(pools.length===1&&left(pools[0])===0)await recover(a,pools[0],1,1);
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
 if(f.has(895)&&!a.system.attributes.inspiration)await a.update({"system.attributes.inspiration":true});
 if(!hp||hp.value<=0)return;
 const half=(hp.effectiveMax??hp.max)/2,regen=state(tagged(a,"regen"))?.regen;
 const heal=async value=>{if(value>0)await restoreActor(a,{value,type:"healing"},{});};
 if(f.has(204)&&hp.value<=half)await heal(5+mod(a,"con"));
 if(regen)await heal(regen);
}
async function rest(a,result={}){
 if(!enabled()||!a?.isOwner||game.users?.activeGM&&game.user!==game.users.activeGM)return;
 const f=feats(a);
 if(f.has(1240)&&f.has(1238))await recover(a,f.get(1238),1);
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
 for(const [type,skip] of [["fire",f.has(794)||spell&&f.has(795)],["cold",f.has(1264)&&(item.type==="weapon"||spellClass(item)==="ranger"||subclass(item)?.cls==="ranger")],["necrotic",spell&&f.has(268)&&spellClass(item)==="cleric"]]){
   if(!skip||!damages.some(t=>t.type===type))continue;
   const obj=options.ignore??={};
   if(type==="fire"&&f.has(794)&&a.system.traits?.di?.value?.has(type)&&!obj.immunity?.has?.(type)&&obj.immunity!==true){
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
    if(!a||!feats(a).has(728)||!hp?.value||hp.value>(hp.effectiveMax??hp.max)/2)return;
    const value=await throwDice({item:feats(a).get(728),rule:{id:"subclass"}},"1d6+"+Math.floor(rank(a,{cls:"paladin"})/2));
    await restoreActor(a,{value,type:"healing"},{});
 });
 hook("dnd5e.restCompleted",rest);
}
