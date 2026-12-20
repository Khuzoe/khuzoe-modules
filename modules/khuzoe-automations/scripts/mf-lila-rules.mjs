import {doc,values,scope,actorToken} from "./runtime/provider.mjs";
import {combat} from "./runtime/combat-provider.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {grantExtraTurns} from "./mf-gear-turns.mjs";
import {plans} from "./blocks/party.mjs";

export const key=value=>String(value??"").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"");
export const named=(item,name)=>!!item&&!item.flags?.[scope]?.manualOnly&&
 (key(item.name)===key(name)||key(item.system?.identifier)===key(name));
export const feat=(a,name)=>values(a?.itemTypes?.feat??a?.items).find(i=>i.type==="feat"&&named(i,name));
export const own=a=>a?.flags?.[scope]??{};
export const living=t=>!!t?.actor&&!(t.actor.statuses?.has?.("dead")||t.actor.system?.attributes?.hp?.value<=0);
export const active=e=>e&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired;
export const scene=()=>globalThis.canvas?.scene;
export const fey=a=>["fey","fatato","fata"].includes(key(a?.system?.details?.type?.value??a?.system?.details?.type??a?.system?.traits?.type?.value));
export const canSee=(source,t)=>!!source&&!!t&&!t.hidden&&combat()?.canSee?.(source.object??source,t.object??t)!==false;
export const inRange=(s,t,r)=>s&&t&&s.parent===t.parent&&tokenDistanceFeet(s,t)<=r+0.001;
export const turn=()=>game.combat?.started?[game.combat.id,game.combat.round,game.combat.combatant?.id??game.combat.turn].join("/"):null;
export const currentSource=(a)=>doc(game.combat?.combatant?.actor?.uuid===a.uuid?game.combat.combatant.token:null)??actorToken(a);
export const linked=a=>own(a).mfAttuned;
export function isLinked(a,t){
  return !!t?.actor&&t.actor.uuid!==a.uuid&&linked(a)===t.actor.uuid&&!own(t.actor).campaignSummon;
}
function companion(a,t,source,purpose){
  if(!living(t)||!source||source.parent!==t.parent||t.hidden)return false;
  const summon=own(t.actor).campaignSummon;
  const linked=isLinked(a,t),family=summon?.owner===a.uuid&&!summon?.hostile?summon?.key:null;
  if(!linked&&!family)return false;
  const feet=tokenDistanceFeet(source,t);
  if(!Number.isFinite(feet))return false;
  return plans.runSync("party.companion",{alive:living(t),hidden:!!t.hidden,sameScene:true,
    feet,linked,summon:family??null,purpose,permanentUsed:!!own(a).mfPedineSpent,summonUsed:!!summon?.extraTurn});
}
export function canCommand(a,t,source=currentSource(a)){
  return living(source)&&companion(a,t,source,"command");
}
export function readyToAid(a,t,source=currentSource(a)){
  return companion(a,t,source,"share");
}
export function uniqueTokens(tokens){
  return [...new Map(tokens.filter(t=>t?.actor).map(t=>[t.actor.uuid,t])).values()];
}
// Validate the state again as GM. A new clone gets a new stamp; a permanent
// companion consumes the owner's shared long-rest allowance even if changed.
export async function extraTurns(a,tokens,source,stamp){
  return withDocumentLock(a,"mfPedine",async()=>{
    if(!game.user?.isGM||!stamp||stamp!==turn()||!feat(a,"Muovere le Pedine")||!tokens.length||
        game.combat?.combatant?.actor?.uuid!==a.uuid||uniqueTokens(tokens).length!==tokens.length||
        combat()?.hasUsedBonusAction?.(a)||tokens.some(t=>!canCommand(a,t)))return false;
    const undo=[];
    let committed=false;
    try{
      committed=await plans.run("party.command",{ownTurn:true,ready:true,count:tokens.length},{
        "turn.add":async()=>{
          undo.push(await grantExtraTurns(a,tokens,{source}));
          return true;
        },
        "resource.mark":async()=>{
          for(const t of tokens){
            const owner=isLinked(a,t)?a:t.actor;
            const path=owner===a?"mfPedineSpent":"campaignSummon.extraTurn";
            if(!(await owner.update({["flags."+scope+"."+path]:stamp})))throw Error("Turno non registrato.");
            undo.push(()=>owner.update({["flags."+scope+"."+path]:null}));
          }
        },
        "state.current":()=>{if(turn()!==stamp)throw Error("Il turno è cambiato.");return true;},
        "action.spend":async()=>{await combat().setBonusActionUsed(a);}
      });
      return committed;
    }finally{
      if(!committed)await Promise.allSettled(undo.map(restore=>Promise.resolve().then(restore)));
    }
  });
}
export const allureRange=level=>plans.runSync("party.allure-range",{level:Number(level)});
export const loyaltyDuration=level=>plans.runSync("party.loyalty-days",{level:Number(level)});
export const spellKey=item=>item?.type==="spell"&&["lilasfeylink","lilasprovokingallure","lilasdutyofloyalty","lilastidyingword"].find(id=>named(item,id));
export const queenSplit=amount=>plans.runSync("party.split",{amount});
export function feyLink(a){
  return values(a?.effects).find(e=>active(e)&&own(e).mfLila?.kind==="lilasfeylink");
}
export function shareOptions(a,token,tokens){
  const list=[];
  const queen=feat(a,"Per la regina");
  const stamp=turn();
  for(const t of uniqueTokens(tokens)){
    if(t.actor===a||!living(t)||t.hidden)continue;
    const bind=feyLink(t.actor);
    if(!bind&&!queen)continue;
    const eligible=plans.runSync("party.share-check",{living:true,hidden:false,other:true,enabled:!!queen,
      bound:!!bind&&own(bind).mfLila?.caster===a.uuid,turn:!!stamp,used:own(a).mfQueenStamp===stamp,companion:!!queen&&readyToAid(a,t,token)});
    if(eligible.link)list.push({kind:"link",token:t,item:bind});
    if(eligible.queen)list.push({kind:"queen",token:t,item:queen});
  }
  return list;
}
// Only the extra roll produces healing. Do not include an unrelated force
// attack in this total. Count generic reductions last, capped at actual damage.
export function forceParts(entry,workflow){
  const i=workflow.damageRolls?.findIndex(r=>r.options?.mfFeyForce);
  if(i==null||i<0)return {extra:0,reduction:0};
  const details=entry.damageDetail??[];
  const byType=details.filter(d=>d.type==="force");
  let value=details[i]?.type==="force"?Number(details[i].value):byType.length===1?Number(byType[0].value):0;
  const force=workflow.damageRolls.filter(r=>r.options?.type==="force");
  const total=force.reduce((n,r)=>n+Number(r.total),0);
  const number=x=>Number.isFinite(Number(x))?Number(x):0;
  return plans.runSync("party.link-parts",{merged:byType.length===1&&force.length>1,force:number(byType[0]?.value),
    base:number(value),total:number(total),bonus:number(workflow.damageRolls[i].total),
    adjustments:details.filter(d=>d.type==="none"||d.type==="midi-none").map(d=>number(d.value))});
}
export function feyForce(entry,workflow){
  return plans.runSync("party.link-yield",forceParts(entry,workflow));
}
