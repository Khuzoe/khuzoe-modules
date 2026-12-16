import {values,scope,doc} from "../runtime/provider.mjs";
import {combat} from "../runtime/combat-provider.mjs";
import {serialize} from "../runtime/combat-core.mjs";
import {saveResolved} from "./failures.mjs";
import {saveParts} from "./khuzoe-rules.mjs";
import {turnId} from "./memory.mjs";

const ns="auraPulse";
const loss=e=>e.flags?.[scope]?.auraLoss;
export async function recoverAuraLoss(a){
  const ids=values(a?.effects).filter(e=>!e.transfer&&loss(e)).map(e=>e.id);
  if(ids.length)await a.deleteEmbeddedDocuments("ActiveEffect",ids);
}
export async function reduceMaximum(a,item,n){
  if(!Number.isSafeInteger(n)||n<1||n>10000)return;
  const prior=values(a.effects).find(e=>!e.transfer&&loss(e)?.source===item.uuid);
  if(prior&&loss(prior).value>=n)return;
  const data={name:item.name+" · Riduzione PF massimi",type:"base",origin:item.uuid,img:item.img||"icons/svg/downgrade.svg",
    disabled:false,transfer:false,system:{changes:[{key:"system.attributes.hp.tempmax",value:String(-n),type:"add",priority:20}]},
    flags:{[scope]:{auraLoss:{source:item.uuid,value:n}}}};
  if(prior)await prior.update(data);
  else await a.createEmbeddedDocuments("ActiveEffect",[data]);
}
async function liveSave(a,ability,dc){
  const {requestRoll}=await import("../runtime/combat-bridge.mjs");
  return requestRoll(a,"save",ability,{dc});
}
async function liveRoll(formula,s,item){
  const roll=await new Roll(formula).evaluate();
  await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:s.actor,token:doc(s)}),flavor:foundry.utils.escapeHTML(item.name)});
  return roll.total;
}
async function liveApply(t,item,type,n){
  const [entry]=await combat().applyTokenDamage([{value:n,type,properties:new Set()}],n,new Set([t.object??t]),item);
  if(!entry?.applied)throw Error("PF dell’aura da verificare");
  return type==="healing"?0:Math.max(0,Number(entry.appliedDamage??0));
}
export function pulse({item,rule,s,t},stamp=turnId(),io={}){
  const a=t.actor,id=item.uuid+"/"+rule.index;
  return serialize("pulse:"+a.uuid,async()=>{
    const seen=a.flags?.[scope]?.[ns];
    const prior=stamp&&seen?.stamp===stamp&&Array.isArray(seen.keys)?seen.keys:[];
    if(prior.includes(id))return;
    const [ability,difficulty,dice]=saveParts(rule.amount),dc=Number(difficulty);
    const roll=await (io.save??liveSave)(a,ability,dc);
    if(!Number.isFinite(roll?.total))return;
    const passed=saveResolved(roll,dc);
    const value=await (io.roll??liveRoll)(dice,s,item);
    if(!Number.isFinite(value))return;
    const n=Math.max(0,Math.floor(value/(passed?2:1)));
    if(stamp)await a.setFlag(scope,ns,{stamp,keys:[...prior,id]});
    if(!n)return;
    const apply=io.apply??liveApply;
    const actual=await apply(t,item,rule.kind,n);
    if(rule.action!=="leech"||!(actual>0))return;
    if(!passed)await reduceMaximum(a,item,actual);
    if(actual>=2)await apply(s,item,"healing",Math.floor(actual/2));
  });
}
