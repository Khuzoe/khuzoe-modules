import {id,settings,defaults} from "./rolls.mjs";
import {themes,materials,appearance,loadTexture} from "./material.mjs";
import {settleTime} from "./geometry.mjs";
import {sample} from "./stage.mjs";

const numberKeys=["scale","speed"];
const options=map=>Object.entries(map).map(([v,t])=>'<option value="'+v+'">'+t+'</option>').join("");
const fields={body:"Dado",rim:"Bordi",ink:"Numeri"};
export function studio(onSave) {
  const box=document.createElement("section");
  box.className="kzd-studio";
  box.innerHTML=`
    <div class="kzd-scene"><canvas width="848" height="288" aria-label="Anteprima dei dadi"></canvas>
      <button type="button" class="kzd-replay" title="Prova il lancio e il 20 naturale, senza messaggi in chat" aria-label="Prova il lancio"><i class="fa-solid fa-rotate-right"></i></button>
    </div>
    <div class="kzd-panel">
      <div class="kzd-sub"><h3>Collezione</h3><span data-theme-name></span></div>
      <div class="kzd-swatches">${Object.entries(themes).map(([k,t])=>'<button type="button" data-theme="'+k+'" title="'+t.name+'" aria-label="'+t.name+'" style="--stone:'+t.body+';--trim:'+t.rim+'"><span></span></button>').join("")}</div>
      <div class="kzd-custom">
      <label>Texture<select name="material">${options(materials)}</select></label>
      ${Object.entries(fields).map(([k,v])=>'<label>'+v+'<input type="color" name="'+k+'"></label>').join("")}
      </div>
      <div class="kzd-path" hidden><label>Immagine nei file di Foundry<input name="path" type="text" placeholder="textures/dado.webp" autocomplete="off"></label>
        <button type="button" data-pick title="Scegli un’immagine" aria-label="Scegli un’immagine"><i class="fa-solid fa-folder-open"></i></button></div>
      <div class="kzd-sub"><h3>Al tavolo</h3></div>
      <div class="kzd-selects">
        <label>Anima<select name="audience">${options({all:"Tutti i tiri visibili",own:"Solo i miei",off:"Nessun tiro"})}</select></label>
        <label>Qualità<select name="quality">${options({auto:"Automatica",low:"Leggera",high:"Alta"})}</select></label>
        <label>Velocità<select name="speed">${options({"0.75":"Lenta","1":"Normale","1.45":"Rapida","2":"Molto rapida"})}</select></label>
        <label>Dimensione<select name="scale">${options({"0.8":"Piccola","1":"Media","1.25":"Grande"})}</select></label>
        <label>Posizione<select name="position">${options({middle:"Centro",upper:"In alto",lower:"In basso"})}</select></label>
        <label class="kzd-flag"><input type="checkbox" name="showTray">Barra in chat</label>
      </div>
      <label class="kzd-flag"><input type="checkbox" name="share">Condividi colori e finitura con il gruppo</label>
      <small>Le immagini personalizzate rimangono locali.</small>
      <div class="kzd-note" data-compat hidden></div>
      <div class="kzd-note" data-error role="status" hidden></div>
      <footer><button type="button" data-reset>Predefiniti</button>
      <button type="button" data-save class="kzd-primary"><i class="fa-solid fa-check"></i> Salva</button></footer>
    </div>`;
  const field=k=>box.querySelector('[name="'+k+'"]');
  const error=box.querySelector("[data-error]"),compat=box.querySelector("[data-compat]");
  const message=v=>{error.hidden=!v;error.textContent=v};
  const canvas=box.querySelector("canvas");
  const parts=[];
  if(game.modules.get("dice-so-nice")?.active)parts.push("Dice So Nice gestisce il 3D");
  if(game.modules.get("dice-calculator")?.active)parts.push("Dice Tray gestisce la barra");
  if(parts.length){compat.hidden=false;compat.textContent=parts.join(". ")+". Disattiva il modulo corrispondente per usare qui la funzione di Khuzoe."}
  function apply(config){
    for(const [k,v] of Object.entries(config)){
      const el=field(k);if(!el)continue;
      if(el.type==="checkbox")el.checked=v;else el.value=v;
    }
  }
  function collect(){
    const out={};
    for(const input of box.querySelectorAll("[name]")){
      const k=input.name;
      out[k]=input.type==="checkbox"?input.checked:numberKeys.includes(k)?Number(input.value):input.value.trim();
    }
    return out;
  }
  let image,loaded,frame=0,request=0;
  function refresh(animate=false){
    cancelAnimationFrame(frame);
    const config=collect(),custom=config.material==="image";
    box.querySelector(".kzd-path").hidden=!custom;
    let label="Personalizzato";
    for(const btn of box.querySelectorAll("[data-theme]")){
      const preset=themes[btn.dataset.theme];
      const selected=["body","rim","ink","material"].every(k=>preset[k]===config[k]);
      btn.setAttribute("aria-pressed",String(selected));
      if(selected)label=preset.name;
    }
    box.querySelector("[data-theme-name]").textContent=label;
    const began=performance.now();
    const move=animate&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
    function draw(now){
      const t=move?settleTime(Math.max(0,(now-began)*config.speed/800)):1;
      sample(canvas,config,custom&&loaded===config.path?image:null,t,animate);
      if(t<1 && box.isConnected)frame=requestAnimationFrame(draw);
    }
    draw(began);
  }
  async function resolve(){
    const path=field("path").value.trim(),seq=++request;
    if(field("material").value!=="image")return true;
    if(!path){message("Scegli una texture dai file di Foundry.");return false}
    if(path===loaded&&image)return true;
    try{
      const data=await loadTexture(path);
      if(seq!==request || field("path").value.trim()!==path)return false;
      image=data;loaded=path;message("");refresh();return true;
    }catch{
      if(seq===request)message("Immagine non disponibile. Usa un file PNG, WebP, JPG o AVIF locale fino a 16 megapixel.");
      return false;
    }
  }
  box.addEventListener("input",e=>{
    message("");
    if(e.target.name!=="path")refresh();
  });
  box.addEventListener("change",e=>{
    if(["path","material"].includes(e.target.name)&&field("path").value)void resolve();
  });
  for(const btn of box.querySelectorAll("[data-theme]"))btn.onclick=()=>{
    apply(appearance(themes[btn.dataset.theme]));message("");refresh();
  };
  box.querySelector("[data-pick]").onclick=()=>{
    const Picker=foundry.applications.apps.FilePicker.implementation;
    new Picker({type:"image",current:field("path").value,callback:path=>{
      field("path").value=path;void resolve();
    }}).render({force:true});
  };
  box.querySelector(".kzd-replay").onclick=()=>refresh(true);
  box.querySelector("[data-reset]").onclick=()=>{request++;apply(defaults);message("");refresh()};
  const save=box.querySelector("[data-save]");
  save.onclick=async()=>{
    save.disabled=true;
    try{if(await resolve())await onSave(collect())}
    catch(e){message(e.message||"Impossibile salvare le preferenze.")}
    finally{save.disabled=false}
  };
  apply(settings());refresh();void resolve();
  return box;
}

export function preferences(){
  return class DiceStudio extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS={
      id:"khuzoe-dice-studio",tag:"div",classes:["kzd-window"],
      position:{width:442,height:"auto"},window:{title:"Khuzoe Dice",icon:"fa-solid fa-dice-d20",resizable:false}
    };
    async _renderHTML(){
      return studio(async cfg=>{
        await game.settings.set(id,"config",cfg);
        const shared=game.user.getFlag(id,"style");
        try{
          if(cfg.share){
            const style=appearance(cfg);
            if(style.material==="image")style.material="plain";
            if(JSON.stringify(style)!==JSON.stringify(shared))await game.user.setFlag(id,"style",style);
          }else if(shared)await game.user.unsetFlag(id,"style");
        }catch{
          throw Error("Preferenze salvate sul dispositivo. Impossibile aggiornare la condivisione del tuo stile.");
        }
        await this.close();
      });
    }
    _replaceHTML(result,content){content.replaceChildren(result)}
  };
}
