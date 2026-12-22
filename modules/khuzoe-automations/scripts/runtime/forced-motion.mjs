import {doc,gm,primary,scope} from "./provider.mjs";
import {combat,nativeCombat} from "./combat-provider.mjs";
import {combatUtils,tokenUtils} from "./scene.mjs";
import {serialize} from "./combat-core.mjs";
import {displace} from "../composer/areas.mjs";
import {tokenDistanceFeet,sceneUnitsPerFoot} from "../geometry.mjs";

import {motionId,plans as motion} from "../blocks/motion.mjs";

// Resolve the owned document locally, including imported weapon names. Never
// accept profile IDs, permissions or limits from the player's request.
const identifier=item=>{
  if(!item?.type)return null;
  if(item.type!=="weapon")return motionId(item.system?.identifier,item.type);
  const named=motionId(item.name,item.type);
  const stored=motionId(item.system?.identifier,item.type);
  return stored==="motion.psychic-crush"?stored:named;
};
const inspect=(item,query="profile",facts={})=>{
  const id=identifier(item);
  if(!id)return null;
  return motion.runSync(id,{query,type:item.type,manual:!!item.flags?.[scope]?.manualOnly,
    equipped:!!item.system?.equipped,attuned:!!item.system?.attuned,...facts});
};
export function pushDistance(item){
  return inspect(item)?.automatic??undefined;
}
function movement(item,feet,source,target){
  if(!Number.isFinite(feet))return;
  const distance=inspect(item)?.measure?tokenDistanceFeet(source,target):null;
  if(distance!==null&&!Number.isFinite(distance))return;
  return inspect(item,"move",{feet,distance,mobile:!!item.system?.activities?.get?.("KhzBladeMobl0001")});
}

// The prepared position may still be animating while the next RPC arrives.
const position=t=>[t._source?.x??t.x,t._source?.y??t.y,t._source?.elevation??t.elevation??0,t.level?.id??t.level??null];
const unchanged=(t,p)=>Array.isArray(p)&&p.length===4&&position(t).every((v,k)=>v===p[k]);
const present=(scene,t)=>scene?.tokens?.get(t.id)===t;
const onScene=(s,t)=>s&&t&&s!==t&&s.parent===t.parent&&s.parent===globalThis.canvas?.scene&&
  s.actor&&t.actor&&present(s.parent,s)&&present(t.parent,t)&&s.level===t.level;
export const canMoveDirectly=t=>game.user.isGM||t.isOwner&&t.actor?.isOwner&&t.canUserModify?.(game.user,"update",{x:t.x,y:t.y})!==false;

function warn(message){
  globalThis.ui?.notifications?.warn?.("Khuzoe · "+message);
  return false;
}

export async function forceMovement(token,{sourceToken,item,distance=5,offset}) {
  const source=doc(sourceToken),target=doc(token);
  const placement=offset!==undefined;
  if(!onScene(source,target))return warn("Movimento non disponibile. Controlla la capacità, i token e la scena.");
  const rule=placement?null:movement(item,distance,source,target);
  if(!(placement?isForcedPlacement(item):rule))return warn("Movimento non disponibile. Controlla la capacità, i token e la scena.");
  if(rule?.amount===0)return false;
  const start=position(target),origin=position(source);
  const current=()=>onScene(source,target)&&unchanged(target,start)&&unchanged(source,origin);
  try {
    if(canMoveDirectly(target)){
      const valid=()=>current()&&canMoveDirectly(target);
      if(!placement)return await displace(source,target,rule,valid);
      const point=proposal(target,offset,item);
      if(!point)return warn("Destinazione fuori dalla scena.");
      return await serialize("motion:"+target.uuid,()=>valid()&&target.move({...point,action:"displace"},{khuzoeForced:true}));
    }
    if(!gm()?.active||!nativeCombat())return warn("Per spostare il bersaglio serve un GM collegato alla scena.");
    const result=await combat().socket().executeAsGM("forcedMotion",{
      actorUuid:target.actor.uuid,sceneId:source.parent.id,sourceId:source.id,targetId:target.id,
      itemId:item.id,start,origin,...(placement?{offset}:{feet:distance})
    });
    if(result===false)return false; // No legal displacement (e.g. against a wall).
    if(result==="declined")return warn("Il GM non ha confermato lo spostamento.");
    if(!Array.isArray(result))return warn("Spostamento non autorizzato o posizione cambiata. Verifica la scena con il GM.");
    // The response can arrive before Foundry updates the token. Lightning Lure
    // measures the distance again immediately, so wait only for this update.
    for(const ms of [20,40,80,160,320]){
      if(!unchanged(target,start)||unchanged(target,result))break;
      await new Promise(resolve=>setTimeout(resolve,ms));
    }
    if(!unchanged(target,result))return warn("Verifica la posizione del bersaglio con il GM.");
    return true;
  }catch(error){
    console.warn("Khuzoe | Movimento forzato",error);
    return warn("Movimento da verificare con il GM. Non ripetere il tiro.");
  }
}

export const isForcedPlacement=item=>!!inspect(item)?.placement;

function proposal(t,offset,item) {
  if(!Array.isArray(offset)||offset.length!==3||!offset.every(Number.isFinite))return;
  const [dx,dy,dz]=offset,[x,y,z]=position(t);
  const point={x:Math.round(x+dx),y:Math.round(y+dy),elevation:z+dz};
  const {dimensions:d,grid:g}=t.parent;
  if(inspect(item)?.limit!=null){
    const unit=sceneUnitsPerFoot(t.parent),size=Number(g.size??g.sizeX);
    const from={x:x+t.width*size/2,y:y+t.height*size/2,elevation:z};
    const to={x:point.x+t.width*size/2,y:point.y+t.height*size/2,elevation:point.elevation};
    const length=g.measurePath?.([from,to])?.distance??Math.hypot(dx,dy)/size*g.distance;
    if(!Number.isFinite(length)||!Number.isFinite(unit)||!inspect(item,"placement",{length,unit,elevation:dz,size:t.actor?.system?.traits?.size??null})
      ||t.object?.checkCollision?.(to,{origin:from,type:"move",mode:"any"}))return;
  }
  const left=d.sceneX??0,top=d.sceneY??0;
  if(!(point.x>=left&&point.y>=top&&point.x+t.width*(g.sizeX??g.size)<=left+(d.sceneWidth??d.width)&&
       point.y+t.height*(g.sizeY??g.size)<=top+(d.sceneHeight??d.height)&&Number.isFinite(point.elevation)))return;
  return point;
}

// The bard already records Flourish before offering the push. In combat,
// require that turn's actual use and accept only one request for that use.
const handledFlourishes=new WeakMap();
function reserveFlourish(source,item){
  const context=tokenUtils.getCombatData(source);
  if(!context.inCombat)return true;
  const stamps=item.flags?.[scope]?.bladeFlourish?.flourishStamps;
  if(!Array.isArray(stamps)||!combatUtils.isStampedThisTurn(stamps,source.id,context))return false;
  const turn=[context.combatId,context.round,context.turn].join("/");
  if(handledFlourishes.get(source)===turn)return false;
  handledFlourishes.set(source,turn);
  return true;
}

export async function receiveForcedMotion(a,p,sender,ask) {
  const scene=globalThis.canvas?.scene;
  if(!primary()||!scene||scene.id!==p.sceneId||
     ![p.sourceId,p.targetId,p.itemId].every(v=>typeof v==="string"&&/^[\w-]{1,64}$/.test(v)))return "gmBlocked";
  const s=scene.tokens.get(p.sourceId),t=scene.tokens.get(p.targetId);
  const item=s?.actor?.items?.get(p.itemId),id=identifier(item);
  const allowed=()=>primary()&&sender.active&&(!sender.viewedScene||sender.viewedScene===scene.id)&&
    onScene(s,t)&&t.actor===a&&a.uuid===p.actorUuid&&!t.hidden&&!s.hidden&&
    s.actor.testUserPermission(sender,"OWNER")&&item?.actor===s.actor&&!item.pack&&
    s.actor.items.get(p.itemId)===item&&identifier(item)===id&&!!inspect(item)&&unchanged(s,p.origin)&&unchanged(t,p.start);
  if(!id||!allowed())return "gmBlocked";
  if(p.offset!==undefined){
    if(!isForcedPlacement(item)||p.feet!==undefined)return "gmBlocked";
    const point=proposal(t,p.offset,item);
    if(!point)return "gmBlocked";
    const [dx,dy]=p.offset.map(n=>Math.round(100*n/scene.grid.size)/100);
    const steps=[dx&&Math.abs(dx)+(dx>0?" a destra":" a sinistra"),dy&&Math.abs(dy)+(dy>0?" in basso":" in alto")].filter(Boolean);
    if(!await ask(item.name,sender.name+" · "+s.name+" → "+t.name+"\n"+
       (steps.length?"Spostamento in caselle · "+steps.join(", ")+"\n":"")+
       "Destinazione ("+point.x+", "+point.y+") · quota "+point.elevation))return "declined";
    return serialize("motion:"+t.uuid,async()=>{
      if(!allowed()||!proposal(t,p.offset,item))return "gmBlocked";
      const ok=await t.move({...point,action:"displace"},{khuzoeForced:true});
      return ok?position(t):false;
    });
  }
  const command=()=>movement(item,p.feet,s,t);
  const rule=command();
  if(!rule||rule.once&&!reserveFlourish(s,item))return "gmBlocked";
  if(rule.amount===0)return false;
  const moved=await displace(s,t,rule,()=>allowed()&&!!command());
  return moved?position(t):false;
}
