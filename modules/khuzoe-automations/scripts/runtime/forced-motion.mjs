import {doc,gm,primary,scope} from "./provider.mjs";
import {combat,nativeCombat} from "./combat-provider.mjs";
import {combatUtils,tokenUtils} from "./scene.mjs";
import {serialize} from "./combat-core.mjs";
import {displace} from "../composer/areas.mjs";
import {tokenDistanceFeet,sceneUnitsPerFoot} from "../geometry.mjs";

// A fixed push/pull is derived from the source item on the GM's client.
// Never take a ray, a destination or document update options for those actions.
const rules = new Map([
  ["shove",                 ["feat",  "push", 5]],
  ["lama-del-vento",        ["weapon","push", 10]],
  ["tactical-master",       ["feat",  "push", 10]],
  ["brutal-strike",         ["feat",  "push", 15]],
  ["improved-brutal-strike",["feat",  "push", 15]],
  ["blade-flourish",        ["feat",  "push", 29]], // 5 + up to 2d12 on a critical
  ["thunderwave",           ["spell", "push", 10]],
  ["thunderous-smite",      ["spell", "push", 10]],
  ["lightning-lure",        ["spell", "pull", 10]],
  ["thorn-whip",            ["spell", "pull", 10]],
  ["gust",                  ["spell", "push", 5]],
  ["gust-of-wind",          ["spell", "push", 15]],
  ["investiture-of-wind",   ["spell", "push", 15]],
  ["yolandes-regal-presence",["spell","push", 10]]
]);

// These moves are measured from a chosen point, area or elevation. They
// always require explicit GM approval when a player doesn't own the target.
const placements = new Set(["vortex-warp","telekinesis","levitate","scatter","gravity-fissure","dust-devil",
  "control-water","grasping-vine","maelstrom","ravenous-void","reverse-gravity","bones-of-the-earth"]);
const normalize=id=>String(id??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const identifiers=new Map([...rules.keys(),...placements].map(id=>[normalize(id),id]));
const identifier=item=>{
  if(item?.type==="weapon"){
    const key=normalize(item.name);
    if((key==="psychiccrush"||normalize(item.system?.identifier)==="psychiccrush")&&!item.flags?.[scope]?.manualOnly)return "psychic-crush";
    if(key==="lamadelvento"&&item.system?.equipped&&item.system?.attuned)return "lama-del-vento";
    return;
  }
  return identifiers.get(normalize(item?.system?.identifier));
};

export function pushDistance(item){
  const id=identifier(item);
  if(id==="blade-flourish"||id==="lama-del-vento")return; // Only the specific power can push.
  const rule=rules.get(id);
  return rule?.[1]==="push"&&rule[0]===item.type?rule[2]:undefined;
}

function movement(item,feet) {
  const id=identifier(item),rule=rules.get(id);
  if(!rule || item.type!==rule[0] || !Number.isFinite(feet) || feet<=0 || feet>rule[2])return;
  if(id==="blade-flourish"){
    if(!item.system.activities?.get("KhzBladeMobl0001") || !Number.isInteger(feet) || feet<6)return;
  }else if(rule[1]==="push" && feet!==rule[2])return;
  return {action:rule[1],amount:feet};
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
  const rule=movement(item,distance);
  const placement=offset!==undefined;
  if(!(placement?isForcedPlacement(item):rule)||!onScene(source,target))return warn("Movimento non disponibile. Controlla la capacità, i token e la scena.");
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

export const isForcedPlacement=item=>item?.type==="spell"&&placements.has(identifier(item))||identifier(item)==="psychic-crush";

function proposal(t,offset,item) {
  if(!Array.isArray(offset)||offset.length!==3||!offset.every(Number.isFinite))return;
  const [dx,dy,dz]=offset,[x,y,z]=position(t);
  const point={x:Math.round(x+dx),y:Math.round(y+dy),elevation:z+dz};
  const {dimensions:d,grid:g}=t.parent;
  if(identifier(item)==="psychic-crush"){
    const unit=sceneUnitsPerFoot(t.parent),size=Number(g.size??g.sizeX);
    const from={x:x+t.width*size/2,y:y+t.height*size/2,elevation:z};
    const to={x:point.x+t.width*size/2,y:point.y+t.height*size/2,elevation:point.elevation};
    const length=g.measurePath?.([from,to])?.distance??Math.hypot(dx,dy)/size*g.distance;
    if(!(Number.isFinite(length)&&length<=10*unit+.001&&Math.abs(dz)<=10*unit+.001)
      ||t.actor?.system?.traits?.size==="grg"||t.object?.checkCollision?.(to,{origin:from,type:"move",mode:"any"}))return;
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
    s.actor.items.get(p.itemId)===item&&identifier(item)===id&&unchanged(s,p.origin)&&unchanged(t,p.start);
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
  const rule=movement(item,p.feet);
  if(id==="lama-del-vento"&&tokenDistanceFeet(s,t)>15.001)return "gmBlocked";
  if(!rule||id==="blade-flourish"&&!reserveFlourish(s,item))return "gmBlocked";
  if(rule.action==="pull"){
    const available=tokenDistanceFeet(s,t)-5;
    if(!Number.isFinite(available)||available<=0)return false;
    rule.amount=Math.min(rule.amount,available);
  }
  const moved=await displace(s,t,rule,()=>allowed()&&!!movement(item,p.feet));
  return moved?position(t):false;
}
