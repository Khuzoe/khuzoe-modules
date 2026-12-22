import {values,scope,escape} from "./runtime/provider.mjs";
import {nativeCombat} from "./runtime/combat-provider.mjs";
const normalized=i=>String(i?.name??"").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"");
import {plans,itemLinks} from "./blocks/campaign.mjs";
import {campaignLinks} from "./blocks/form-events.mjs";
import {npcUseProfile} from "./mf-npc.mjs";
const active=i=>i?.actor?.isOwner&&i.isOwner!==false&&!i.pack&&!i.flags?.[scope]?.manualOnly;
function command(i){
 if(!active(i))return {};
 const name=normalized(i),identifier=i.system?.identifier??null,npc=i.actor.type==="npc";
 return plans.runSync("campaign.command",{name,identifier,npc,
   psychic:npc&&(identifier==="multiattack"||name==="multiattack")&&values(i.actor.items).some(t=>t.system?.identifier==="psychic-strike-melee")});
}
const available=i=>command(i).available;
let handlers=[];
export function installDispatch(...fn){handlers=fn;}
// Check the same routed command as the sheet. Contextual events by
// themselves are not proof that this NPC owns the corresponding action.
export function campaignCommand(item) {
 if(!nativeCombat()||!handlers.length||!active(item)||item.disabled||item.isSuppressed)return;
 const name=normalized(item),id=normalized({name:item.system?.identifier});
 const key=[name,id].find(k=>Object.hasOwn(itemLinks,k));
 if(!key)return;
 if(campaignLinks[key]?.includes("form.event.npc.use"))return npcUseProfile(item)?key:undefined;
 if(available(item))return key;
}
export async function mfUse(activity,usage={},dialog={},message={}){
 const item=activity?.item;
 if(!handlers.length||!active(item)||usage.khuzoeManual||usage.khuzoeInternalActivity||
    usage.midiOptions?.workflowOptions?.khuzoeInternalActivity||usage.khuzoeSessionItem)return;
 for(const fn of handlers){
  try{
   const v=await fn(activity,usage,dialog,message);
   if(v!==undefined)return v;
  }catch(e){
   console.error("Khuzoe | Capacità di campagna",e);
   ui.notifications.warn(escape(item.name)+" · "+escape(e?.message??"Verifica la scheda prima di riprovare."));
   return false;
  }
 }
}
export async function mfEmpty(item,...args){
 if(!nativeCombat()||!available(item)||values(item.system.activities).length)return;
 return mfUse({item,type:"utility",id:"mf-action"},...args);
}
function options(actor){
 return values(actor?.items).filter(i=>{const c=command(i);return c.available&&(c.additional||!values(i.system.activities).some(a=>a.canUse&&!a.flags?.cat?.hidden));});
}
export function renderMfCommands(app){
 if(!nativeCombat()||!handlers.length)return;
 const root=app.element?.querySelector?app.element:app.element?.[0],actor=app.actor??app.document;
 if(!actor?.isOwner||actor.documentName!=="Actor"||!root?.querySelector)return;
 const anchor=root.querySelector(".khz-automation-control");
 if(!anchor)return;
 const list=options(actor),old=root.querySelector(".khz-mf-command");
 if(!list.length){old?.remove();return;}
 if(old)return;
 const b=document.createElement("button");b.type="button";b.className="header-control khz-mf-command fa-solid fa-bolt";
 b.dataset.tooltip="Capacità di campagna";b.setAttribute("aria-label",b.dataset.tooltip);
 b.addEventListener("click",async ev=>{
  ev.stopPropagation();ev.preventDefault();
  const items=options(actor);
  const which=await foundry.applications.api.DialogV2.wait({window:{title:"Capacità di campagna"},rejectClose:false,
   classes:["khuzoe-choice","mf-campaign"],content:"",buttons:items.map((i,n)=>({action:"mf"+n,label:escape(i.name)+(normalized(i)==="anellodellacostituzione"?" · Alba":""),callback:()=>i.id}))});
  const item=actor.items.get(which);
  if(!available(item))return;
  const result=await mfUse({item,type:"utility",id:"mf-action"});
  if(result===undefined)ui.notifications.info("Verifica l’attività originale sulla scheda.");
 });
 anchor.before(b);
}
