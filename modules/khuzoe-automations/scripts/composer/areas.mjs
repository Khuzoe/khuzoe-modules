import {scope,values,doc,primary} from "../runtime/provider.mjs";
import {isTeleportAction,positionChanged} from "../movement-compat.mjs";
import {serialize} from "../runtime/combat-core.mjs";
import {circularAuraTokenDistance,sceneUnitsPerFoot} from "../geometry.mjs";
import {khuzoeLog} from "../diagnostics.mjs";

import {living,turnId} from "./memory.mjs";
import {recoverAuraLoss,pulse} from "./pulse.mjs";
let tracker,scene;
export const areaTurn=(t,c,state)=>tracker?.start(t,turnId(c,state));
const warn=e=>khuzoeLog.warn("Aura · "+e.message);
// During movement Foundry animates the prepared fields, even inside updateToken.
// Read the committed footprint for geometry only. Keep real documents in contacts,
// event recipients and socket payloads. Stationary tokens need no projection.
function placed(t){
  const p=t?._source;
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||
    (p.x===t.x&&p.y===t.y&&(p.elevation??t.elevation)===t.elevation&&
     (p.width??t.width)===t.width&&(p.height??t.height)===t.height))return t;
  return {x:p.x,y:p.y,elevation:p.elevation??t.elevation,width:p.width??t.width,height:p.height??t.height,
    level:t.level,object:t.object,parent:t.parent,uuid:t.uuid};
}
const body=t=>{
  const g=t.parent.grid,w=(g.sizeX??g.size)*t.width,h=(g.sizeY??g.size)*t.height;
  return {x:t.x+w/2,y:t.y+h/2,w,h};
};
const intersects=(p,q)=>Math.abs(p.x-q.x)<(p.w+q.w)/2-0.01&&Math.abs(p.y-q.y)<(p.h+q.h)/2-0.01;
const unit=scene=>Number(scene.grid?.size)/Number(scene.grid?.distance)*sceneUnitsPerFoot(scene);
export function destination(source,target,r){
  const scene=source?.parent;
  if(!scene?.grid||scene!==target?.parent||target===source||!target.object?.checkCollision||
    !["push","pull"].includes(r.action))return;
  // A pull may end a fraction of a foot short of a full step on a metric grid.
  if(typeof r.amount==="number"?!(r.amount>0&&r.amount<=999):!(/^[1-9]\d{0,2}$/).test(r.amount))return;
  const end=placed(target),from=body(placed(source)),start=body(end),dx=start.x-from.x,dy=start.y-from.y;
  const length=Math.hypot(dx,dy),sign=r.action==="pull"?-1:1;
  const distance=Number(r.amount)*unit(scene), D=scene.dimensions;
  if(!(distance>0&&length>0&&Number.isFinite(distance)&&D))return;
  const left=D.sceneX??0,top=D.sceneY??0,right=left+(D.sceneWidth??D.width),bottom=top+(D.sceneHeight??D.height);
  if(!Number.isFinite(right+bottom))return;
  const obstacles=values(scene.tokens).filter(t=>t!==target&&t.actor&&t.level===target.level).map(placed)
    .filter(t=>(t.elevation??0)===(end.elevation??0)).map(body);
  const step=Math.max(1,Math.min(scene.grid.size/5,start.w/2,start.h/2));
  const count=Math.ceil(Math.min(distance,Math.hypot(right-left,bottom-top))/step);
  let best;
  for(let i=1;i<=count;i++){
    const scale=sign*Math.min(i*step,distance)/length;
    const x=Math.round(end.x+scale*dx),y=Math.round(end.y+scale*dy);
    const p={...start,x:x+start.w/2,y:y+start.h/2};
    if(x<left||y<top||x+start.w>right||y+start.h>bottom||
      target.object.checkCollision({x:p.x,y:p.y},{type:"move",mode:"any"})||
      obstacles.some(q=>intersects(p,q)&&(!intersects(start,q)||Math.hypot(q.x-p.x,q.y-p.y)<=Math.hypot(q.x-start.x,q.y-start.y))))break;
    if(x!==end.x||y!==end.y)best={x,y};
  }
  return best;
}
export function displace(s,t,r,stillValid){
  const a=doc(s),b=doc(t);
  return serialize("motion:"+b?.uuid,async()=>{
    if(stillValid&&!stillValid())return false;
    const p=destination(a,b,r);
    if(!p)return false;
    const opts={khuzoeForced:true};
    const result=b.move?await b.move({...p,action:"displace"},opts):await b.update(p,opts);
    return result!==false&&result!==null;
  });
}
const allowed=(s,t,r)=>s!==t&&t.actor&&s.actor?.uuid!==t.actor.uuid&&s.level===t.level&&
  (r.when==="living"?living(t.actor):r.when==="ally"?s.disposition===t.disposition:r.when==="enemy"?s.disposition*t.disposition<0:true);
function within(s,t,r){
  if(!allowed(s,t,r))return false;
  const to=placed(t);
  if(circularAuraTokenDistance(placed(s),to)>r.cap)return false;
  const {x,y}=body(to);
  return !s.object?.checkCollision?.({x,y},{type:"sight",mode:"any"});
}
function crosses(s,t,r,moved,prev){
  if(!prev||!allowed(s,t,r)||s!==moved&&t!==moved)return false;
  const sourceMoved=moved===s;
  s=placed(s);t=placed(t);moved=sourceMoved?s:t;
  if(prev.elevation!==moved.elevation)return false;
  const a=body(moved),b=body(sourceMoved?t:s);
  const dx=prev.x-moved.x,dy=prev.y-moved.y;
  if(!dx&&!dy)return false;
  const f=((b.x-a.x)*dx+(b.y-a.y)*dy)/(dx*dx+dy*dy);
  if(f<=0||f>=1)return false;
  const point={x:a.x+dx*f,y:a.y+dy*f},src=body(s);
  const radius=Math.max(src.w,src.h)/2+r.cap*unit(s.parent);
  if(Math.hypot(b.x-point.x,b.y-point.y,((t.elevation??0)-(s.elevation??0))*unit(s.parent)/sceneUnitsPerFoot(s.parent))>radius)return false;
  return !moved.object?.checkCollision?.({x:b.x,y:b.y},{origin:point,type:"sight",mode:"any"});
}
const stamp=t=>({x:t.x,y:t.y,elevation:t.elevation});
const marker=e=>e.flags?.[scope]?.area;
const areaId=(scene,item,r)=>[scene.id,item.uuid,r.index].join("/");
const identity=(s,r,t)=>[s.uuid,r.item.uuid,r.rule.index,t.uuid].join("/");
export function areaTracker(scene,api){
  const sources=new Map(),positions=new Map(),contacts=new Map();
  let active=true;
  const refresh=t=>{
    const rows=api.areasOf(t.actor);
    if(rows.length)sources.set(t.uuid,{t,rows});else sources.delete(t.uuid);
    positions.set(t.uuid,stamp(placed(t)));
  };
  async function reconcile(a,desired){
    if(!a?.isOwner)return;
    const remove=[];
    for(const e of values(a.effects)){
      const mark=marker(e);
      if(!mark||mark.scene!==scene.id||e.transfer)continue;
      const match=desired.get(mark.id);
      if(match&&mark.signature===match.signature)desired.delete(mark.id);
      else remove.push(e.id);
    }
    if(remove.length)await a.deleteEmbeddedDocuments("ActiveEffect",remove);
    const data=[];
    for(const [id,{item,rule,signature}] of desired){
      const effect=api.effectFor(item,rule.index,globalThis.CONFIG?.statusEffects??[]);
      if(!effect)continue;
      const f=effect.flags[scope];
      delete effect.duration;delete f.lifetime;
      f.area={id,scene:scene.id,signature};
      data.push(effect);
    }
    if(data.length)await a.createEmbeddedDocuments("ActiveEffect",data);
  }
  function update({moved,deleted,initial=false,refreshAll=false,teleport=false,stop=false}={}){
    if(!active)return;
    const previous=moved&&positions.get(moved.uuid);
    const events=[],dirty=new Set();
    if(initial||refreshAll){
      sources.clear();positions.clear();
      for(const t of values(scene.tokens)){
        refresh(t);
        if(t.actor&&values(t.actor.effects).some(e=>marker(e)?.scene===scene.id))dirty.add(t.actor);
      }
    }
    if(deleted){sources.delete(deleted.uuid);positions.delete(deleted.uuid);}
    if(moved)refresh(moved);
    if(stop){sources.clear();active=false;}
    if(!sources.size&&!contacts.size&&!dirty.size)return;
    const all=values(scene.tokens).filter(t=>t!==deleted&&t.actor);
    const next=new Map(),full=!moved||refreshAll;
    if(!full)for(const [k,v] of contacts)if(v.s!==moved&&v.t!==moved)next.set(k,v);
    for(const {t:s,rows} of sources.values()){
      for(const pair of rows)for(const t of full||s===moved?all:[moved]){
        const {item,rule}=pair,id=identity(s,pair,t);
        const inside=within(s,t,rule),old=contacts.get(id);
        const through=!old&&!inside&&!teleport&&rule.event!=="aura"&&crosses(s,t,rule,moved,previous);
        if(inside)next.set(id,{s,t,item,rule,actor:t.actor});
        if(rule.event==="aura"&&inside&&(!old||refreshAll||old.actor!==t.actor))dirty.add(t.actor);
        if(initial||!inside&&!through)continue;
        if(!old&&["enter","pulse"].includes(rule.event)||through&&rule.event==="leave")events.push({s,t,item,rule,stamp:turnId()});
      }
    }
    for(const [k,v] of contacts){
      const {s,t,actor,item,rule}=v;
      if(next.has(k)&&next.get(k).actor===actor)continue;
      if(rule.event==="aura")dirty.add(actor);
      if(!stop&&!initial&&rule.event==="leave"&&s!==deleted&&t!==deleted&&
        sources.get(s.uuid)?.rows.some(row=>row.item===item&&row.rule.index===rule.index&&row.rule.event==="leave"))events.push(v);
    }
    contacts.clear();
    const groups=new Map();
    for(const [k,v] of next){
      contacts.set(k,v);
      const {rule,item,actor}=v;
      if(rule.event!=="aura"||!dirty.has(actor))continue;
      if(!groups.has(actor))groups.set(actor,new Map());
      groups.get(actor).set(areaId(scene,item,rule),{item,rule,signature:JSON.stringify([item.name,item.img,rule])});
    }
    if(!dirty.size&&!events.length)return;
    // Capture transitions synchronously, then serialize document writes.
    return serialize("area:"+scene.id,async()=>{
      if(!primary())return;
      for(const a of dirty)try{await reconcile(a,groups.get(a)??new Map());}catch(e){warn(e);}
      for(const event of events)try{
        if(event.rule.event==="pulse"){await (api.pulse??pulse)(event,event.stamp);continue;}
        await api.fire(event.item,event.rule,event.s,event.t);}catch(e){warn(e);}
    });
  }
  const start=(t,stamp)=>{
    if(!contacts.size)return;
    const tasks=[];
    for(const v of contacts.values()){
      if(v.rule.event==="pulse"&&v.t.uuid===doc(t)?.uuid)tasks.push((api.pulse??pulse)(v,stamp).catch(warn));
    }
    if(tasks.length)return Promise.all(tasks);
  };
  return {update,start,hasSources:()=>sources.size>0,stop:()=>update({stop:true})};
}
export function installAreas(api){
  Hooks.on("dnd5e.restCompleted",(actor,result,config)=>{
    if(actor.isOwner&&(config?.longRest||result?.longRest||["long","lr"].includes(config?.type??result?.type)))void recoverAuraLoss(actor).catch(warn);
  });
  function setup(){
    if(!primary())return;
    const next=globalThis.canvas?.scene;
    if(!next)return;
    if(scene&&scene!==next)void tracker?.stop();
    scene=next;tracker=areaTracker(scene,api);
    void tracker.update({initial:true});
  }
  Hooks.on("canvasReady",setup);
  Hooks.on("userConnected",()=>{if(primary())setup();});
  const run=options=>{if(primary()&&scene&&scene===globalThis.canvas?.scene)void tracker?.update(options);};
  Hooks.on("createToken",t=>{if(scene===t.parent)run({moved:t});});
  Hooks.on("deleteToken",t=>{if(scene===t.parent)run({deleted:t});});
  Hooks.on("moveToken",(t,movement)=>{
    if(scene!==t.parent)return;
    const points=movement?.passed?.waypoints;
    if(points?.length)run({moved:t,teleport:points.some(p=>isTeleportAction(p.action))});
  });
  Hooks.on("updateToken",(t,d)=>{
    // A move has its own hook after updateToken. Leave position changes to
    // that hook so a teleport never triggers a spurious area crossing.
    if(scene!==t.parent||positionChanged(d))return;
    if(["width","height","disposition","actorId","level"].some(k=>k in d))run({moved:t});
  });
  const changed=(item,delta={})=>{
    if(!primary()||!scene||!item?.actor)return;
    if(!item.flags?.[scope]?.composition?.rules?.some(r=>["aura","enter","leave","pulse"].includes(r.event))&&
      !delta.flags?.[scope]?.composition&&!delta.flags?.[scope]?.["-=composition"])return;
    if(delta.flags?.[scope]?.turnLimits||Object.keys(delta).length&&Object.keys(delta).every(k=>["_id","sort","_stats"].includes(k)))return;
    api.invalidate(item);run({refreshAll:true,initial:true});
  };
  Hooks.on("createItem",item=>changed(item));Hooks.on("updateItem",changed);Hooks.on("deleteItem",item=>changed(item));
  for(const hook of ["createWall","updateWall","deleteWall"])Hooks.on(hook,w=>{
    if(w.parent===scene&&tracker?.hasSources())run({refreshAll:true});
  });
  if(globalThis.canvas?.ready)setup();
}
