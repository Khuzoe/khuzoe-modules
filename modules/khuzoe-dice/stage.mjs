import {resting,product,rotate,planThrow,poseAt,settleTime} from "./geometry.mjs";
import {paint,palette,loadTexture,appearance,themes} from "./material.mjs";
import {landings} from "./landing.mjs";
import {id,settings} from "./rolls.mjs";

const rand=(a,b)=>a+Math.random()*(b-a);
const levels={low:{count:8,ratio:1,fps:30},auto:{count:16,ratio:1.35,fps:60},high:{count:24,ratio:1.8,fps:60}};
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
let local,custom,textureVersion=0,layout,frame=0,last=0,slow=0;
const playing=new Set();
export function configure(config){
  clear();
  local={...config};custom=null;
  const generation=++textureVersion;
  if(config.material==="image"&&config.path){
    loadTexture(config.path).then(image=>{
      if(generation===textureVersion)custom=palette(config,image);
    }).catch(()=>{if(generation===textureVersion)console.warn("Khuzoe Dice | Texture non disponibile, uso il colore di base.")});
  }
}
function styleFor(author){
  if(!author||author.id===game.user.id)return custom??palette(local);
  const preset=author.getFlag?.(id,"style");
  return preset ? palette(appearance(preset)) : palette({...themes.merlot,body:author.color?.toString()??themes.merlot.body});
}
function remove(d){
  clearTimeout(d.timer);
  d.el.remove();
  playing.delete(d);
}
export function clear(){
  cancelAnimationFrame(frame);frame=0;last=0;
  for(const d of playing)remove(d);
  layout?.root.remove();layout=null;
}
function prepare(){
  if(layout)return layout;
  const low=local.quality==="auto"&&((navigator.hardwareConcurrency||6)<=4||slow>=3);
  const level=levels[low?"low":local.quality]??levels.auto;
  const root=document.createElement("div");
  root.className="kzd-stage";root.setAttribute("aria-hidden","true");root.inert=true;
  const side=document.querySelector("#sidebar-content.expanded, #sidebar:not(.collapsed)")?.getBoundingClientRect();
  const width=side&&side.left>innerWidth*.45&&side.left<innerWidth ? side.left:innerWidth;
  const height=innerHeight;
  const unit=Math.round(clamp(Math.min(width,height)*.125,70,108)*clamp(Number(local.scale)||1,.7,1.4));
  const size=Math.min(unit,Math.floor(width*.34),Math.floor(height*.29));
  const midX=width*.5,midY=height*({middle:.51,lower:.69,upper:.33}[local.position]??.51);
  document.body.append(root);
  return layout={root,level,size,midX,midY,width,height};
}
function live(d){
  return !d.doc || (d.doc.visible&&d.doc.isContentVisible&&game.messages.get(d.doc.id)===d.doc);
}
function tick(time){
  frame=0;
  if(document.hidden||!layout)return clear();
  const gap=time-last;
  if(last&&gap<1000/layout.level.fps-1.6){frame=requestAnimationFrame(tick);return}
  last=time;
  const begin=performance.now();
  let animated=false,more=false;
  for(const d of playing){
    if(d.rest)continue;
    if(time<d.start){more=true;continue}
    const t=d.duration ? settleTime((time-d.start)/d.duration) : 1;
    if(!live(d)){remove(d);continue}
    const alpha=d.spec.dropped ? .46 : 1;
    animated=true;
    const pose=poseAt(d.plan,t);
    const {z,matrix:m}=pose;
    const lift=z*d.size;
    const x=d.x+pose.x,y=d.y+pose.y;
    const r=d.canvas.width*.475;
    d.ctx.clearRect(0,0,d.canvas.width,d.canvas.height);
    const natural=t>=1&&d.spec.sides===20&&d.spec.value===20&&!d.spec.dropped;
    paint(d.ctx,d.style,d.spec,m,d.canvas.width/2,d.canvas.height/2,r,natural);
    if(natural)d.el.classList.add("kzd-natural");
    d.el.style.transform="translate3d("+x.toFixed(2)+"px,"+y.toFixed(2)+"px,0)";
    d.canvas.style.transform="translateY("+(-lift).toFixed(2)+"px) scale("+(1+.075*z).toFixed(3)+")";
    d.el.style.opacity=String(alpha);
    d.el.style.setProperty("--shadow",String(.94-.45*z));
    if(t>=1){
      // Hold the final image in the compositor. No JS loop while reading.
      d.rest=true;
      d.el.animate?.([{opacity:alpha},{opacity:0}],{delay:d.hold,duration:160,fill:"forwards"});
      d.timer=setTimeout(()=>{
        remove(d);
        if(!playing.size)clear();
      },d.hold+175);
    }else more=true;
  }
  const spent=performance.now()-begin;
  if(animated && local.quality==="auto")slow=clamp(slow+(spent>9?1:-.12),0,6);
  if(more)frame=requestAnimationFrame(tick);else if(!playing.size)clear();
}
export function show(dice,doc=null){
  if(!local)configure(settings());
  if(!dice?.length || document.hidden || (doc && (!doc.visible||!doc.isContentVisible ||
    local.audience==="off" || (local.audience==="own"&&!doc.isAuthor))))return;
  const {size,root,width,height,level}=prepare();
  const prior=Array.from(playing);
  const {spots,evict}=landings(dice,layout,prior.map(d=>d.spot));
  if(!spots.length){if(!playing.size)clear();return}
  for(let i=0;i<evict;i++)remove(prior[i]);
  const style=styleFor(doc?.author);
  const still=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start=performance.now();
  const side=Math.random()<.5?1:-1;
  const launchY=height*rand(.26,.8);
  // A percentile pair lands and fades together.
  let pairStart,pairDuration;
  for(let i=0;i<spots.length;i++){
    const spec=dice[i],spot=spots[i];
    const el=document.createElement("div"),canvas=document.createElement("canvas");
    el.className="kzd-piece"+(spec.dropped?" kzd-drop":"");
    el.style.width=el.style.height=size+"px";
    el.style.opacity="0";
    canvas.width=canvas.height=Math.round(size*level.ratio);
    el.append(canvas);root.append(el);
    const ctx=canvas.getContext("2d");
    const tip=spec.sides===6 ? .36 : spec.sides===4 ? .12 : .085;
    const end=product(rotate([.64,1,.1],tip),resting(spec.sides,spec.value,rand(-.15,.15)));
    const unit=spot.pair&&spec.unit;
    const began=unit?pairStart:start+(still?0:Math.min(i*34,155));
    const duration=unit?pairDuration:still?0:rand(865,965)/clamp(Number(local.speed)||1,.65,2);
    if(spot.pair&&spec.percent){pairStart=began;pairDuration=duration}
    // Keep a handful together, with slightly different bounce points.
    const dx=(side>0?width+size:-size)-spot.x;
    const dy=(launchY-spot.y)*.65+rand(-.9,.9)*size;
    const plan=still?{end}:planThrow(spec.sides,end,dx,dy,size);
    playing.add({doc,el,canvas,ctx,plan,spot,size,spec,style,start:began,duration,
      x:spot.x-size*.5,y:spot.y-size*.5,
      hold:spec.dropped?720:1550});
  }
  if(!frame)frame=requestAnimationFrame(tick);
}
export function stopFor(doc){
  for(const d of playing)if(d.doc?.id===doc.id)remove(d);
  if(!playing.size)clear();
}
export function stats(){return {active:playing.size,raf:!!frame,quality:layout?.level?.fps??0}}
// The studio uses the same impulses and roll as the table. Paths are
// deterministic and shortened to fit inside the three small preview areas.
let samples;
function previewPlans(){
  return [[12,8,.21,.56,.317,-.42,-1],[6,6,.79,.55,.318,.36,1],[20,20,.50,.49,.468,.02,-.6]]
    .map(([sides,value,cx,cy,r,angle,dir])=>{
      const end=product(rotate([1,.6,.35],sides===20 ? .095:.48),resting(sides,value,angle));
      const plan=planThrow(sides,end,dir*5,1.3,1,()=>sides===20 ? .44:sides===6 ? .75:.24);
      return {spec:{sides,value},cx,cy,r,plan};
    });
}
export function sample(canvas,skin,image,t=1,highlight=false){
  const c=canvas.getContext("2d"),w=canvas.width,h=canvas.height;
  c.clearRect(0,0,w,h);
  const style=palette(skin,image);
  samples??=previewPlans();
  for(const {spec,cx,cy,r,plan} of samples){
    const pose=poseAt(plan,t);
    const x=cx*w+pose.x*r*h*.27,y=cy*h+pose.y*r*h*.38;
    c.save();c.translate(x,y+r*h*.66);c.scale(1,.32);
    const shadow=c.createRadialGradient(0,0,0,0,0,r*h*1.1);shadow.addColorStop(0,"#000d");shadow.addColorStop(1,"#0000");
    c.fillStyle=shadow;c.fillRect(-r*h*1.1,-r*h*1.1,2.2*r*h,2.2*r*h);c.restore();
    paint(c,style,spec,pose.matrix,x,y-pose.z*r*h*.51,r*h,highlight&&t>=1&&spec.sides===20);
  }
}
