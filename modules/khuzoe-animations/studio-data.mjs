import {ID,ruleKey,ident,localFile,sanitize,stages} from "./catalog.mjs";

export const canBrowse=()=>game.user.can("FILES_BROWSE");
export const canUpload=()=>game.user.can("FILES_UPLOAD");
const random=()=>foundry.utils.randomID();
export const folder=()=>"worlds/"+game.world.id+"/khuzoe-animations";
const required=(value,message)=>{if(!value)throw Error(message);return value};
const title=value=>required(String(value??"").trim().slice(0,90),"Dai un nome al modello.");
const rows=value=>Array.isArray(value)?value:[];
const myRows=()=>rows(game.user.getFlag(ID,"library"));
export const myModels=lib=>myRows().filter(m=>m?.id&&m.label&&m.cfg).map(m=>({
  ...m,cfg:sanitize(m.cfg,lib),menu:"mine",status:"mine"
}));
let tail=Promise.resolve();
function write(fn){
  const task=tail.then(fn);
  tail=task.catch(()=>{});
  return task;
}
export function checkConfig(raw,lib){
  const cfg=sanitize(raw,lib);
  if(cfg.mode==="none")return cfg;
  for(const k of stages){
    if(cfg.mode==="effect"&&k!=="file")continue;
    const part=raw.phases?.[k];
    const label={start:"Lancio",file:"Fase centrale",impact:"Impatto"}[k];
    if(!part)continue;
    if(part.file&&!lib.valid(part.file))throw Error(label+" · Scegli un video, un’immagine locale o una voce JB2A.");
    if(cfg.mode!=="effect"&&part.sound){
      required(part.file,label+" · Aggiungi un video alla fase o rimuovi il suono.");
      required(lib.valid(part.sound,true),label+" · Usa un suono locale o una voce PSFX.");
    }
  }
  required(cfg.file||cfg.impact||cfg.start,"Scegli un file in almeno una fase.");
  return cfg;
}
export function storeModel(lib,{id,label,cfg}){
  return write(async()=>{
    const data=myRows().slice(),next={id:id||random(),label:title(label),cfg:checkConfig(cfg,lib)};
    required(next.cfg.mode!=="none","Scegli un movimento.");
    const index=data.findIndex(r=>r.id===id);
    if(id&&index===-1)throw Error("Il modello non esiste più. Salva una copia.");
    if(data.some(r=>r.id!==id&&ident(r.label)===ident(next.label)))throw Error("Nome già in uso. Scegli un nome diverso.");
    if(index>=0)data[index]=next;else data.push(next);
    await game.user.setFlag(ID,"library",data);return next;
  });
}
export function removeModel(id){
  return write(async()=>{
    const source=myRows(),rest=source.filter(r=>r.id!==id);
    if(rest.length===source.length)return;
    if(rest.length)await game.user.setFlag(ID,"library",rest);else await game.user.unsetFlag(ID,"library");
  });
}
export function updateRule(book,{identifier,type,label,cfg,remove=false,previous}){
  return write(async()=>{
    required(game.user.isGM,"Le regole del mondo sono gestite dal GM.");
    const id=required(ruleKey(type,identifier),"Scegli un tipo e un identificativo valido.");
    const current=rows(game.settings.get(ID,"assignments")?.rows);
    const match=r=>ruleKey(r.type,r.identifier)===id;
    const existing=current.find(match);
    if(existing?.revision!==previous||(!existing&&remove))throw Error("Regola aggiornata altrove. Riaprila per controllare le modifiche.");
    const next=current.filter(r=>!match(r));
    if(!remove){
      const config=checkConfig(cfg,book.lib);
      if(["effect","none"].includes(config.mode))throw Error("Scegli un’animazione di azione per la regola.");
      next.push({type:ident(type),identifier:ident(identifier),label:title(label),cfg:config,revision:random()});
    }
    const value={rows:next};
    await game.settings.set(ID,"assignments",value);
    book.setRules(value);
    return book.rules.get(id);
  });
}
export function previewPath(path,lib,audio=false){
  if(!lib.valid(path,audio))return "";
  if(localFile(path,audio))return path;
  try{
    const options=[Sequencer.Database.getEntry(path,{softFail:true})].flat(Infinity);
    for(const entry of options){
      const paths=(entry?.getAllFiles?.()??[]).flat(Infinity);
      const local=paths.find(f=>localFile(f,audio));
      if(local)return local;
    }
  }catch{}
  return "";
}
export function browse(current,audio,choose){
  required(canBrowse(),"Non hai il permesso di sfogliare i file.");
  const picker=new CONFIG.ux.FilePicker({
    type:audio?"audio":"imagevideo",current:localFile(current,audio)||"worlds/"+game.world.id,
    callback:path=>{
      if(!localFile(path,audio))return choose("","Seleziona un file locale compatibile nella cartella del mondo o in assets.");
      choose(path);
    }
  });
  return picker.render({force:true});
}
function verifyMedia(file,audio){
  return new Promise((ok,bad)=>{
    const el=document.createElement(audio?"audio":"video"),url=URL.createObjectURL(file);
    const done=success=>{
      clearTimeout(timer);el.onerror=el.onloadeddata=null;el.removeAttribute("src");el.load();URL.revokeObjectURL(url);
      if(success)ok();else bad(Error("File non riproducibile. Controlla il formato e il codec."));
    };
    const timer=setTimeout(()=>done(false),12000);
    el.preload="auto";el.muted=true;
    el.onerror=()=>done(false);
    el.onloadeddata=()=>done(audio||!!el.videoWidth);
    el.src=url;
  });
}
let prepared;
async function ensureFolder(){
  const target=folder();
  if(prepared===target)return target;
  const picker=CONFIG.ux.FilePicker,parent="worlds/"+game.world.id;
  const exists=async()=>!!(await picker.browse("data",parent))?.dirs?.some(d=>d.replace(/^\/|\/$/g,"")===target);
  if(!canBrowse()||!await exists()){
    try{await picker.createDirectory("data",target)}
    catch(e){if(canBrowse()&&!await exists())throw e}
  }
  prepared=target;return target;
}
export async function uploadMedia(file,audio=false){
  required(canUpload(),"Il tuo account non può caricare file in Foundry.");
  const ext=file?.name?.split(".").pop()?.toLowerCase();
  required(file?.size&&(audio?["mp3","ogg","wav","webm","m4a","flac"]:["webm"]).includes(ext),
    audio?"Scegli un file audio compatibile.":"Scegli un video WebM.");
  await verifyMedia(file,audio);
  const target=await ensureFolder();
  const stem=file.name.slice(0,-ext.length-1).normalize("NFKD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[^a-zA-Z0-9_-]+/g,"-").slice(0,65).replace(/^-+|-+$/g,"")||"animazione";
  const name=stem+"-"+random()+"."+ext;
  const input=new File([file],name,{type:file.type});
  const result=await CONFIG.ux.FilePicker.upload("data",target,input,{},{notify:false});
  if(!result?.path)prepared=undefined;
  return required(localFile(result?.path,audio),"Caricamento non riuscito. Controlla i permessi o il limite del server.");
}
