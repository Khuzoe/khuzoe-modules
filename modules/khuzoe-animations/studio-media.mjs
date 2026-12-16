import {browse,canBrowse,canUpload,uploadMedia,previewPath} from "./studio-data.mjs";
const url=path=>foundry.utils.getRoute?.(path.replace(/^\//,""))??path;

export function mediaPanel({root,lib,field,phase,note,update,busy}){
  const q=s=>root.querySelector(s),screen=q(".kza-viewport"),toggle=q(".kza-toggle"),restart=q(".kza-replay");
  const listen=q(".kza-listen"),anchors=q(".kza-anchors");
  let timer,video,sound,last="",closed=false;
  const icon=(button,name)=>button.querySelector("i").className="fa-solid fa-"+name;
  function release(el){
    if(!el)return;
    el.pause?.();el.removeAttribute("src");el.load?.();
  }
  // Audition the actual clip once, without starting a second video decoder.
  function silence(){
    if(video?.play){video.muted=true;video.loop=true}
    listen.setAttribute("aria-pressed","false");icon(listen,"circle-play");
  }
  function stop(){
    silence();
    const prev=sound;sound=null;release(prev);icon(q(".kza-audition"),"volume-high");
  }
  function clear(){
    clearTimeout(timer);silence();listen.disabled=anchors.disabled=true;
    const prev=video;video=null;release(prev);
    screen.replaceChildren();toggle.disabled=restart.disabled=true;icon(toggle,"play");
  }
  function blank(message){
    clear();
    const wrap=document.createElement("span"),i=document.createElement("i");i.className="fa-solid fa-film";
    wrap.append(i,document.createElement("br"),message);screen.append(wrap);
    q(".kza-controls span").textContent="Anteprima";
  }
  function display(path){
    if(!path)return blank(field("file").value?"Risorsa non disponibile":"Trascina un WebM qui");
    clear();
    const still=/\.(webp|gif|png)$/i.test(path);
    const el=video=document.createElement(still?"img":"video");
    el.dataset.clip=path;
    el.onerror=()=>{if(video===el)blank("Formato o file non disponibile")};
    if(still)el.onload=()=>{if(video===el)anchors.disabled=false};
    const msg=q(".kza-controls span");
    msg.textContent=still?"Immagine":"Caricamento…";
    if(!still){
      el.muted=true;el.playsInline=true;el.preload="auto";el.loop=true;
      el.onloadeddata=()=>{
        if(video!==el)return;
        toggle.disabled=restart.disabled=anchors.disabled=false;
        listen.disabled=!/\.webm$/i.test(path);
        msg.textContent=Number.isFinite(el.duration)?el.duration.toFixed(1).replace(".",",")+" s · fase":"Fase";
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches)el.play().catch(()=>{});
      };
      el.onended=()=>{
        if(video!==el||el.muted)return;
        silence();
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches)el.play().catch(()=>{});
      };
      el.onplay=()=>{if(video===el)icon(toggle,"pause")};
      el.onpause=()=>{if(video===el)icon(toggle,"play")};
    }
    screen.append(el);el.src=url(path);style();
  }
  let tintFilter,tintMatrix,lastTint;
  function tint(){
    const color=field("tint").checked?field("color").value:"";
    if(!color){video.style.filter="";return}
    if(!tintFilter){
      const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
      svg.setAttribute("width","0");svg.setAttribute("height","0");svg.style.position="absolute";
      tintFilter=document.createElementNS(ns,"filter");tintFilter.id="kza-"+foundry.utils.randomID();
      tintFilter.setAttribute("color-interpolation-filters","sRGB");
      tintMatrix=document.createElementNS(ns,"feColorMatrix");tintMatrix.setAttribute("type","matrix");
      tintFilter.append(tintMatrix);svg.append(tintFilter);root.append(svg);
    }
    if(lastTint!==color){
      const [r,g,b]=color.slice(1).match(/../g).map(c=>parseInt(c,16)/255);
      tintMatrix.setAttribute("values",[r,0,0,0,0,0,g,0,0,0,0,0,b,0,0,0,0,0,1,0].join(" "));
      lastTint=color;
    }
    video.style.filter="url(#"+tintFilter.id+")";
  }
  function style(){
    if(sound)sound.volume=volume();
    if(!video)return;
    if(!video.muted&&video.play)video.volume=volume();
    video.style.opacity=String(Math.min(1,Math.max(.05,+field("opacity").value/100)));
    video.style.transform="scale("+Math.min(8,Math.max(.1,+field("scale").value||1))+")";
    tint();
  }
  function refresh(delayed=false){
    stop();
    const v=phase().anchors?.clip||field("file").value.trim();
    if(v===last&&video){style();return}
    last=v;clear();
    const render=()=>{if(!closed)display(previewPath(v,lib))};
    if(delayed)timer=setTimeout(render,300);else render();
  }
  toggle.onclick=()=>{if(video?.paused)video.play().catch(()=>note("Anteprima non disponibile."));else video?.pause?.()};
  restart.onclick=()=>{if(video?.play){video.currentTime=0;video.play().catch(()=>{})}};
  const volume=()=>Math.min(1,Math.max(0,+field("volume").value/100))*(game.settings.get("khuzoe-animations","volume")??.6);
  listen.onclick=async()=>{
    const el=video;
    if(!el?.play||listen.disabled)return;
    if(!el.muted)return silence();
    stop();
    el.volume=volume();el.loop=false;el.muted=false;el.currentTime=0;
    listen.setAttribute("aria-pressed","true");icon(listen,"circle-stop");
    try{await el.play()}
    catch{if(el===video&&!el.muted){silence();note("Audio del video non disponibile.")}}
  };
  q(".kza-audition").onclick=async()=>{
    silence();
    if(sound)return stop();
    const file=previewPath(field("sound").value.trim(),lib,true);
    if(!file)return note("Scegli un suono della libreria o un file audio.");
    const el=sound=new Audio(url(file));el.volume=volume();el.onended=()=>{if(sound===el)stop()};
    try{await el.play();if(sound===el)icon(q(".kza-audition"),"stop")}
    catch{if(sound===el){stop();note("Suono non riproducibile.")}}
  };
  const problem=e=>note(e?.message||"File non disponibile.");
  for(const key of ["file","sound"]){
    const audio=key==="sound",input=field(key),pick=q('[data-pick="'+key+'"]'),upload=q('[data-upload="'+key+'"]');
    const set=value=>{input.value=value;input.dispatchEvent(new Event("input",{bubbles:true}));update()};
    q('[data-clear="'+key+'"]').onclick=()=>set("");
    if(!canBrowse()){pick.disabled=true;pick.title="Manca il permesso di sfogliare i file"}
    if(!canUpload()){upload.disabled=true;upload.title="Manca il permesso di caricare file"}
    pick.onclick=async()=>{
      const snapshot=phase();
      try{await browse(input.value.trim(),audio,(path,msg)=>{
        if(closed||busy()||root.classList.contains("kza-aligning"))return;
        if(!path)return note(msg);
        if(phase()!==snapshot)return note("La fase è cambiata. Seleziona di nuovo il file.");
        set(path);
      })}catch(e){problem(e)}
    };
    const chooser=document.createElement("input");chooser.type="file";chooser.hidden=true;
    chooser.accept=audio?".ogg,.mp3,.wav,.webm,.flac,.m4a":".webm";chooser.dataset.chooser=key;
    root.append(chooser);
    upload.onclick=()=>chooser.click();
    async function send(file){
      if(!file||closed||busy()||root.classList.contains("kza-aligning"))return;
      busy(true);note("Verifica del file e caricamento…");
      try{
        const path=await uploadMedia(file,audio);
        if(!closed){set(path);note("Caricato · "+path.split("/").pop()+". Salva il modello o la scheda per riutilizzarlo.")}
      }catch(e){problem(e)}finally{busy(false)}
    }
    chooser.onchange=()=>{const file=chooser.files[0];chooser.value="";void send(file)};
    const drop=audio?q(".kza-audio"):q(".kza-settings");
    for(const ev of ["dragover","dragleave","drop"])drop.addEventListener(ev,e=>{
      if(!e.dataTransfer?.types.includes("Files"))return;
      e.stopPropagation();e.preventDefault();
      drop.classList.toggle("kza-over",ev==="dragover");
      if(ev==="drop")void send(e.dataTransfer.files[0]);
    });
  }
  return {style,refresh,stop,disposePreview(){stop();clear()},dispose(){closed=true;stop();clear()}};
}
