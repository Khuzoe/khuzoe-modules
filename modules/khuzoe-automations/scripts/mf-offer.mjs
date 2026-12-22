import {decide} from "./runtime/decision.mjs";
import {reactionOwner} from "./runtime/reaction-owner.mjs";

// The roller owns the decision window. A remote answer can spend a resource
// only after the roller atomically accepts it; late responses are discarded.
const open=new Map(), incoming=new Map(), passed=new WeakSet();
// Resolving an actor UUID can finish after the cancellation packet.
const closed=new Map();
function remember(k){
 if(closed.size>=256)closed.delete(closed.keys().next().value);
 closed.set(k,Date.now()+45000);
}
let send;
export function installOffers(fn){send=fn;}
const key=(id,user)=>user+"."+id;
const ref=w=>w&&typeof w==="object"?w:null;
export function continueRoll(w){
 if(!ref(w))return;
 if(w.phase==="checking"||w.phase==="attacking"||w.phase==="start")passed.add(w);
 for(const entry of open.values())if(entry.w===w)entry.skip();
}
export function readyForDamage(w){if(ref(w))passed.delete(w);}
// A card can be clicked while Counterspell is still open. Keep one intent
// and let the normal cast finish its action cost and concentration first.
export function advanceCast(w,method){
 if(w?.phase!=="start"||!w.itemCardId||w.done||w.aborted)return false;
 const action=w.activity?.type==="attack"?"rollAttack":"rollDamage";
 if(method!==action)return false;
 w.mfNext=method;
 continueRoll(w);
 return true;
}
function progress(heading,skip){
 if(!globalThis.document?.body?.append)return;
 let rail=document.getElementById("khuzoe-reaction-progress");
 if(!rail){
  rail=document.createElement("div");rail.id="khuzoe-reaction-progress";
  rail.style.cssText="position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:10000;display:grid;gap:4px;max-width:min(94vw,480px);pointer-events:none";
  document.body.append(rail);
 }
 const b=document.createElement("button");b.type="button";b.className="khuzoe-continue";
 b.style.cssText="pointer-events:auto;background:#18141bee;color:#ffdfa3;border:1px solid #ae9056;padding:6px 12px;height:auto;white-space:normal;line-height:1.35;border-radius:6px;cursor:pointer";
 b.textContent=heading?"Prosegui ›  "+heading:"Prosegui ›";b.addEventListener("click",skip);rail.append(b);
 return ()=>{b.remove();if(!rail.childElementCount)rail.remove();};
}
export function receiveControl(action,p,sender){
 if(typeof p?.id!=="string"||!p.id.length||p.id.length>60)return false;
 const k=key(p.id,sender.id);
 if(action==="mfClose"){remember(k);incoming.get(k)?.abort();return true;}
 if(action==="mfClaim")return open.get(k)?.claim()??false;
}
export async function receiveOffer(action,p,a,sender,react){
 if(!a?.isOwner||typeof p.id!=="string"||p.id.length>60||!send)return null;
 if(action==="mfOffer"&&reactionOwner(a)!==game.user.id)return null;
 const k=key(p.id,sender.id);
 if(incoming.has(k)||incoming.size>=12||closed.get(k)>Date.now())return null;
 const controller=new AbortController(),signal=controller.signal;
 incoming.set(k,controller);
 try{
  if(action==="mfHit"||action==="mfCounter"||action==="mfAbsorb"){
    const request={...p,signal,claim:async()=>!signal.aborted&&await send(sender.id,"mfClaim",{id:p.id},4000)===true};
    if(action==="mfCounter")return await (await import("./engine/reactions.mjs")).receiveCounter(a,request,sender);
    if(action==="mfAbsorb")return await (await import("./engine/reactions.mjs")).receiveAbsorb(a,request,sender);
    return await react(a,request);
  }
  if(!Array.isArray(p.options)||!p.options.length||p.options.length>120||p.options.some(t=>typeof t!=="string"||t.length>240))return null;
  const entries=p.options.map((title,index)=>({title,index}));
  const chosen=await decide({heading:String(p.heading).slice(0,200),text:"Richiesta di "+sender.name,accept:"Conferma",entries,signal});
  return signal.aborted||reactionOwner(a)!==game.user.id?null:chosen?.index??null;
 }finally{incoming.delete(k);remember(k);}
}
export async function windowFor(w,user,heading,ask,canClaim){
 if(w?.aborted||w?.done||ref(w)&&passed.has(w))return null;
 const remote=user!==game.user.id;
 const id=globalThis.foundry?.utils?.randomID?.(20)??globalThis.crypto.randomUUID();
 const k=key(id,user),controller=new AbortController();
 let finish,done=false,claimed=false,remove;
 const stop=new Promise(r=>{finish=r;});
 const entry={w,claim(){
   if(done||claimed||w?.aborted||w?.done||canClaim&&!canClaim())return false;
   claimed=true;remove?.();return true;
 },skip(){
   if(done||claimed)return;
   done=true;controller.abort();finish(null);
   if(remote&&send)void send(user,"mfClose",{id},3500).catch(()=>{});
 }};
 open.set(k,entry);
 const timer=setTimeout(()=>{if(!done&&!claimed)remove=progress(remote?null:heading,entry.skip);},270);
 try{
   const value=await Promise.race([ask({id,signal:controller.signal,claim:entry.claim}),stop]);
   return done||w?.aborted||w?.done?null:value;
 }finally{done=true;open.delete(k);clearTimeout(timer);remove?.();}
}
function offerSpell(workflow,user,p,action,label,valid){
 if(!send)return null;
 let accepted=false;
 return windowFor(workflow,user,label,async({id})=>{
   const response=await send(user,action,{...p,id},65000);
   return accepted||response?.pass===true?response:null;
 },()=>accepted=valid());
}
export const offerCounter=(w,user,p,valid)=>offerSpell(w,user,p,"mfCounter","Counterspell",valid);
export const offerAbsorb=(w,user,p,valid)=>offerSpell(w,user,p,"mfAbsorb","Absorb Elements",valid);
export async function offer(workflow,actor,{heading,entries,accept}){
 if(!entries?.length)return null;
 const id=reactionOwner(actor);
 if(!id||id===game.user.id&&actor.isOwner===false)return null;
 const choice=await windowFor(workflow,id,heading,async ({signal,id:ticket})=>{
   if(id===game.user.id)return decide({heading,entries,accept,signal});
   if(!send)return null;
   try{
    const index=await send(id,"mfOffer",{actorUuid:actor.uuid,id:ticket,heading,options:entries.map(e=>String(e.title??e.name).slice(0,240))},34000);
    return Number.isInteger(index)?entries[index]??null:null;
   }catch(e){console.warn("Khuzoe | Reazione non disponibile",e);return null;}
 });
 return choice&&reactionOwner(actor)===id?choice:null;
}
