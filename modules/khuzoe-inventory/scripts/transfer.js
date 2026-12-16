import {allowed,category,itemName,owns,quantity,tr} from "./model.js";
import {writable} from "./creation.js";

// Khuzoe stores the original target independently from the caster and
// the creature template. Only follow explicit transformation references.
export function inventoryOwner(actor){
  const visited=new Set();
  while(actor&&allowed(actor)&&!visited.has(actor)){
    visited.add(actor);
    const flags=actor.flags??{},kh=flags["khuzoe-automations"];
    const form=kh?.wildShape?.active?kh.wildShape:kh?.shapechange;
    const native=actor.isPolymorphed||flags.dnd5e?.isPolymorphed;
    if(!form&&!native)return actor;
    const uuid=form?.originalActorUuid;
    const id=form?.originalActorId||/^Actor\.([^.]+)$/.exec(uuid)?.[1]||flags.dnd5e?.originalActor;
    let original;
    if(uuid?.startsWith("Scene.")){
      try{original=globalThis.fromUuidSync?.(uuid);}catch{}
      if(original?.uuid!==uuid)return null;
    }else if(id)original=game.actors?.get(id);
    if(!original||original===actor)return null;
    actor=original;
  }
  return null;
}

function movable(actor,item){
  return writable(actor)&&owns(actor,item)&&category(item)&&quantity(item)>0&&item.canUserModify?.(game.user,"update")!==false;
}

export function accepts(actor,item,targetId){
  if(!movable(actor,item))return false;
  const seen=new Set([item.id]);
  let id=targetId;
  while(id){
    const bag=actor.items.get(id);
    if(seen.has(id)||!owns(actor,bag)||bag.type!=="container"||quantity(bag)<=0)return false;
    seen.add(id);
    id=bag.system.container;
  }
  return true;
}

export async function moveItem(actor,item,from,to){
  if((item?.system?.container||"")!==from||!accepts(actor,item,to))return false;
  if(from===to)return true;
  return !!await item.update({"system.container":to||null});
}

export async function deleteItem(actor,item,valid){
  const permitted=()=>valid()&&owns(actor,item)&&writable(actor)&&category(item)
    &&item.canUserModify?.(game.user,"delete")!==false;
  const filled=()=>item.type==="container"&&Array.from(actor.items).some(child=>child.system.container===item.id);
  if(!permitted())return false;
  if(filled()){ui.notifications.warn(tr("NotEmpty"));return false;}
  const count=quantity(item),name=itemName(item),from=item.system.container;
  const html=s=>foundry.utils.escapeHTML(String(s));
  const ok=await foundry.applications.api.DialogV2.confirm({
    window:{title:tr("Delete")},modal:true,rejectClose:false,
    content:`<p>${html(actor.name)} · <strong>${html(name)} × ${count}</strong></p><p>${html(tr("ConfirmDelete"))}</p>`,
    yes:{label:tr("Delete"),icon:"fa-solid fa-trash-can"}
  });
  if(ok!==true)return false;
  if(!permitted()||filled()||quantity(item)!==count||itemName(item)!==name||item.system.container!==from){
    ui.notifications.warn(tr("Changed"));return false;
  }
  return !!await item.delete();
}

// The Foundry canvas dispatches dropCanvasData for this Item UUID. Merchant
// owns the entire ground transaction including the quantity dialog and bundles.
export function attachTransfers(app,host,report){
  let drag=null;
  const destination=e=>e.target.closest("[data-bag],[data-main],.ki-stock");
  const targetId=el=>el.dataset.bag??(el.hasAttribute("data-main")?"":app.bag);
  const clear=()=>{
    host.querySelector(".ki-drop")?.classList.remove("ki-drop");
    host.classList.remove("ki-dragging");
    drag=null;
  };
  host.addEventListener("dragstart",e=>{
    const source=e.target.closest("[data-item],[data-bag],.ki-hero");
    if(!source)return;
    const actor=app.actor;
    const item=actor.items.get(source.dataset.item||source.dataset.bag||app.current?.id);
    if(app.busy||app.editor||app.page!=="items"||!movable(actor,item)||!item.uuid){e.preventDefault();return;}
    drag={actor,item,from:item.system.container||""};
    e.dataTransfer.effectAllowed="copyMove";
    e.dataTransfer.setData("text/plain",JSON.stringify({type:"Item",uuid:item.uuid,actorId:actor.id,itemId:item.id}));
    host.classList.add("ki-dragging");
  });
  host.addEventListener("dragover",e=>{
    if(!drag)return;
    e.preventDefault();e.stopPropagation();
    const el=destination(e);
    const ok=el&&accepts(drag.actor,drag.item,targetId(el));
    host.querySelector(".ki-drop")?.classList.remove("ki-drop");
    if(ok)el.classList.add("ki-drop");
    e.dataTransfer.dropEffect=ok?"move":"none";
  });
  host.addEventListener("dragleave",e=>{
    if(!host.contains(e.relatedTarget))host.querySelector(".ki-drop")?.classList.remove("ki-drop");
  });
  host.addEventListener("dragend",clear);
  host.addEventListener("drop",async e=>{
    e.preventDefault();e.stopPropagation();
    const el=destination(e),source=drag;
    clear();
    if(!el||!source||app.busy||app.editor||host!==app.host||app.actor!==source.actor)return;
    const {actor,item,from}=source,to=targetId(el);
    app.busy=true;
    try{
      if(!await moveItem(actor,item,from,to))return ui.notifications.warn(tr("InvalidMove"));
      app.cat="all";app.query="";app.bag=to;
      app.selected=item.type==="container"?null:item.id;
      app.reveal=true;
    }catch(error){report(error);}
    finally{app.busy=false;app.queue();}
  });
}
