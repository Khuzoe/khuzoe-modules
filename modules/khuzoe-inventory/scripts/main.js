import {InventoryWindow,report} from "./inventory.js";
import {allowed,getPins,ID,removePins,tr} from "./model.js";
import {applyColors,registerArt} from "./custom-art.js";
import {inventoryOwner} from "./transfer.js";

let current, opening=false;

function resolveActor(target) {
  if(target)return target.actor ?? target.document?.actor ?? target;
  // The HUD may follow combat or stay pinned even when nothing is selected.
  const selected=globalThis.canvas?.tokens?.controlled?.at(-1);
  return selected?.actor ?? selected?.document?.actor ?? game.user.character
    ?? game.khuzoeMonsterHud?.getToken?.()?.actor;
}

async function open(target,{toggle=false}={}){
  if(opening)return;
  opening=true;
  try {
    const actor=inventoryOwner(resolveActor(target));
    if(toggle && current?.rendered && (!actor || actor===current.actor))return await current.close();
    if(!allowed(actor))return ui.notifications.warn(tr("Denied"));
    if(current?.rendered && current.actor!==actor)await current.close();
    if(current?.rendered){
      if(current.minimized)await current.maximize();
      current.bringToFront();
      await current.refresh();
    }else{
      current=new InventoryWindow(actor);
      await current.render({force:true});
    }
    return current;
  }catch(error){report(error);}
  finally{opening=false;}
}

function shortcut({event}={}){
  if(event?.repeat || event?.target?.closest?.("input,textarea,select,[contenteditable=true]"))return false;
  void open(null,{toggle:true});
  return true;
}

function refresh(){current?.queue();}
function register(){
  if(game.system.id!=="dnd5e")return;
  registerArt();
  game.settings.register(ID,"mode",{name:"KHI.Mode",hint:"KHI.Hint",scope:"client",config:true,
    type:String,choices:{adapted:"KHI.adapted",original:"KHI.original"},default:"adapted",onChange:refresh});
  game.settings.register(ID,"names",{name:"KHI.ShowNames",scope:"client",config:true,
    type:Boolean,default:true,onChange:refresh});
  game.settings.register(ID,"pins",{scope:"client",config:false,type:Object,default:{},
    onChange:()=>{refresh();game.khuzoeMonsterHud?.render();}});
  game.keybindings.register(ID,"toggle",{name:"KHI.Toggle",editable:[{key:"KeyI"}],onDown:shortcut});
  const api=Object.freeze({open,getPins,inventoryOwner,removePins,applyColors,toggle:target=>open(target,{toggle:true})});
  game.khuzoeInventory=api;
  game.modules.get(ID).api=api;
}

Hooks.once("init",register);
Hooks.on("getHeaderControlsActorSheetV2",(sheet,controls)=>{
  const actor=sheet.actor??sheet.document;
  if(!allowed(actor)||!Array.isArray(controls))return;
  controls.unshift({action:ID,label:"KHI.Open",icon:"fa-solid fa-bag-shopping",onClick:()=>open(actor)});
});
for(const event of ["updateActor","createItem","updateItem","deleteItem","createActiveEffect","updateActiveEffect","deleteActiveEffect"]){
  Hooks.on(event,doc=>{
    if(!current?.rendered)return;
    const actor=doc.documentName==="Actor"?doc:doc.actor??doc.parent?.actor??doc.parent;
    if(actor===current.actor||actor?.uuid===current.actor.uuid||actor?.id===current.actor.id)refresh();
  });
}
Hooks.on("deleteActor",actor=>{if(current?.actor.id===actor.id)void current.close();});
Hooks.on("deleteToken",token=>{if(current?.actor.token===token)void current.close();});
Hooks.on("updateUser",user=>{if(user.id===game.user.id)refresh();});
Hooks.on("canvasTearDown",()=>{if(current?.actor.isToken)void current.close();});
