import {parseArt} from "./tint.js";
import {previewArt} from "./custom-art.js";

// Only small, transient CSS masks are cached. Never write image data to an Item.
const cache=new Map();
const FALLBACK="icons/svg/item-bag.svg";

export function classify(pixels,w,h) {
  let total=0,white=0,transparent=0;
  const edge=Math.max(1,Math.floor(Math.min(w,h)*.045));
  for (let y=0;y<h;y++) for (let x=0;x<w;x++){
    if(Math.min(x,y,w-x-1,h-y-1)>=edge)continue;
    const j=4*(y*w+x),r=pixels[j],g=pixels[j+1],b=pixels[j+2],a=pixels[j+3];
    total++;
    if(a<50)transparent++;
    const min=Math.min(r,g,b);
    if(a>220 && min>221 && Math.max(r,g,b)-min<26)white++;
  }
  if(white>total*.84)return "paper";
  if(transparent<=total*.55)return "solid";
  let ink=0,bw=0;
  for(let i=0;i<pixels.length;i+=4) if(pixels[i+3]>192){
    ink++;
    if(Math.min(pixels[i],pixels[i+1],pixels[i+2])>230)bw++;
  }
  return ink && bw/ink>.84?"symbol":"alpha";
}

export function paperMask(pixels,w,h){
  const size=w*h;
  const mask=new Uint8ClampedArray(size*4),visited=new Uint8Array(size);
  const diffs=new Uint8Array(size);
  for(let i=0;i<size;i++){
    const j=i*4,min=Math.min(pixels[j],pixels[j+1],pixels[j+2]),max=Math.max(pixels[j],pixels[j+1],pixels[j+2]);
    diffs[i]=Math.min(255,255-min+0.15*(max-min));mask[j+3]=255;
  }
  const q=new Uint32Array(size);
  for(let start=0;start<size;start++){
    if(visited[start]||diffs[start]>137)continue;
    let n=1,border=false,white=0;
    q[0]=start;visited[start]=1;
    const add=j=>{if(!visited[j]&&diffs[j]<=137){q[n++]=j;visited[j]=1}};
    for(let pos=0;pos<n;pos++){
      const i=q[pos],x=i%w;
      if(x===0||x===w-1||i<w||i>=size-w)border=true;
      if(diffs[i]<37)white++;
      if(x>0)add(i-1);if(x<w-1)add(i+1);if(i>=w)add(i-w);if(i<size-w)add(i+w);
    }
    if(!border&&!(n>size*.035&&white>n*.62))continue;
    for(let pos=0;pos<n;pos++){
      const i=q[pos],v=Math.min(1,Math.max(0,(diffs[i]-15)/122));
      mask[4*i+3]=255*v*v*(3-2*v);
    }
  }

  // A pale subject can be indistinguishable from paper. Retain the original in that case.
  let visible=0;
  for(let i=3;i<mask.length;i+=4)if(mask[i]>165)visible++;
  return visible>=size*.035 ? mask : null;
}

function analyse(image){
  const ratio=Math.min(1,208/Math.max(image.naturalWidth,image.naturalHeight));
  const w=Math.max(1,Math.round(image.naturalWidth*ratio));
  const h=Math.max(1,Math.round(image.naturalHeight*ratio));
  const c=document.createElement("canvas");c.width=w;c.height=h;
  const ctx=c.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(image,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const type=classify(pixels,w,h);
  if(type!=="paper")return {type};
  const mask=paperMask(pixels,w,h);
  if(!mask)return {type:"original"};
  ctx.putImageData(new ImageData(mask,w,h),0,0);
  return {type,mask:c.toDataURL()};
}

function mirror(url){
  if(url.origin!=="https://sigillo-api.khuzoe.workers.dev" || !url.pathname.startsWith("/media/campaigns/"))return;
  const path=url.pathname.slice("/media/".length);
  if(/%2e|%2f|%5c/i.test(path))return;
  return foundry.utils.getRoute(`worlds/${game.world.id}/cripta-wiki-sync/${path}`);
}

function safeUrl(source){
  try {
    const path=String(source||"").trim();
    if(!path)return null;
    const url=new URL(/^(?:[a-z]+:|\/)/i.test(path)?path:foundry.utils.getRoute(path),location.href);
    if(["http:","https:","blob:"].includes(url.protocol) || (url.protocol==="data:" && /^data:image\//i.test(path)))return url;
  }catch{}
  return null;
}

async function analyseExternal(url){
  // The Wiki Sync mirror is same-origin and can be sampled even when the CDN disallows canvas.
  const local=mirror(url);
  if(local){
    try {
      const copy=new Image();
      copy.src=local;
      await copy.decode();
      return analyse(copy);
    }catch{ /* The local mirror may not have synchronized yet. */ }
  }
  const image=new Image();
  image.crossOrigin="anonymous";
  image.src=url.href;
  await image.decode();
  return analyse(image);
}

function result(img,url){
  const key=url.href;
  if(cache.has(key))return cache.get(key);
  const task=Promise.resolve().then(()=>url.origin===location.origin || url.protocol==="data:"
    ? analyse(img) : analyseExternal(url)).catch(()=>({type:"original"})).then(value=>{
      if(cache.get(key)===task)cache.set(key,value);
      return value;
    });
  if(cache.size>=192)cache.delete(cache.keys().next().value);
  cache.set(key,task);
  return task;
}

function applyStyle(img,{type,mask}){
  const parent=img.closest(".ki-pic");
  if(parent){
    parent.classList.add("ki-"+(type==="symbol"?"alpha":type));
    if(type==="symbol")parent.classList.add("ki-symbol");
    if(mask)img.style.setProperty("--ki-matte","url("+mask+")");
  }
  img.removeAttribute("data-pending");
}

export function renderImage(img,source,adapted){
  const url=safeUrl(source);
  const fallback=foundry.utils.getRoute(FALLBACK);
  if(!url){img.src=fallback;return;}
  const art=parseArt(source);
  if(art){
    // The catalog already has transparent backgrounds in both viewing modes.
    if(adapted)img.closest(".ki-pic")?.classList.add("ki-artwork");
    img.onerror=()=>{img.onerror=null;img.src=fallback;};
    if(art.custom){
      previewArt(art.id,art.color).then(data=>{img.src=data;}).catch(()=>{img.src=url.href;});
    }else img.src=url.href;
    return;
  }
  let local=mirror(url);
  img.onerror=()=>{
    if(local){img.src=local;local=null;return;}
    img.onerror=null;img.onload=null;
    img.removeAttribute("data-pending");
    img.src=fallback;
  };
  if(adapted){
    // Install a cached mask before the first paint. Keep new artwork behind the
    // neutral slot until its mask or the explicit original fallback is ready.
    const ready=cache.get(url.href);
    if(ready?.type)applyStyle(img,ready);
    else {
      img.setAttribute("data-pending","");
      img.onload=async()=>applyStyle(img,await result(img,url));
    }
  }
  img.src=url.href;
}
