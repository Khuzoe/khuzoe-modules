import {iconPath,parseArt,tint} from "./tint.js";

// Keep exact custom colors in the document image path. Only our packaged files
// can be decoded as sources. The browser never has to sample remote artwork.
const originals=new Map(), rendered=new Map();
function cached(cache,key,max,build){
  if(cache.has(key)){
    const value=cache.get(key);
    cache.delete(key);cache.set(key,value);
    return value;
  }
  const task=build().catch(error=>{
    if(cache.get(key)===task)cache.delete(key);
    throw error;
  });
  if(cache.size>=max)cache.delete(cache.keys().next().value);
  cache.set(key,task);
  return task;
}

function sourcePixels(id){
  return cached(originals,id,12,async()=>{
    const img=new Image();
    img.src=foundry.utils.getRoute(iconPath(id));
    await img.decode();
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.drawImage(img,0,0,256,256);
    return ctx.getImageData(0,0,256,256).data;
  });
}

export function previewArt(id,color){
  const path=iconPath(id,color);
  if(!parseArt(path).custom)return Promise.resolve(foundry.utils.getRoute(path));
  return cached(rendered,path,80,async()=>{
    const pixels=tint(await sourcePixels(id),color,id);
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=256;
    canvas.getContext("2d").putImageData(new ImageData(pixels,256,256),0,0);
    return canvas.toDataURL("image/webp",.93);
  });
}

// Keep src unchanged in sheets and the action bar. Editing, dragging or sharing
// an item must always use the persistable WebP reference, never a data URL.
export function applyColors(root){
  if(!root?.querySelectorAll)return;
  for(const image of root.querySelectorAll('img[src*=".webp?khicolor="],img[data-khi-painted]')){
    const src=image.getAttribute("src"),art=parseArt(src);
    if(image.dataset.khiPainted===src)continue;
    if(image.hasAttribute("data-khi-painted")){
      image.style.removeProperty("content");
      delete image.dataset.khiPainted;
    }
    if(!art?.custom)continue;
    previewArt(art.id,art.color).then(data=>{
      if(image.getAttribute("src")!==src)return;
      image.style.content=`url("${data}")`;
      image.dataset.khiPainted=src;
    }).catch(()=>{}); // The packaged swatch remains usable if canvas is unavailable.
  }
}

export function registerArt(){
  for(const hook of ["renderActorSheetV2","renderItemSheetV2","renderChatMessageHTML"]){
    Hooks.on(hook,(_app,element)=>applyColors(element));
  }
  // The dock is created lazily and replaces its own HTML between tabs.
  let dock,observer;
  const connect=()=>{
    const next=document.getElementById("khuzoe-monster-hud");
    if(next===dock)return;
    observer?.disconnect();
    dock=next;
    if(!dock)return;
    observer=new MutationObserver(()=>applyColors(dock));
    observer.observe(dock,{childList:true});
    applyColors(dock);
  };
  const sync=()=>requestAnimationFrame(connect);
  for(const hook of ["ready","canvasReady","controlToken","renderHotbar","combatTurnChange"])Hooks.on(hook,sync);
}
