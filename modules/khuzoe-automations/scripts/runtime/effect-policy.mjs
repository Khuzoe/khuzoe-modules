import {bindHold,isProtection} from "./combat-flags.mjs";
import {buildCatalog,parseTick} from "../effect-catalog.mjs";
import {statExpression,statField} from "../effect-stats.mjs";
// Event names belong to Khuzoe. Older packs can keep their DAE metadata.
export const events=Object.freeze({
 turnStart:"start",turnEnd:"end",turnStartSource:"sourceStart",turnEndSource:"sourceEnd",
 "1Attack":"attack","1Hit":"hit","1Spell":"spell",isAttacked:"attacked",isHit:"struck",
 isDamaged:"damage",zeroHP:"zero",isSave:"save","1Save":"save",isCheck:"check","1Check":"check",
 isSkill:"skill","1Skill":"skill",isInitiative:"initiative",shortRest:"shortRest",longRest:"longRest",combatEnd:"combatEnd"
});
const scope="khuzoe-automations";
const names=new Set(Object.values(events));
// A passive belongs to the item. Its one-shot events must be explicitly opted
// into and independent of expiry metadata on copies applied by an activity.
export const passiveEvents=Object.freeze([...names].filter(key=>!["sourceStart","sourceEnd"].includes(key)));
export function passiveTriggers(e){
 const list=e?.flags?.[scope]?.passiveUntil;
 if(e?.type!=="base"||!e.transfer||e.flags?.["dfreds-convenient-effects"]||!Array.isArray(list))return [];
 return [...new Set(list.filter(k=>passiveEvents.includes(k)))];
}
export function readyPassive(a,e,event){
 const item=e?.parent;
 return !!(a&&item?.documentName==="Item"&&item.parent===a&&!a.pack&&!item.pack&&
   a.items?.get(item.id)===item&&item.effects?.get(e.id)===e&&
   !e.disabled&&!e.isSuppressed&&!e.duration?.expired&&passiveTriggers(e).includes(event));
}
export function policy(data){
 const flags=data?.flags,legacy=flags?.dae,own=flags?.[scope]?.lifetime;
 if(!data||data.transfer||flags?.["dfreds-convenient-effects"]||(!legacy&&!flags?.[scope]&&!own))return;
 const conditions=own?.until??legacy?.specialDuration??[];
 const until=new Set();
 if(Array.isArray(conditions))for(const event of conditions){
   const key=Object.hasOwn(events,event)?events[event]:event;
   if(names.has(key))until.add(key);
 }
 if(["sourceEnd","sourceStart"].includes(data.duration?.expiry))until.add(data.duration.expiry);
 const stack=own?.stack??({noneNameOnly:"unique",noneName:"origin",multi:"multi"}[legacy?.stackable])??"multi";
 return {until:[...until],stack:["unique","origin"].includes(stack)?stack:"multi",remove:own?.remove??(legacy?.expiryMode==="delete")};
}
export function replaces(data,other){
 if(!other||other===data||other.disabled||other.transfer||other.duration?.expired||!policy(other))return false;
 const p=policy(data);
 if(!p||p.stack==="multi"||!data.name||data.name!==other.name)return false;
 return p.stack==="unique"||!!data.origin&&data.origin===other.origin;
}
export function rollEvents(kind){
 switch(kind){
   case "save":return ["save"];
   case "check":case "tool":return ["check"];
   case "skill":return ["check","skill"];
   case "initiative":return ["initiative","check"];
   default:return [];
 }
}
export function hpEvents(before,patch){
 if(!before||!patch)return [];
 const value=patch.value??before.value,temp=patch.temp??before.temp;
 const out=[];
 if(value<before.value||Number(temp??0)<Number(before.temp??0))out.push("damage");
 if(before.value>0&&value<=0)out.push("zero");
 return out;
}
export function turnDue(e,key,combat,state){
 const start=e._source?.start??e.start;
 if(!start||start.combat!==combat.id||start.round==null||start.turn==null)return true;
 const order=state.round-start.round||state.turn-start.turn;
 if(key==="start"||key==="sourceStart")return order>0;
 if(order!==0)return order>0;
 // An end-of-next-turn spell must survive the end of its casting turn.
 return !(e.duration?.units==="seconds"&&e.duration?.value===12);
}
export function mappedChanges(changes,movement){
 let changed=false;
 const out=[];
 for(const raw of changes??[]){
   const k=raw.key,v=String(raw.value??"");
   if(/^ATL\.(alpha|light\.(dim|bright))$/.test(k)){
     out.push({...raw,key:"token."+k.slice(4)});changed=true;
   }else if(k==="system.attributes.movement.all"&&/^[*\/+-]?\d+(\.\d+)?$/.test(v)&&movement&&!(v.startsWith("/")&&Number(v.slice(1))===0)){
     const times=/^[*\/]/.test(v),value=times?(v[0]==="/"?1/Number(v.slice(1)):Number(v.slice(1))):Number(v);
     for(const mode of ["walk","fly","climb","swim","burrow"]){
       const base=Number(movement[mode]);
       if(base>0)out.push({...raw,key:"system.attributes.movement."+mode,type:times?"multiply":"add",value:String(times?value:Math.max(-base,value))});
     }
     changed=true;
   }else if(k==="system.traits.dr.midi.non-magical"&&v==="1"){
     for(const type of ["slashing","piercing","bludgeoning"])out.push({...raw,key:"system.traits.dr.value",type:"add",value:type});
     out.push({...raw,key:"system.traits.dr.bypasses",type:"add",value:"mgc"});changed=true;
   }else if(/^flags\.(?:midi-qol|khuzoe-automations)\.(advantage|disadvantage|grants)\./.test(k)&&raw.type==="custom"&&/^(1|true|0|false)$/.test(v)){
     out.push({...raw,type:"override"});changed=true;
   }else out.push(raw);
 }
 return changed?out:null;
}

// Only ordinary data can travel from one owner to a GM. Keep the system's
// v14 shape instead of interpreting v14 changes as legacy numeric modes.
const types=new Set(["add","multiply","override","upgrade","downgrade"]);
const legacyTypes={1:"multiply",2:"add",3:"downgrade",4:"upgrade",5:"override"};
const turnNames=new Set(["turnStart","turnEnd","sourceStart","sourceEnd","combatEnd","roundStart","roundEnd"]);
let catalog;
function authored(src,origin,key,type,value){
 return !!origin&&src?.uuid===origin&&src.documentName==="Item"&&!src.pack&&
   Array.from(src.effects?.values?.()??[]).some(e=>e.type==="base"&&!e.transfer&&!e.disabled&&!e.isSuppressed&&
     e.system?.changes?.some(c=>c.type===type&&c.key===key&&c.value===value));
}
function approvedTick(row,key,value,src,origin){
 if(row?.kind!=="tick"||value.length>240||!authored(src,origin,key,"custom",value))return false;
 if(bindHold({key,type:"custom",value},src))return true;
 const tick=parseTick(value);
 return !!tick&&value==="turn="+tick.turn+",damageRoll="+tick.damageRoll+",damageType="+tick.damageType;
}
export function approvedEffect(e,known,origin,integrated,identifier,src){
 if(!e||e.transfer||e.flags?.dae?.macro||e.flags?.itemacro)return;
 const list=e.system?.changes??e.changes??[];
 if(!Array.isArray(list)||list.length>48)return;
 const changes=[];
 for(const raw of list){
   const {key}=raw??{};
   let type=raw?.type??legacyTypes[raw?.mode];
   if(typeof key!=="string"||key.length>120||/(__proto__|constructor|prototype)/.test(key))return;
   const value=String(raw.value??"").trim();
   const spec=key.startsWith("flags.")?(catalog??=buildCatalog()).index.get(key):null;
   if(type==="custom"&&spec?.kind==="flag"&&integrated)type="override";
   const tick=integrated&&type==="custom"&&approvedTick(spec,key,value,src,origin);
   if(!tick&&!types.has(type))return;
   const field=/^system\.(attributes|abilities|traits|bonuses|skills)(\.[a-zA-Z0-9_-]+)+$/.test(key);
   const trait=/^system\.traits\.(dr|di|dv|ci)\.(value|bypasses)$/.test(key)&&type==="add"&&/^[a-zA-Z0-9_-]{1,42}$/.test(value);
   const dice=/^(?:system\.bonuses\.|system\.(?:abilities|skills)\.[a-z]+\.bonuses\.)/.test(key)&&type==="add"&&/^[+-]?(?:[1-9]|[1-9]\d|100)d(?:4|6|8|10|12|20)(?:[+-]\d{1,3})?$/.test(value);
   const numeric=field&&/^[+-]?\d{1,6}(?:\.\d{1,4})?$/.test(value);
   const bonus=/^flags\.(?:midi-qol|khuzoe-automations)\.(?:grants\.)?(?:advantage|disadvantage)(?:\.[a-zA-Z0-9_-]+){1,4}$/.test(key)&&type==="override"&&(["1","true"].includes(value)||spec?.kind==="flag"&&["0","false"].includes(value));
   const light=/^(?:ATL|token)\.light\.(?:dim|bright)$/.test(key)&&type==="upgrade"&&/^\d{1,3}(\.\d{1,2})?$/.test(value);
   const alpha=/^(?:ATL|token)\.alpha$/.test(key)&&type==="override"&&value==="1";
   const dynamic=(type==="add"||type==="override")&&statField(key)&&statExpression(value,type==="add"&&key.includes(".bonuses.")&&key!=="system.bonuses.spell.dc");
   const protection=integrated&&type==="override"&&key==="flags.midi-qol.grants.disadvantage.attack.all"&&
     src?.system?.identifier==="protection-from-evil-and-good"&&isProtection(value)&&authored(src,origin,key,raw.type,value);
   if(!(trait||dice||numeric||bonus||light||alpha||dynamic||tick||protection))return;
   changes.push({key,type,value,priority:Number.isInteger(raw.priority)&&raw.priority>=0&&raw.priority<=100?raw.priority:20});
 }
 const du=e.duration??{};
 const units=["seconds","rounds","turns","minutes","hours","days"].find(k=>du.units===k||Number.isFinite(du[k]))??"seconds";
 const value=du.value??du[units]??null;
 if(value!==null&&(!Number.isFinite(value)||value<0||value>31536000))return;
 const duration={units,value,expired:false};
 if(turnNames.has(du.expiry))duration.expiry=du.expiry;
 const statuses=Array.isArray(e.statuses)?e.statuses.filter(k=>known.has(k)):[];
 if(e.statuses!=null&&(!Array.isArray(e.statuses)||statuses.length!==e.statuses.length))return;
 const p=policy(e),flags={};
 if(p){
   if(integrated)flags[scope]={lifetime:{...p,remove:p.remove===true}};
   else flags.dae={specialDuration:Object.keys(events).filter(k=>p.until.includes(events[k])&&e.flags?.dae?.specialDuration?.includes(k)),
     stackable:({multi:"multi",unique:"noneNameOnly",origin:"noneName"})[p.stack],expiryMode:p.remove?"delete":"disable"};
 }
 if(origin&&identifier==="faerie-fire"&&e.flags?.[scope]?.expandedSpell?.identifier===identifier&&
    changes.some(c=>c.key.endsWith(".light.dim"))){
   (flags[scope]??={}).expandedSpell={identifier,kind:"outlined"};
 }
 return {name:String(e.name??"Khuzoe").slice(0,120),type:"base",transfer:false,origin:origin??null,
   ...([0,1,2].includes(e.showIcon)?{showIcon:e.showIcon}:{}),statuses,duration,system:{changes},flags};
}
