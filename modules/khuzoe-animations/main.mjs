import {ID} from "./catalog.mjs";
import {engine,prefs,bridgeLegacy} from "./runtime.mjs";
let instance;
export function start(options={}){
  if(instance)return instance;
  const api=engine(options);
  api.install();
  instance=api;
  api.edit=async item=>(await import("./studio.mjs")).openStudio(api,item);
  const mod=game.modules.get(ID);
  if(mod?.active)mod.api=api;
  return api;
}
export function register(options={}){
  const controls={
    quality:{name:"Qualità degli effetti",type:String,choices:{full:"Completa",lite:"Leggera",off:"Disattivati"},hint:"La modalità leggera privilegia l’impatto e limita gli effetti simultanei."},
    limit:{name:"Effetti contemporanei",type:Number,range:{min:4,max:40,step:1}},
    sound:{name:"Riproduci i suoni delle animazioni",type:Boolean},
    volume:{name:"Volume delle animazioni",type:Number,range:{min:0,max:1,step:.05}},
    cull:{name:"Salta le azioni fuori schermo",type:Boolean},
    warm:{name:"Precarica le risorse più usate",hint:"Alla selezione del token, fino a dodici animazioni per scena.",type:Boolean}
  };
  for(const [k,v]of Object.entries(controls))game.settings.register(ID,k,{
    scope:"client",config:true,default:prefs[k],...v,onChange:()=>instance?.reload({settingsOnly:true})
  });
  game.settings.register(ID,"assignments",{scope:"world",config:false,type:Object,default:{rows:[]},
    onChange:data=>instance?.book.setRules(data)});
  const Base=foundry.applications.api.ApplicationV2;
  game.settings.registerMenu(ID,"studio",{name:"Studio delle animazioni",label:"Apri studio",icon:"fa-solid fa-clapperboard",
    hint:"Crea sequenze, conserva modelli e prova le animazioni in locale.",restricted:false,
    type:class extends Base {async render(){return instance?.edit()}}});
  Hooks.on("getHeaderControlsApplicationV2",(app,buttons)=>{
    const item=app.document;
    if(item?.documentName!=="Item"||!item.isOwner)return;
    buttons.push({action:"khuzoeAnimation",label:"Animazioni",icon:"fa-solid fa-clapperboard",visible:true,
      onClick:()=>instance?.edit(item)});
  });
  // JB2A registers in sequencer.ready. The next hook is synchronous and
  // immediately precedes restoration of saved effects. Only one initializer
  // owns the transport, regardless of the order of the ready hooks.
  let ready=false;
  const init=()=>{
    if(!ready||instance||!game.modules.get("sequencer")?.active)return;
    try{start(options)}catch(e){console.warn(ID,e)}
  };
  Hooks.once("sequencerReady",()=>{
    try{bridgeLegacy()}catch(e){console.warn(ID,e)}
    init();
  });
  Hooks.once("ready",()=>{
    ready=true;
    if(globalThis.Sequencer?.Database?.flattenedEntries?.some(e=>e.startsWith("jb2a.")))init();
    else setTimeout(init,3500);
  });
}
if(globalThis.Hooks&&!globalThis.game?.ready)Hooks.once("init",()=>{
  if(game.modules.get(ID)?.active)register();
});
