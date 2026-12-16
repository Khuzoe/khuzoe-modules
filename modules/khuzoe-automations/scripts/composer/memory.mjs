// Sparse, actor-owned records. The HP writer derives each number from the
// committed change. Never accept a timer, an actor patch or a formula via RPC.
import {scope,values,primary,doc} from "../runtime/provider.mjs";
import {serialize} from "../runtime/combat-core.mjs";
import {elements} from "./khuzoe-rules.mjs";
import {khuzoeLog} from "../diagnostics.mjs";

const key="encounters";
const history=a=>Array.isArray(a.flags?.[scope]?.[key])?a.flags[scope][key]:[];
export const historyPath="flags."+scope+"."+key;
const combat=()=>globalThis.game?.combat?.started?game.combat:null;
export function turnId(c=combat(),s=c?.current??c){
  if(!c?.started||!(s?.round>0))return "";
  return [c.id,s.round,s.combatantId??c.combatant?.id??s.turn].join("/");
}
const name=s=>String(s??"").trim().toLowerCase().replace(/[-_]+/g," ");
const holy=s=>["holy water","holy water flask","acqua santa","acqua benedetta"].includes(name(s));
export const living=actor=>{
  const type=actor.system?.details?.type;
  return ![type?.value,type?.custom,typeof type==="string"?type:"",actor.system?.details?.race?.system?.type?.value]
    .some(t=>["undead","construct","non morto","costrutto"].includes(name(t)));
};
export function exposed(token){
  const sunlight=new Set(["sunlight","luce del sole","luce solare","sole","running water","acqua corrente"]);
  const environment=d=>sunlight.has(name(d?.name))||["sunlight","runningWater"].includes(d?.flags?.[scope]?.environment);
  const t=doc(token);
  return values(t?.regions).some(r=>environment(typeof r==="string"?t.parent?.regions?.get?.(r):r))||
    values(t?.actor?.effects).some(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&environment(e));
}
export function interrupted(r,t,types){
  return r.kind==="vampire"?types.has("radiant")||types.has("holyWater")||exposed(t):types.has(r.kind);
}
const expired=(v,c)=>v.combat&&v.combat!==c?.id;
const removed=new Map();
export function rememberDeleted(item){
  if(!item?.uuid||!item?.flags?.[scope]?.composition?.rules?.some(r=>r.action==="echo"))return;
  removed.set(item.uuid,{item,until:Date.now()+60000});
  if(removed.size>40)removed.delete(removed.keys().next().value);
}
export function recentSource(uuid){
  const row=removed.get(uuid);
  return row?.until>Date.now()?row.item:null;
}

// Undo has a short opaque handle, scoped to the HP writer, the actor and the
// initiating user. Reapplying never revives a record consumed at a turn boundary.
const tickets=new Map();
const empty=()=>({patch:{},record(){}});
export function stageHistory(a,before,patch,facts,sender,undo=false){
  if(!facts)return empty();
  const c=combat(), all=history(a).filter(v=>!expired(v,c)), stamp=turnId();
  if(facts.ticket){
    const t=tickets.get(facts.ticket);
    if(!t||t.actor!==a.uuid||t.sender!==sender||t.live!==undo||expired(t.row,c))return empty();
    const found=all.some(v=>v.id===t.row.id);
    if(found!==undo||!undo&&t.stamp!==stamp)return empty();
    return {patch:{[historyPath]:undo?all.filter(v=>v.id!==t.row.id):[...all,t.row]},
      record(){t.live=!undo;t.stamp=stamp;}};
  }
  const gain=(patch["system.attributes.hp.value"]??before.value)-before.value;
  const temp=(patch["system.attributes.hp.temp"]??before.temp)-before.temp;
  const delayed=gain>0&&Array.isArray(facts.echo)?facts.echo.slice(0,12)
    .filter(r=>r.kind==="any"||living(a)).map(r=>Math.floor(gain/Number(r.amount)))
    .filter(n=>Number.isSafeInteger(n)&&n>0&&n<=10000):[];
  const harm=(gain<0||temp<0&&gain===0)&&Array.isArray(facts.types)?
    [...new Set(facts.types.filter(t=>Object.hasOwn(elements,t)||t==="holyWater"))]:[];
  if(!harm.length&&!delayed.length)return empty();
  const id=foundry.utils.randomID(),row={id,combat:c?.id??"",stamp,harm,delayed};
  // Keep the last individual receipts reversible. Older hits coalesce by type.
  const next=all.filter(v=>v.harm?.length||v.delayed?.length);
  if(next.length>=96){
    const old=next.splice(0,48);
    const grouped={id:"merged",combat:c?.id??"",stamp:"",
      harm:[...new Set(old.flatMap(v=>v.harm))],delayed:old.flatMap(v=>v.delayed)};
    if(grouped.delayed.length>64)grouped.delayed=[grouped.delayed.reduce((n,x)=>n+x,0)];
    next.unshift(grouped);
  }
  return {patch:{[historyPath]:[...next,row]},ticket:id,record(){
    tickets.set(id,{actor:a.uuid,sender,row,live:true,stamp});
    if(tickets.size>512)tickets.delete(tickets.keys().next().value);
  }};
}
export function damageKinds(item,parts,watched){
  if(!watched?.size)return [];
  const types=new Set(values(parts).filter(p=>p.value>0&&Object.hasOwn(elements,p.type)).map(p=>p.type));
  if(holy(item?.system?.identifier)||holy(item?.name)||item?.flags?.[scope]?.holyWater===true)types.add("holyWater");
  return [...types].filter(t=>watched.has(t));
}
export const hasPending=a=>history(a).length>0;
export async function beginTurn(t,c,state){
  const a=t.actor, stamp=turnId(c,state);
  if(!hasPending(a))return {types:new Set(),delayed:[]};
  return serialize("hp:"+a.uuid,async()=>{
    const all=history(a), now=all.filter(v=>!expired(v,c));
    const due=now.filter(v=>!v.stamp||v.stamp!==stamp);
    const keep=now.filter(v=>v.stamp&&v.stamp===stamp);
    if(keep.length!==all.length){
      const updated=await a.update({[historyPath]:keep},{render:false});
      if(updated===false||updated===null)throw Error("Memoria del turno non aggiornata");
    }
    return {types:new Set(due.flatMap(v=>v.harm)),
      delayed:due.flatMap(v=>v.delayed).filter(n=>Number.isSafeInteger(n)&&n>0&&n<1000000)};
  });
}
export function installHistory(){
  Hooks.on("deleteItem",rememberDeleted);
  const clear=(c,actors=values(c.combatants).map(x=>x.actor))=>{
    if(!primary())return;
    for(const a of new Set(actors.filter(Boolean))){
      if(!hasPending(a)&&!a.flags?.[scope]?.auraPulse?.stamp?.startsWith?.(c.id+"/"))continue;
      void serialize("hp:"+a.uuid,async()=>{
        const all=history(a),keep=all.filter(v=>v.combat!==c.id);
        const patch={};
        if(keep.length!==all.length)patch[historyPath]=keep;
        if(a.flags?.[scope]?.auraPulse?.stamp?.startsWith?.(c.id+"/"))patch["flags."+scope+".-=auraPulse"]=null;
        if(Object.keys(patch).length)await a.update(patch,{render:false});
      }).catch(e=>khuzoeLog.warn(e.message));
    }
  };
  Hooks.on("deleteCombat",c=>clear(c));
  Hooks.on("deleteCombatant",x=>{if(x.actor&&!values(x.parent?.combatants).some(o=>o.id!==x.id&&o.actor===x.actor))clear(x.parent,[x.actor]);});
  Hooks.on("updateCombat",(c,changes)=>{if(changes.round===0)clear(c);});
}
