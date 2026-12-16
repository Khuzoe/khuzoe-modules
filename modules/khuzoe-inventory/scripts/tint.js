import {byIcon,palette} from "./catalog.js";

export const ICON_ROOT="modules/khuzoe-inventory/assets/icons/";
export const isHex=color=>typeof color==="string"&&/^#[a-f0-9]{6}$/i.test(color);

function rgb(hex){
  return hex.match(/[0-9a-f]{2}/gi).map(x=>parseInt(x,16)/255);
}

function nearest(hex){
  const target=rgb(hex);
  let nearest=null,min=Infinity;
  for(const entry of palette){
    const value=rgb(entry.hex).reduce((sum,c,i)=>sum+(c-target[i])**2,0);
    if(value<min){nearest=entry;min=value;}
  }
  return nearest;
}

// Native icons are valid file paths, even for users without FILES_UPLOAD.
// In a view without this module the nearest standard tint remains visible.
export function iconPath(id,hex=""){
  if(!byIcon.has(id)||hex!==""&&!isHex(hex))throw new Error("Invalid inventory icon");
  hex=hex.toLowerCase();
  if(!hex || (id==="gem"&&hex===palette[0].hex))return ICON_ROOT+id+".webp";
  const variant=nearest(hex);
  const suffix=id==="gem"&&variant.key==="sky"?"":"-"+variant.key;
  return ICON_ROOT+id+suffix+".webp"+(variant.hex===hex?"":"?khicolor="+hex.slice(1));
}

export function parseArt(src){
  if(typeof src!=="string"||!src.includes(ICON_ROOT))return null;
  const path=src.slice(src.lastIndexOf(ICON_ROOT)+ICON_ROOT.length);
  const match=/^([a-z]+)(?:-([a-z]+))?\.webp(?:\?khicolor=([0-9a-f]{6}))?$/.exec(path);
  if(!match||!byIcon.has(match[1]))return null;
  const [,id,key,custom]=match;
  const preset=palette.find(p=>p.key===key);
  if(key&&!preset)return null;
  return {id,color:custom?"#"+custom:(preset?.hex??""),custom:!!custom};
}

function hueTone(u){
  u=(u%1+1)%1;
  return Math.max(0,Math.min(1,Math.abs(6*u-3)-1));
}

// Preserve fittings and secondary materials where an obvious area takes dye.
const accents={
  potion:0,letter:0,scroll:0,amulet:0,mushroom:0,wax:0,wine:0,medkit:0,needle:0,
  ink:265,flower:275,mask:270,berries:275,crystal:275,
  vial:186,bottle:205,book:219,card:218,quill:218,cloth:220,
  ring:145,bedroll:83,salve:78,herb:96
};
function dyeWeight(id,r,g,b,high,low){
  const base=accents[id];
  if(base===undefined)return 1;
  const d=high-low;
  if(!d)return 0;
  const h=(360+60*(high===r?(g-b)/d:high===g?(b-r)/d+2:(r-g)/d+4))%360;
  const distance=Math.min(Math.abs(h-base),360-Math.abs(h-base));
  const width=base===0?38:70;
  return Math.min(1,d/32)*Math.max(0,Math.min(1,(width-distance)/16));
}

// Shared by the packaged WebP variants and the live color picker. Alpha never changes.
export function tint(source,color,id){
  const out=new Uint8ClampedArray(source);
  if(!color || (id==="gem"&&color===palette[0].hex))return out;
  if(!isHex(color)||!byIcon.has(id))throw new Error("Invalid tint");
  const [r,g,b]=rgb(color);
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b),delta=hi-lo,light=(hi+lo)/2;
  const hue=delta===0?0:((hi===r?(g-b)/delta:hi===g?(b-r)/delta+2:(r-g)/delta+4)/6+1)%1;
  const saturation=delta===0?0:delta/(1-Math.abs(2*light-1));
  const brightHue=Math.max(0,Math.sin(2*Math.PI*(hue-.095)));
  const power=id==="gem"?1.6-.42*brightHue*saturation:1.04-.18*brightHue*saturation;
  const mid=.11+.78*light;
  for(let i=0;i<source.length;i+=4){
    if(!source[i+3])continue;
    const R=source[i],G=source[i+1],B=source[i+2];
    const high=Math.max(R,G,B),low=Math.min(R,G,B),chroma=high-low;
    const amount=dyeWeight(id,R,G,B,high,low);
    if(!amount)continue;
    const v=(high+low)/510;
    const offset=id==="gem" && chroma>6?((G-R)/chroma-.60)*Math.min(1,chroma/32):0;
    const h=hue+offset*.138;
    let y=Math.pow(v,power);
    y=y<.5?2*mid*y:mid+(2*y-1)*(1-mid);
    const white=Math.max(0,1-chroma/35)*Math.max(0,(v-.79)/.21);
    const l=y+(1-y)*white*.84;
    const factor=id==="gem"?1.09+.13*(1-v):.94;
    const c=(1-Math.abs(2*l-1))*Math.min(1,saturation*factor);
    const m=l-c*.5;
    out[i]=R*(1-amount)+amount*255*(m+c*hueTone(h));
    out[i+1]=G*(1-amount)+amount*255*(m+c*hueTone(h-1/3));
    out[i+2]=B*(1-amount)+amount*255*(m+c*hueTone(h+1/3));
  }
  return out;
}
