import {ID,clamp} from "./catalog.mjs";
import {anchorMode,placement} from "./alignment.mjs";
const tokenOf=t=>t?.object??t;
const center=t=>tokenOf(t)?.center??t;
export const usable=t=>{
  const token=tokenOf(t);
  return !!token && !token.destroyed && token.document?.parent===canvas.scene &&
    (game.user.isGM || token.isVisible!==false && !token.document.hidden);
};
export function areaPoint(template,targets,source){
  const first=targets[0]??source;
  const shape=template?.shapes?.[0], place=template?.object;
  const at=shape??template, point=at?.center??at;
  const pixels=canvas.grid?.size||100, unit=canvas.scene?.grid?.distance||5;
  const angle=clamp(at?.direction??at?.rotation,-360,360,0);
  const x=Number.isFinite(point?.x)?point.x:place?.center?.x??center(first)?.x;
  const y=Number.isFinite(point?.y)?point.y:place?.center?.y??center(first)?.y;
  const type=at?.t??at?.type;
  const length=clamp(at?.distance/unit,.25,100,3);
  const rad=angle*Math.PI/180;
  if(["cone","ray","line"].includes(type)){
    const breadth=type==="cone"?length*2*Math.tan(clamp(at.angle,1,160,53.13)*Math.PI/360):at.width/unit;
    return {x:x+Math.cos(rad)*length*pixels/2,y:y+Math.sin(rad)*length*pixels/2,
      diameter:length,height:clamp(breadth,.25,100,1),angle};
  }
  if(type==="rect"){
    const side=clamp((at.flags?.dnd5e?.dimensions?.size??at.width)/unit,.25,100,length/Math.SQRT2);
    return {x:x+Math.sign(Math.cos(rad))*side*pixels/2,y:y+Math.sign(Math.sin(rad))*side*pixels/2,diameter:side,angle:0};
  }
  if(type==="rectangle"&&shape){
    return {x:x+shape.width/2,y:y+shape.height/2,diameter:clamp(shape.width/pixels,.25,100,3),height:clamp(shape.height/pixels,.25,100,3),angle};
  }
  const width=shape?.radius?shape.radius*2:template?.distance?template.distance*2*pixels/unit:
    shape?.width??place?.bounds?.width??first?.w*3;
  return {x,y,diameter:clamp(width/pixels,.25,100,3),angle};
}
// Sequencer reads the dimensions and position from the same cached location.
// Keep the impact point (including elevation), but use the attacker's footprint.
function impactLocation(at,source){
  const pos=center(at),grid=canvas.grid?.size;
  const width=source.w??source.document?.width*grid;
  const height=source.h??source.document?.height*grid;
  if(![pos?.x,pos?.y,width,height].every(Number.isFinite)||width<=0||height<=0)return null;
  return {x:pos.x,y:pos.y,width,height,elevation:at.document?.elevation??at.elevation??0};
}
function dimensions(token,grid){
  return {width:token?.w||token?.document?.width*grid||grid,height:token?.h||token?.document?.height*grid||grid};
}
function onScreen(point){
  if(!point||!canvas.stage?.worldTransform)return true;
  const p=canvas.stage.worldTransform.apply(point),box=canvas.app?.renderer?.screen;
  return !box||p.x>=-180&&p.y>=-180&&p.x<=box.width+180&&p.y<=box.height+180;
}
export function player(settings, counters) {
  const running=new Map(), warmed=new Set(), active=new Set();
  const live=new Set();
  function tracked(name,started){
    if(!name?.startsWith?.("khzAnim-"+game.user.id+"-"))return;
    if(started){active.add(name);live.add(name)}
    else{live.delete(name);active.delete(name)}
  }
  let next=0,scene=canvas.scene?.id;
  const fail=e=>{counters.errors++;if(counters.errors<=4)console.warn("Khuzoe Animations",e)};
  const id=()=>"khzAnim-"+game.user.id+"-"+(++next);
  const run=(sequence,name)=>{
    active.add(name);
    counters.started++;
    try{Promise.resolve(sequence.play({local:true})).catch(fail).finally(()=>{if(!live.has(name))active.delete(name)})}
    catch(error){active.delete(name);fail(error)}
  };
  function warm(file){
    if(!file?.startsWith("jb2a.")||warmed.has(file)||warmed.size>=12||!Sequencer.Preloader?.preload)return;
    warmed.add(file);
    const task=()=>{if(scene===canvas.scene?.id&&warmed.has(file)){
      try{Promise.resolve(Sequencer.Preloader.preload([file],false)).catch(()=>warmed.delete(file))}
      catch{warmed.delete(file)}
    }};
    if(globalThis.requestIdleCallback)requestIdleCallback(task,{timeout:1400});else setTimeout(task,125);
  }
  function stop(name){
    if(!name)return;
    active.delete(name);live.delete(name);
    try{void Promise.resolve(Sequencer.EffectManager.endEffects({name},false)).catch(fail)}catch(e){fail(e)}
  }
  function release(key){
    const old=running.get(key);
    if(!old)return;
    running.delete(key);stop(old.name);
  }
  function draw(cfg,{source,targets=[],misses=new Set(),area,preview=false,binding}){
    const pref=settings(),quality=preview?"full":pref.quality;
    if(!canvas.ready||!cfg||cfg.mode==="none"||quality==="off"||!usable(source))return;
    if(scene!==canvas.scene.id){scene=canvas.scene.id;warmed.clear()}
    let played=0, heard=0;
    const lite=quality==="lite";
    const cap=preview?8:lite?Math.min(pref.limit,6):pref.limit;
    let aim;
    function one(file,at,{to,delay=0,miss=false,diameter,height,angle,persist=false,part="file"}={}){
      const look=cfg.phases?.[part]??cfg;
      const slot=cfg.phases?({start:1,file:2,impact:4})[part]:1;
      if(cfg.phases)delay=look.delay;
      if(!file||!at)return;
      if(!preview&&!persist&&pref.cull&&!onScreen(center(at))&&(!to||!onScreen(center(to)))){counters.skipped++;return}
      if((preview?played:active.size)>=cap&&!persist){counters.skipped++;return}
      let pose=null;
      if(look.anchors&&!persist){
        const kind=anchorMode(cfg.mode,part,!!cfg.impact);
        const grid=canvas.grid?.size||100;
        const dest=to??(kind==="start"?aim??source:at);
        const ref=part==="impact"&&look.scaleFrom==="source"?source:at;
        const box=diameter&&ref!==source?{width:diameter*grid,height:(height||diameter)*grid,area:true}:dimensions(ref,grid);
        const missBox=miss&&to?dimensions(to,grid):null;
        pose=placement(look.anchors,kind,center(source),center(dest),look.scale,box,
          missBox?Math.hypot(missBox.width,missBox.height)/2+grid*.1:0);
      }
      const name=id(),seq=new Sequence({moduleName:ID,softFail:true});
      const fx=seq.effect().file(pose&&look.anchors.clip||file).name(name).opacity(look.opacity);
      if(delay>0)fx.delay(delay);
      // The beam clip has a long empty lead-in before launch.
      if(to&&file==="jb2a.fireball.beam.orange")fx.startTime(1660);
      if(to&&file==="jb2a.guiding_bolt.01.blueyellow")fx.startTime(2220);
      if(look.color)fx.tint(look.color);
      if(persist){
        fx.attachTo(at,{bindVisibility:true,bindAlpha:true}).scaleToObject(look.scale).fadeIn(180).fadeOut(170);
        if(!preview)fx.persist().temporary();
        else fx.duration(2800);
      }else if(pose){
        // stretchTo replaces user-specified anchors with the template's start point.
        fx.atLocation(at,{cacheLocation:true}).spriteAnchor(pose.pivot).size(pose.size).spriteRotation(pose.angle);
      }else{
        const footprint=part==="impact"&&look.scaleFrom==="source"&&impactLocation(at,source);
        fx.atLocation(footprint||at,{cacheLocation:true});
        if(to){fx.stretchTo(to,{cacheLocation:true});if(look.scale!==1)fx.scale({x:1,y:look.scale});if(miss)fx.missed(true)}
        else if(footprint){fx.scaleToObject(look.scale);if(angle)fx.rotate(angle)}
        else if(diameter){fx.size(height?{width:diameter*look.scale,height:height*look.scale}:diameter*look.scale,{gridUnits:true});if(angle)fx.rotate(angle)}
        else if(at?.document)fx.scaleToObject(look.scale);
        else fx.scale(look.scale);
      }
      if(!(heard&slot)&&pref.sound&&pref.volume>0&&look.volume>0&&!binding&&!persist){
        const level=look.volume*pref.volume;
        // Opt in on one video per phase. Other targets keep Sequencer's silent default.
        if(look.webmAudio)fx.volume(level);
        if(look.sound&&(!look.webmAudio||look.sound.replace(/^\//,"")!==file.replace(/^\//,""))){
          seq.sound().file(look.sound).volume(level).delay(delay);
        }
        if(look.webmAudio||look.sound)heard|=slot;
      }
      if(binding&&persist&&!preview)running.set(binding,{name,source:source.id});
      run(seq,name);played++;
    }
    const d=preview?0:cfg.delay;
    if(cfg.mode==="effect"){
      if(binding&&running.has(binding))return;
      if(binding&&running.size>=cap){counters.skipped++;return}
      one(cfg.file||cfg.impact,source,{persist:true,delay:d});
      return played;
    }
    const list=targets.filter(usable).filter(t=>!cfg.hitsOnly||!misses.has(t.id));
    if(cfg.hitsOnly&&targets.length&&!list.length)return;
    const areaDest=cfg.mode==="area"?area??areaPoint(null,list,source):null;
    aim=areaDest??(cfg.mode==="travel"?area:null)??list[0];
    if(cfg.start&&(!lite||(!cfg.file&&!cfg.impact)))one(cfg.start,source,{part:"start",delay:d});
    if(cfg.mode==="area"){
      const p=areaDest;
      if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
      const dest={x:p.x,y:p.y};
      if(cfg.file&&cfg.impact&&!lite)one(cfg.file,source,{to:dest,delay:d});
      one(cfg.impact||cfg.file,dest,{part:cfg.impact?"impact":"file",diameter:cfg.diameter||p.diameter,height:p.height?(cfg.diameter||p.diameter)*p.height/p.diameter:undefined,angle:p.angle,delay:d+(cfg.impact&&cfg.file&&!lite?cfg.timing:0)});
    }else if(cfg.mode==="source"){
      one(cfg.file||cfg.impact,source,{part:cfg.file?"file":"impact",delay:d});if(cfg.file&&!lite)one(cfg.impact,source,{part:"impact",delay:d+cfg.timing});
    }else if(cfg.mode==="travel"){
      one(cfg.file,source,{delay:d});
      const dest=area?{x:area.x,y:area.y}:list[0];
      if(dest)one(cfg.impact||(!cfg.phases&&cfg.file),dest,{part:cfg.impact?"impact":"file",delay:d+cfg.timing});
    }else{
      const moving=cfg.mode==="melee"||cfg.mode==="range";
      if(preview&&moving&&!list.length){
        const p={x:source.center.x+2.5*canvas.grid.size,y:source.center.y};
        one(cfg.file,source,{to:p});one(cfg.impact,p,{part:'impact',delay:cfg.timing});
      }
      for(const token of list.length?list:!moving&&!targets.length?[source]:[]){
        const miss=misses.has(token.id);
        const travel=moving&&token.id!==source.id;
        one(cfg.file,travel?source:token,{to:travel?token:null,delay:d,miss});
        if(!miss&&(!lite||!cfg.file))one(cfg.impact,token,{part:'impact',delay:d+cfg.timing});
      }
    }
    return played;
  }
  function reconcile(token,desired){
    for(const [key,entry]of running)if(entry.source===token.id&&!desired.has(key))release(key);
  }
  function reset(){
    for(const key of running.keys())release(key);
    for(const n of active)stop(n);
    live.clear();warmed.clear();scene=null;
  }
  return {tracked,draw,release,reconcile,reset,warm,has:key=>running.has(key),stats:()=>({running:running.size,active:active.size,warmed:warmed.size})};
}
