import {anchorMode,validAnchors} from "./alignment.mjs";

const clamp=n=>Math.min(1,Math.max(0,n));
const format=x=>x.toFixed(1).replace(".",",");
const labels={a:"Attaccante",b:"Bersaglio"};

export function anchorEditor({root,panel,note,mode,active,parts,change}){
  const q=s=>root.querySelector(s),screen=q(".kza-viewport"),button=q(".kza-anchors");
  const seek=q(".kza-seek"),body=q(".kza-body"),time=q(".kza-controls span");
  const tools=Array.from(root.querySelectorAll(".kza-axis-tools,.kza-axis-help,.kza-axis-reset,.kza-axis-cancel,.kza-axis-apply"));
  const apply=q(".kza-axis-apply"),play=q(".kza-play"),readout=q(".kza-angle");
  const selectButtons=[...root.querySelectorAll("[data-select-pin]")];
  const overlay=document.createElement("div");
  overlay.className="kza-pins";
  overlay.innerHTML=`<div class="kza-vector"></div>
    <button type="button" class="kza-pin" data-pin="a" aria-label="Ancora A, attaccante">A</button>
    <button type="button" class="kza-pin" data-pin="b" aria-label="Ancora B, bersaglio">B</button>`;
  const line=overlay.firstElementChild,pins=[...overlay.querySelectorAll("button")];
  let draft,media,observer,selected,drag,scroll,playing,caption;
  function select(id){
    selected=id;
    for(const b of selectButtons)b.setAttribute("aria-pressed",String(b.dataset.selectPin===id));
    for(const b of pins)b.setAttribute("aria-pressed",String(b.dataset.pin===id));
  }
  function draw(){
    const {a,b,aspect}=draft;
    for(const el of pins){
      const p=draft[el.dataset.pin];
      el.style.left=p.x*100+"%";el.style.top=p.y*100+"%";
      el.title=labels[el.dataset.pin]+" · "+format(p.x*100)+"% / "+format(p.y*100)+"%";
    }
    const dx=b.x-a.x,dy=(b.y-a.y)/aspect,angle=Math.atan2(dy,dx);
    line.style.left=a.x*100+"%";line.style.top=a.y*100+"%";
    line.style.width=Math.hypot(dx,dy)*100+"%";line.style.transform="rotate("+angle+"rad)";
    const ok=validAnchors(draft);
    readout.textContent=ok?"A → B  ·  "+format(angle*180/Math.PI)+"°":"Distanzia i due punti";
    readout.classList.toggle("kza-invalid",!ok);apply.disabled=play.disabled=!ok;
  }
  function place(){
    if(!draft)return;
    const rect=media.getBoundingClientRect(),outer=screen.getBoundingClientRect();
    const w=Math.min(rect.width,rect.height*draft.aspect),h=w/draft.aspect;
    Object.assign(overlay.style,{width:w+"px",height:h+"px",
      left:(rect.left-outer.left+(rect.width-w)/2)+"px",top:(rect.top-outer.top+(rect.height-h)/2)+"px"});
  }
  function set(x,y){
    draft[selected]={x:clamp(x),y:clamp(y)};draw();
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id)return;
    const {left,top,width,height}=drag.rect;
    set((e.clientX-left+drag.dx)/width,(e.clientY-top+drag.dy)/height);
  }
  overlay.onpointerdown=e=>{
    if(!draft||drag||e.button!==0)return;
    const pin=e.target.closest("[data-pin]");
    const rect=overlay.getBoundingClientRect();
    if(!(rect.width&&rect.height))return;
    if(pin)select(pin.dataset.pin);
    const p=draft[selected];
    drag={rect,id:e.pointerId,marked:!!pin,dx:pin?rect.left+p.x*rect.width-e.clientX:0,dy:pin?rect.top+p.y*rect.height-e.clientY:0};
    e.preventDefault();e.stopPropagation();
    overlay.setPointerCapture(e.pointerId);
    pins.find(b=>b.dataset.pin===selected).focus({preventScroll:true});
    move(e);
  };
  overlay.onpointermove=move;
  overlay.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    move(e);
    if(!drag.marked&&selected==="a")select("b");
    drag=null;
  };
  overlay.onlostpointercapture=overlay.onpointercancel=()=>{drag=null};
  for(const b of selectButtons)b.onclick=()=>select(b.dataset.selectPin);
  for(const b of pins){
    b.onfocus=()=>select(b.dataset.pin);
    b.onclick=()=>select(b.dataset.pin);
  }
  const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  function keys(e){
    if(!draft)return;
    if(e.key==="Escape"){
      e.preventDefault();e.stopPropagation();close();return;
    }
    if(!Object.hasOwn(arrows,e.key)||e.target===seek||e.altKey||e.ctrlKey||e.metaKey)return;
    e.preventDefault();e.stopPropagation();
    const [dx,dy]=arrows[e.key],p=draft[selected],step=e.shiftKey?10:1;
    set(p.x+dx*step/(media.videoWidth||media.naturalWidth),p.y+dy*step/(media.videoHeight||media.naturalHeight));
  }
  function clock(){
    if(!draft||!media.play)return;
    const end=Number.isFinite(media.duration)?media.duration:media.seekable.length?media.seekable.end(media.seekable.length-1):0;
    seek.hidden=!(end>0);
    if(end>0)seek.value=String(media.currentTime/end);
    time.textContent=format(media.currentTime)+" s"+(end>0?" / "+format(end)+" s":"");
  }
  seek.oninput=()=>{
    if(!draft||!media.play)return;
    const end=Number.isFinite(media.duration)?media.duration:media.seekable.length?media.seekable.end(media.seekable.length-1):0;
    if(end>0){media.pause();media.currentTime=+seek.value*Math.max(0,end-.001)}
  };
  const events=["timeupdate","durationchange","seeked"];
  function open(){
    if(draft)return;
    media=screen.querySelector("video,img");
    const width=media?.videoWidth||media?.naturalWidth,height=media?.videoHeight||media?.naturalHeight;
    if(!width||!height)return note("Attendi il caricamento dell’anteprima.");
    const current=parts()[active()],kind=anchorMode(mode(),active(),!!parts().impact.file);
    if(!kind)return;
    panel.stop();note("");scroll=body.scrollTop;caption=time.textContent;
    playing=media.play&&!media.paused;
    media.pause?.();
    const initial=current.anchors??{a:{x:.12,y:.5},b:{x:.88,y:.5}};
    draft={a:{...initial.a},b:{...initial.b},aspect:width/height,
      clip:current.file.startsWith("jb2a.")?media.dataset.clip:""};
    q(".kza-axis-description").textContent={
      span:"A parte dal centro dell’attaccante. B arriva sul bersaglio. Lunghezza e rotazione seguono la distanza e la direzione del colpo.",
      start:"A resta sull’attaccante. La direzione da A a B punta verso il primo bersaglio.",
      end:"B resta sul bersaglio. Posiziona A dal lato da cui arriva il colpo. La dimensione scelta rimane invariata."
    }[kind];
    root.classList.add("kza-aligning");for(const el of tools)el.hidden=false;
    screen.append(overlay);select("a");draw();place();
    observer=new ResizeObserver(place);observer.observe(media);
    root.addEventListener("keydown",keys,true);
    for(const ev of events)media.addEventListener(ev,clock);
    body.scrollTop=0;clock();selectButtons[0].focus({preventScroll:true});
  }
  function close(dispose=false){
    if(!draft)return;
    draft=null;drag=null;observer.disconnect();overlay.remove();
    root.removeEventListener("keydown",keys,true);
    for(const ev of events)media.removeEventListener(ev,clock);
    if(!dispose){
      root.classList.remove("kza-aligning");for(const el of tools)el.hidden=true;
      seek.hidden=true;time.textContent=caption;play.disabled=false;
      body.scrollTop=scroll;button.focus({preventScroll:true});
      if(media.play){
        if(playing)media.play().catch(()=>{});
        else media.pause();
      }
      note("");
    }
    media=null;
  }
  button.onclick=open;
  q(".kza-swap").onclick=()=>{[draft.a,draft.b]=[draft.b,draft.a];draw()};
  q(".kza-axis-cancel").onclick=()=>close();
  q(".kza-axis-reset").onclick=()=>{close();change(null);panel.refresh()};
  apply.onclick=()=>{
    if(!validAnchors(draft))return;
    const result=draft;close();change(result);
  };
  return {
    preview(parts){
      if(!draft)return parts;
      const k=active();return {...parts,[k]:{...parts[k],anchors:draft}};
    },
    dispose(){close(true)}
  };
}
