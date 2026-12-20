import {khuzoeLog} from "../diagnostics.mjs";
import {values,doc,scope,primary} from "./provider.mjs";
import {sceneUnitsPerFoot,tokenDistanceFeet,tokenSizeForCategory} from "../geometry.mjs";
const combatData=t=>{
 const c=game.combat,token=doc(t),turn=c?.turn,round=c?.round;
 return {inCombat:!!(c?.started&&c.scene?.id===token?.parent?.id&&values(c.combatants).some(x=>x.tokenId===token.id)),combatId:c?.id,round,turn,combatantId:c?.combatant?.id};
};
const matches=(x,id,c)=>x.tokenId===id&&x.combatId===c.combatId&&x.turn===c.turn&&x.round===c.round;
export const combatUtils={
 isOwnTurn:t=>game.combat?.combatant?.tokenId===doc(t)?.id,
 isStampedThisTurn:(xs=[],id,c)=>xs.some(x=>matches(x,id,c)),
 addTurnStamp:(xs=[],id,c)=>[...xs.filter(x=>x.combatId===c.combatId&&x.round===c.round&&!matches(x,id,c)),{tokenId:id,round:c.round,turn:c.turn,combatId:c.combatId}]
};
const center=t=>doc(t).getCenterPoint?.()??doc(t).object?.center;
const move=(t,p,opts={})=>{
 t=doc(t);const c=center(t);
 if(![c?.x,c?.y,p?.x,p?.y].every(Number.isFinite))return;
 const position={x:Math.round(t.x+p.x-c.x),y:Math.round(t.y+p.y-c.y)};
 if(opts.teleport&&t.move)return t.move({...position,action:"displace"},{animate:false});
 return t.update(position,opts);
};
export const tokenUtils={
 getCombatData:combatData,
 isAlly:(a,b)=>doc(a)?.disposition===doc(b)?.disposition,
 isEnemy:(a,b)=>doc(a)?.disposition*doc(b)?.disposition<0,
 getDistance(a,b,{wallsBlock=false}={}){
   a=doc(a);b=doc(b);
   if(!a||!b||a.parent?.id!==b.parent?.id)return Infinity;
   if(wallsBlock&&a.object?.checkCollision?.(center(b),{type:"sight",mode:"any"}))return Infinity;
   if(!(a.parent?.grid?.measurePath||globalThis.canvas?.grid?.measurePath))return Infinity;
   return tokenDistanceFeet(a,b);
 },
 findNearby(a,r,o={}){
   return values(doc(a).parent?.tokens).filter(t=>t.actor&&(game.user.isGM||!t.hidden)&&
     (o.includeSelf||o.includeToken||t.id!==doc(a).id)&&tokenUtils.getDistance(a,t,o)*sceneUnitsPerFoot(t.parent)<=r&&
     (o.disposition!=="ally"||tokenUtils.isAlly(a,t))&&(o.disposition!=="enemy"||tokenUtils.isEnemy(a,t)));
 },
 teleportToken:(t,{destination})=>move(t,destination,{teleport:true,animate:false}),
 slideToken(t,{sourceToken,ray,distance=5}){
   if(!game.user.isGM&&!doc(t)?.isOwner)return false;
   const b=center(t),a=sourceToken&&center(sourceToken);
   const x=ray?.dx??(b.x-a?.x),y=ray?.dy??(b.y-a?.y),len=Math.hypot(x,y);
   if(!len)return;
   const grid=doc(t).parent.grid,s=distance*grid.size/grid.distance/len;
   return move(t,{x:b.x+x*s,y:b.y+y*s});
 }
};
export const crosshairUtils={aimCrosshair({crosshairsConfig:o={}}={}){
 return new Promise(resolve=>{
   const stage=canvas.stage, cursor=stage.cursor;
   stage.cursor="crosshair";
   const done=p=>{if(stage.cursor==="crosshair")stage.cursor=cursor;stage.off("pointerdown",choose);window.removeEventListener("keydown",key);Hooks.off("canvasTearDown",tear);resolve(p);};
   const cancel=()=>done({cancelled:true});
   const key=e=>{if(e.key==="Escape")cancel();};
   const choose=e=>{if(e.button!==0)return cancel();const {x,y}=e.getLocalPosition(stage);done({x,y,cancelled:false,shiftKey:!!e.shiftKey});};
   const tear=Hooks.once("canvasTearDown",cancel);
   stage.on("pointerdown",choose);window.addEventListener("keydown",key);
   khuzoeLog.info((o.label??"Posizione")+" · clic sulla scena, Esc per annullare");
 });
}};
const marker=a=>a?.flags?.[scope]?.summonedByKhuzoe;
function entry(actor){
 const state=marker(actor);if(!state)return;
 return {...state,actor,async place(_,opts={}){
    const scene=canvas.scene;
    const p=await crosshairUtils.aimCrosshair(opts);
    if(p?.cancelled||!scene||canvas.scene!==scene||![p?.x,p?.y].every(Number.isFinite))return;
    // A v14 prototype is data, not a TokenDocument. Use the same pivot as redeployment.
    const {tokenFootprint}=await import("../summon-placement.mjs");
    const {center:c}=tokenFootprint(scene,actor.prototypeToken);
    return summons.spawnSummon(this,scene,{x:Math.round(p.x-c.x),y:Math.round(p.y-c.y)},{elevation:opts.token?.elevation??0});
 }};
}
export const summons={
 getSummonData:entry,
 getSummonsBySource:d=>values(game.actors).filter(a=>marker(a)?.source===d.uuid).map(entry),
 async createSummon(owner,source,time,options={}){
   const data=source.toObject();
   delete data._id;delete data.folder;delete data._stats;
   foundry.utils.mergeObject(data,options.updates??{});
   data.name=options.name??data.name;
   data.ownership={default:0,...Object.fromEntries(values(game.users).filter(u=>!u.isGM&&owner.testUserPermission?.(u,"OWNER")).map(u=>[u.id,3]))};
   const t=data.prototypeToken;
   t.name=data.name;t.actorLink=true;
   if(options.disposition!=null)t.disposition=options.disposition;
   if(options.avatarImg)data.img=options.avatarImg;
   if(options.tokenImg)t.texture.src=options.tokenImg;
   if(options.size){data.system.traits.size=options.size;Object.assign(t,tokenSizeForCategory(options.size));}
   data.flags??={};
   // A summon is a disposable copy, even when its model is a linked wiki NPC.
   (data.flags["cripta-wiki-sync"]??={}).excludeFromSync=true;
   (data.flags[scope]??={}).summonedByKhuzoe={ownerUuid:owner.uuid,source:options.sourceDocument?.uuid,
     initiative:options.initiative,expires:options.duration?time+options.duration:null};
   const actor=await CONFIG.Actor.documentClass.create(data,{renderSheet:false,keepEmbeddedIds:true});
   if(!actor)throw Error("Creazione dell’evocazione non riuscita");
   return entry(actor);
 },
 async spawnSummon(row,scene,point,more={}){
   const td=await row.actor.getTokenDocument({...point,...more,actorLink:true},{parent:scene});
   const [created]=await scene.createEmbeddedDocuments("Token",[td.toObject()],{cat:{summonCreate:true}});
   const combat=game.combat;
   if(created&&combat?.scene?.id===scene.id&&["standard","follows"].includes(row.initiative)&&game.user.isGM){
     const owner=values(combat.combatants).find(t=>t.actor?.uuid===row.ownerUuid);
     const [added]=await combat.createEmbeddedDocuments("Combatant",[{tokenId:created.id,sceneId:scene.id,actorId:row.actor.id,
       initiative:row.initiative==="follows"&&owner?.initiative!=null?owner.initiative-0.01:null}]);
     if(added&&row.initiative==="standard")await combat.rollInitiative([added.id]);
   }
   return created;
 },
 async deleteSummon(row){
   const actor=row?.actor;
   if(!actor||!marker(actor)||game.actors.get(actor.id)!==actor)return;
   for(const scene of values(game.scenes)){
     const ids=values(scene.tokens).filter(t=>t.actorId===actor.id).map(t=>t.id);
     if(ids.length)await scene.deleteEmbeddedDocuments("Token",ids);
   }
   await actor.delete({cat:{summonDelete:true}});
 },
 async expire(now){
   if(!primary())return;
   for(const a of values(game.actors)){const e=marker(a);if(e?.expires&&e.expires<=now&&!a.flags[scope]?.campaignSummon)await summons.deleteSummon(entry(a));}
 }
};
