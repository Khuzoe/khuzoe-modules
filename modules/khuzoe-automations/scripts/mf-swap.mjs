import {tokenDistanceFeet} from "./geometry.mjs";
import {doc,primary,values,scope} from "./runtime/provider.mjs";
import {combat} from "./runtime/combat-provider.mjs";
import {serialize} from "./runtime/combat-core.mjs";
import {decide} from "./blocks/form-events.mjs";
const pending=new Map();
const norm=s=>String(s??"").toLowerCase().replace(/[^a-z]/g,"");
const profileOf=item=>item&&!item.flags?.[scope]?.manualOnly&&decide("swap.profile",
  {name:norm(item.name),identifier:norm(item.system?.identifier)});
export function swapCandidate(s,t,profile){
 if(!t?.actor||!s?.actor||!profile)return false;
 const distance=tokenDistanceFeet(s,t);
 return Number.isFinite(distance)&&decide("swap.target",{profile,ally:s.disposition===t.disposition,self:s===t,distance});
}
const pos=t=>[t.x,t.y,t.elevation??0];
const same=(t,p)=>!!t&&Array.isArray(p)&&pos(t).every((n,i)=>n===p[i]);
const patch=(t,p)=>({_id:t.id,x:p[0],y:p[1],elevation:p[2]});
export function validSwap(s,t,item){
 const scene=s?.parent, profile=profileOf(item);
 if(!profile||!scene||scene!==globalThis.canvas?.scene||!t||t.parent!==scene||!s.actor||!t.actor||
    scene.tokens.get(s.id)!==s||scene.tokens.get(t.id)!==t||item.actor?.uuid!==s.actor.uuid||item.pack||
    !swapCandidate(s,t,profile))return false;
 const g=scene.grid, d=scene.dimensions;
 const box=(unit,p)=>[p.x,p.y,p.x+unit.width*(g.sizeX??g.size),p.y+unit.height*(g.sizeY??g.size),p.elevation??0];
 const overlap=([x,y,r,b,z],[a,c,e,f,h])=>z===h&&x<e&&a<r&&y<f&&c<b;
 const inside=([x,y,r,b])=>x>=d.sceneX&&y>=d.sceneY&&r<=d.sceneX+d.sceneWidth&&b<=d.sceneY+d.sceneHeight;
 const first=box(s,t),second=box(t,s);
 return inside(first)&&inside(second)&&!overlap(first,second)&&!values(scene.tokens).some(o=>o!==s&&o!==t&&
    o.actor&&(overlap(first,box(o,o))||overlap(second,box(o,o))));
}
async function write(scene,s,t,x,y,mode){
 const updates=[patch(s,x),patch(t,y)];
 if(mode){
  const {swapBenefit}=await import("./mf-va.mjs");
  for(const [j,side] of ["source","target"].entries()){
   const benefit=swapBenefit(s,mode,side);
   if(benefit)updates[j]["flags."+scope+".mfAdvantage"]=benefit;
  }
 }
 await scene.updateEmbeddedDocuments("Token",updates,{animate:false,khuzoeForced:true});
 if(same(s,x)&&same(t,y))return true;
 if((same(s,x)||same(s,y))&&(same(t,x)||same(t,y))&&(!same(s,y)||!same(t,x)))
   await scene.updateEmbeddedDocuments("Token",[patch(s,y),patch(t,x)],{animate:false,khuzoeForced:true});
 return false;
}
export async function receiveSwap(a,p,sender,ask){
 const scene=globalThis.canvas?.scene;
 if(!primary()||!scene||scene.id!==p.sceneId||!sender?.active||!sender.isGM&&sender.viewedScene&&sender.viewedScene!==scene.id)return "gmBlocked";
 const s=scene.tokens.get(p.sourceId),t=scene.tokens.get(p.targetId),item=s?.actor?.items.get(p.itemId);
 const check=()=>s?.actor===a&&a.uuid===p.actorUuid&&s.actor.items.get(p.itemId)===item&&
    (sender.isGM||!s.hidden&&!t?.hidden)&&game.users.get(sender.id)?.active&&scene===canvas.scene;
 const profile=profileOf(item);
 if(!check()||!t||!profile||p.mode!=null&&(typeof p.mode!=="string"||p.mode.length>16))return "gmBlocked";
 if(!decide("swap.mode",{consent:profile.consent,mode:p.mode??null}))return "gmBlocked";
 if(profile.consent&&!s.actor.testUserPermission(sender,"OWNER"))return "gmBlocked";
 const lock="mfSwap:"+scene.id;
 if(p.undo){
  const rec=pending.get(p.undo);
  if(!rec||rec.sender!==sender.id||s!==rec.s||t!==rec.t||rec.item!==item)return "gmBlocked";
  pending.delete(p.undo);
  return serialize(lock,async()=>check()&&same(s,rec.y)&&same(t,rec.x)&&await write(scene,s,t,rec.x,rec.y));
 }
 const ok=()=>check()&&same(s,p.start)&&same(t,p.end)&&validSwap(s,t,item);
 if(!ok())return "gmBlocked";
 if(!sender.isGM&&!await ask(item.name,sender.name+" · Confermi lo scambio fra "+s.name+" e "+t.name+"? Verifica spazio, consenso e appoggio."))return "declined";
 return serialize(lock,async()=>{
  if(!ok())return "gmBlocked";
  const x=pos(s),y=pos(t);
  if(!await write(scene,s,t,y,x,p.mode))return false;
  const ticket=foundry.utils.randomID(24);
  pending.set(ticket,{sender:sender.id,s,t,item,x,y});
  setTimeout(()=>pending.delete(ticket),60000)?.unref?.();
  return {ticket};
 });
}
export async function swap(source,target,{item,mode}){
 const s=doc(source),t=doc(target);
 if(!validSwap(s,t,item)){globalThis.ui?.notifications?.warn("Scambio impossibile. Verifica spazio e distanza.");return null;}
 const p={actorUuid:s.actor.uuid,sourceId:s.id,targetId:t.id,itemId:item.id,sceneId:s.parent.id,start:pos(s),end:pos(t),mode};
 const send=data=>primary()?receiveSwap(s.actor,data,game.user):combat().socket().executeAsGM("mfSwap",data);
 const reply=await send(p);
 if(!reply?.ticket){globalThis.ui?.notifications?.warn("Scambio non confermato dal GM.");return null;}
 return async()=>await send({...p,undo:reply.ticket})===true;
}
