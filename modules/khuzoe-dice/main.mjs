import {id,defaults,settings,stream,rollFormula} from "./rolls.mjs";
import {configure,show,stopFor,clear,stats} from "./stage.mjs";
import {trays} from "./tray.mjs";
import {preferences} from "./studio.mjs";

let refreshTrays,Studio;
function openSettings(){
  const existing=foundry.applications.instances.get("khuzoe-dice-studio");
  if(existing){existing.bringToFront();return existing}
  const app=new Studio();
  app.render({force:true});
  return app;
}
const use3D=()=>!game.modules.get("dice-so-nice")?.active;
function apply(cfg){
  if(use3D())configure({...defaults,...cfg});
  refreshTrays?.();
}
Hooks.once("init",()=>{
  Studio=preferences();
  game.settings.register(id,"config",{scope:"client",config:false,type:Object,default:{...defaults},onChange:apply});
  game.settings.register(id,"pins",{scope:"client",config:false,type:Array,default:[],onChange:()=>{
    for(const tray of document.querySelectorAll(".kzd-tray"))tray.updatePins();
  }});
  game.settings.registerMenu(id,"studio",{name:"Dadi e barra dei tiri",label:"Personalizza",icon:"fa-solid fa-dice-d20",
    hint:"Aspetto, texture, animazioni e barra della chat per questo dispositivo.",restricted:false,type:Studio});
  game.modules.get(id).api=Object.freeze({openSettings,roll:rollFormula,clear,stats});
  refreshTrays=trays(openSettings);
});
Hooks.once("ready",()=>{
  apply(settings());
  if(!use3D())return;
  const playback=stream((doc,dice)=>{
    // Let the document event finish before touching layout. No socket,
    // message updates, chat hiding, artificial delay or roll evaluation.
    queueMicrotask(()=>{
      try{
        if(doc.visible&&doc.isContentVisible&&game.messages.get(doc.id)===doc)show(dice,doc);
      }catch(e){console.warn("Khuzoe Dice | Anteprima saltata",e)}
    });
  });
  Hooks.on("createChatMessage",doc=>playback.receive(doc));
  Hooks.on("updateChatMessage",(doc,change)=>{
    if(!doc.visible||!doc.isContentVisible)return stopFor(doc);
    playback.receive(doc,change);
  });
  Hooks.on("deleteChatMessage",doc=>{playback.remove(doc);stopFor(doc)});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)clear()});
  window.addEventListener("resize",clear,{passive:true});
});
