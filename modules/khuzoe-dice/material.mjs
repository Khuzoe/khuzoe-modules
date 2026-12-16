import {shape,dot} from "./geometry.mjs";
export const themes={
  merlot:{name:"Granato",body:"#942342",ink:"#fff0cf",rim:"#efbc71",material:"marble"},
  jade:{name:"Giada",body:"#127364",ink:"#fff4cc",rim:"#e7c879",material:"marble"},
  midnight:{name:"Firmamento",body:"#463382",ink:"#f4ecff",rim:"#d3b6ff",material:"stars"},
  bone:{name:"Avorio",body:"#eed7af",ink:"#301923",rim:"#9b5b28",material:"stone"},
  forge:{name:"Ossidiana",body:"#333440",ink:"#fff2cd",rim:"#e89f54",material:"metal"},
  ember:{name:"Ambra",body:"#c16a22",ink:"#fffbe2",rim:"#ffdb94",material:"stars"}
};
export const materials={marble:"Marmo",stars:"Stelle",stone:"Pietra",metal:"Metallo",plain:"Resina",image:"Immagine"};
const canv=(w,h=w)=>Object.assign(document.createElement("canvas"),{width:w,height:h});
const cache=new Map(), images=new WeakMap();
export function appearance(input={}){
  const base=themes.merlot, out={};
  for(const key of ["body","ink","rim"])out[key]=/^#[\da-f]{6}$/i.test(input?.[key])?input[key]:base[key];
  out.material=Object.hasOwn(materials,input?.material)?input.material:base.material;
  return out;
}
export function localTexture(value) {
  // FilePicker data paths only. Never fetch a remote resource from a message.
  if(typeof value!=="string"||!value||value.length>512||!value.match(/\.(png|webp|jpe?g|avif)$/i))return "";
  try{
    const path=decodeURIComponent(value);
    if(/[\\?#:\x00-\x1f]/.test(path)||path.startsWith("/")||path.split("/").includes(".."))return "";
    const route=foundry.utils.getRoute(value);
    const url=new URL(route,document.baseURI);
    return url.origin===location.origin ? url.href : "";
  }catch{return ""}
}
export async function loadTexture(path) {
  const url=localTexture(path);
  if(!url)throw Error("Scegli un’immagine PNG, JPG, WebP o AVIF dei file di Foundry.");
  const img=new Image();
  img.decoding="async";img.src=url;
  await img.decode();
  if(!img.naturalWidth || img.naturalWidth*img.naturalHeight>16777216)throw Error("Usa una texture entro 16 megapixel.");
  const tile=canv(256),c=tile.getContext("2d");
  const side=Math.min(img.naturalWidth,img.naturalHeight);
  c.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,256,256);
  return tile;
}
function grain(c,skin,image){
  const {body,material,rim}=skin,n=192;
  c.fillStyle=body;c.fillRect(0,0,n,n);
  let seed=32739;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  if(material==="image" && image){
    c.globalAlpha=.87;c.drawImage(image,0,0,n,n);c.globalAlpha=1;
  } else if(material==="marble"||material==="stone"||material==="stars"){
    const buf=c.getImageData(0,0,n,n),a=buf.data;
    const field=Float32Array.from({length:64*64},()=>rand()-.5);
    function noise(x,y){
      const i=Math.floor(x),j=Math.floor(y);
      let u=x-i,v=y-j;u*=u*(3-2*u);v*=v*(3-2*v);
      const f=(i,j)=>field[(i&63)+64*(j&63)];
      return (1-v)*(f(i,j)*(1-u)+f(i+1,j)*u)+v*(f(i,j+1)*(1-u)+f(i+1,j+1)*u);
    }
    for(let i=0;i<a.length;i+=4){
      const x=(i/4%n)/n,y=Math.floor(i/4/n)/n;
      const cloud=noise(x*4,y*4)+.47*noise(x*10,y*10)+.22*noise(x*21,y*21)+.1*noise(x*56,y*56);
      const vein=Math.abs(Math.sin(x*5+y*7+cloud*5));
      const b=material==="stone"?cloud*46+(rand()-.5)*43:material==="stars"?cloud*47-12:cloud*50+Math.pow(1-vein,9)*67-6;
      for(let j=0;j<3;j++)a[i+j]+=b+(material==="stars"&&j===2?18:0);
    }
    c.putImageData(buf,0,0);
    if(material==="stars")for(let i=0;i<270;i++){
      const x=rand()*n,y=rand()*n,r=rand()**5*1.7+.28;
      c.fillStyle=rand()<.5?rim:"#fff";c.globalAlpha=.2+rand()*.65;
      c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();
      if(r>1.92){c.fillRect(x-5,y-.4,10,.8);c.fillRect(x-.4,y-5,.8,10)}
    }
    c.globalAlpha=1;
  }else if(material==="metal"){
    for(let i=0;i<820;i++){
      c.fillStyle=rand()>.5?"#fff1":"#0002";c.fillRect(rand()*220-44,rand()*n,rand()*82,rand());
    }
  }
  const g=c.createLinearGradient(0,0,n*.64,n);
  g.addColorStop(0,"#ffffff65");g.addColorStop(.24,"#ffffff0d");
  g.addColorStop(.52,"#0000000a");g.addColorStop(1,"#07031188");
  c.fillStyle=g;c.fillRect(0,0,n,n);
}
export function palette(input,image){
  const skin=appearance(input),key=JSON.stringify(skin);
  if(image && images.get(image)?.key===key)return images.get(image).style;
  if(!image && cache.has(key))return cache.get(key);
  const texture=canv(192);
  grain(texture.getContext("2d"),skin,image);
  const style={skin,texture,tiles:new Map()};
  if(image)images.set(image,{key,style});
  else {
    if(cache.size>=6)cache.delete(cache.keys().next().value);
    cache.set(key,style);
  }
  return style;
}
const size=136;
function faceArt(style,sides,f,percent,unit,gold){
  const {skin,tiles,texture}=style;
  const k=sides*100+f.value+(percent?10000:unit?20000:gold?30000:0);
  if(tiles.has(k))return tiles.get(k);
  const art=canv(size),c=art.getContext("2d");
  const r=Math.max(...f.poly.flat().map(Math.abs))*1.07,scale=size/(2*r);
  const border=new Path2D();
  for(const [x,y] of f.poly)border.lineTo(x*scale,y*scale);
  border.closePath();
  c.translate(size/2,size/2);
  c.lineJoin="round";
  c.save();
  c.clip(border);
  c.save();
  c.rotate((f.value%4)*Math.PI/2);
  c.drawImage(texture,-size/2,-size/2,size,size);
  c.restore();
  if(gold){
    // Separate cached face for the landed result. No light on the rolling die.
    const light=c.createLinearGradient(-18,-45,15,37);
    light.addColorStop(0,"#ffb334");light.addColorStop(.4,"#fff9c6");
    light.addColorStop(.69,"#ffd263");light.addColorStop(1,"#e58017");
    c.fillStyle=light;c.fill(border);
  }
  const chrome=c.createLinearGradient(-55,-65,36,65);
  chrome.addColorStop(0,"#ffffff");chrome.addColorStop(.3,skin.rim);chrome.addColorStop(.52,"#7e5744");
  chrome.addColorStop(.72,skin.rim);chrome.addColorStop(1,"#fff8d0");
  c.lineWidth=7;c.strokeStyle="#10071799";c.stroke(border);
  c.lineWidth=gold?6:4.5;c.strokeStyle=gold?"#fffbd7":chrome;c.stroke(border);
  if(sides===6||sides===12){c.save();c.scale(.87,.87);c.strokeStyle=skin.rim+"a0";c.lineWidth=1.3;c.stroke(border);c.restore()}
  const text=percent?String((f.value%10)*10).padStart(2,"0"):String(unit?f.value%10:f.value);
  const ir=f.inradius*scale;
  const font=ir*(text.length===2?1.32:1.55);
  c.font="bold "+font+"px Georgia, 'Times New Roman', serif";
  const m=c.measureText(text);
  c.textAlign="center";c.textBaseline="alphabetic";
  const y=(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)*.5;
  c.lineWidth=3.1;c.strokeStyle=gold?"#fff5b9":"#130c17ad";c.strokeText(text,0,y);
  c.fillStyle=gold?"#411a08":skin.ink;c.fillText(text,0,y);
  if(text==="6"||text==="9")c.fillRect(-font*.16,y+font*.052,font*.32,Math.max(1.7,font*.04));
  c.restore();
  const tile={art,border,scale};
  tiles.set(k,tile);return tile;
}
// Each face is an affine projection of its actual plane in the rotated
// polyhedron. Orthographic projection keeps numbers crisp at the corners.
export function paint(ctx,style,spec,matrix,x,y,radius,natural=false){
  const [rx,ry,rz]=matrix;
  for(const f of shape(spec.sides)){
    const z=dot(rz,f.n);
    if(z<.003)continue;
    const {art,border,scale}=faceArt(style,spec.sides,f,spec.percent,spec.unit,natural&&f.value===20);
    const q=radius/scale;
    const nx=dot(rx,f.n),ny=dot(ry,f.n);
    ctx.setTransform(dot(rx,f.u)*q,dot(ry,f.u)*q,dot(rx,f.v)*q,dot(ry,f.v)*q,
      x+dot(rx,f.center)*radius,y+dot(ry,f.center)*radius);
    ctx.strokeStyle=style.skin.rim;ctx.lineWidth=1.45;ctx.lineJoin="round";ctx.stroke(border);
    ctx.drawImage(art,-size/2,-size/2);
    const light=z*.72-nx*.34-ny*.56;
    const shade=Math.min(.76,Math.max(0,.62-light*.78));
    if(shade>.01){ctx.fillStyle="rgba(6,3,14,"+shade+")";ctx.fill(border)}
    if(light>.78){ctx.fillStyle="rgba(255,244,218,"+(light-.78)*.97+")";ctx.fill(border)}
  }
  ctx.resetTransform();
}
