import {importedSound,importedVideo} from "./legacy-media.mjs";
import aliases from "./aliases.mjs";
import {validAnchors} from "./alignment.mjs";

export const ID="khuzoe-animations";
// Item configuration belongs to the shared automation recipe.
export const HOST="khuzoe-automations";
export const menus=["melee","range","ontoken","templatefx","preset","aefx","aura"];
export const key=value=>String(value??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
export const clamp=(n,min,max,fallback)=>n==null||n===""||!Number.isFinite(Number(n))?fallback:Math.max(min,Math.min(max,Number(n)));
const videoRE=/\.(webm|mp4|webp|png|gif)$/i, audioRE=/\.(mp3|wav|webm|ogg|m4a|flac)$/i;
export function localFile(path,audio=false){
  if(typeof path!=="string"||path.length>500||!/^\/?(modules|worlds|assets|systems|icons|sounds|media|uploads)\//i.test(path))return "";
  let decoded;
  try{decoded=decodeURIComponent(path)}catch{return ""}
  if(/[\\?#:<>"\x00-\x1f%]/.test(decoded)||decoded.includes("..")||!(audio?audioRE:videoRE).test(decoded))return "";
  return path;
}
export function legacyRows(world) {
  const result=[];
  // World settings remain present even when their original module is disabled.
  for(const entry of world??[]){
    const k=entry.key??entry._source?.key;
    if(!k?.startsWith("autoanimations.aaAutorec-"))continue;
    const menu=k.slice("autoanimations.aaAutorec-".length);
    if(!menus.includes(menu))continue;
    let data=entry._source?.value??entry.value;
    try{for(let i=0;i<2&&typeof data==="string";i++)data=JSON.parse(data)}catch{continue}
    for(const row of Object.values(data??{}))if(row?.label)result.push({...row,menu});
  }
  return result;
}
const parts = new Map(),alternate=new Map();
for(const [id,file] of Object.entries(aliases)){
  const [section,type,anim,variant]=id.split(".");
  for(const p of [[section,type,anim,variant],[section,type,anim],[section,anim]]) {
    const k=p.join(".");
    if(!parts.has(k))parts.set(k,file);
  }
  if(!alternate.has(anim))alternate.set(anim,file);
}
export function library(entries=[],packages=globalThis.game?.modules) {
  const all=new Set();
  for(const id of entries){
    if(typeof id!=="string"||!id.startsWith("jb2a.")&&!id.startsWith("psfx."))continue;
    const fields=id.split(".");
    for(let i=fields.length;i>=2;i--){
      const k=fields.slice(0,i).join(".");
      if(all.has(k))break;
      all.add(k);
    }
  }
  const paths=Array.from(new Set(entries.filter(x=>x.startsWith("jb2a.")).map(x=>x.replace(/\.\d+ft$/i,"").replace(/\.\d$/,"")))).sort();
  const valid=(path,audio=false)=>typeof path==="string"&&((audio?/^psfx\./:/^jb2a\./).test(path)&&all.has(path)||!!localFile(path,audio));
  function resolve(v){
    if(!v||v.enable===false)return {};
    if(v.enableCustom&&valid(v.customPath))return {file:v.customPath};
    const {dbSection:s,menuType:t,animation:a,variant:b,color:c}=v;
    if(!a)return {missing:true};
    const exact=aliases[[s,t,a,b,c].join(".")];
    if(valid(exact))return {file:exact,adapted:!!v.enableCustom};
    const options=[parts.get([s,t,a,b].join(".")),parts.get([s,t,a].join(".")),parts.get(s+"."+a),alternate.get(a)];
    if(a==="towershield")options.push("jb2a.markers.bubble.loop.blue");
    const file=options.find(x=>valid(x));
    return file?{file,adapted:true}:{missing:true};
  }
  return {resolve,valid,paths,dndAnimations:packages?.get("dnd5e-animations")?.version,premium:packages?.has("jb2a_patreon"),sounds:entries.filter(k=>k.startsWith("psfx.")).sort()};
}

export const modes={range:"Proiettile",melee:"Mischia",target:"Sul bersaglio",source:"Su chi agisce",area:"Area",travel:"Partenza e arrivo",effect:"Finché dura l’effetto",none:"Disattivata"};
export const stages=["start","file","impact"];
export const ident=s=>typeof s==="string"?s.trim().toLowerCase():"";
export function ruleKey(type,identifier){
  const k=ident(identifier),t=ident(type);
  return t&&k&&t.length<=60&&k.length<=180&&!/[\x00-\x1f|]/.test(t+k)?t+"|"+k:"";
}
// JB2A identifiers resolve to a concrete clip in Sequencer at play time.
export const webmCapable=file=>typeof file==="string"&&(/\.webm$/i.test(file)||file.startsWith("jb2a."));
export function expand(cfg){
  if(cfg.phases)return structuredClone(cfg.phases);
  const primary=stages.find(k=>cfg[k])??"file";
  const parts={};
  for(const k of stages){
    parts[k]={file:cfg[k]||"",anchors:null,webmAudio:false,sound:k===primary?cfg.sound||"":"",opacity:cfg.opacity??1,scale:cfg.scale??1,
     volume:cfg.volume??.5,color:cfg.color??"",delay:(cfg.delay??0)+(k==="impact"&&cfg.file?(cfg.timing??500):0)};
  }
  parts.impact.scaleFrom="target";
  if(!cfg.impact)parts.impact.delay=(cfg.delay??0)+(cfg.timing??500);
  return parts;
}
function savedAnchors(ref,file){
  if(!file||!validAnchors(ref))return null;
  const {a,b,aspect}=ref;
  // For a ranged JB2A variant lock the exact frame that was calibrated.
  const clip=file.startsWith("jb2a.")?localFile(ref.clip):"";
  return {a:{x:a.x,y:a.y},b:{x:b.x,y:b.y},aspect,clip};
}
function phaseConfig(raw,lib){
  const p={};
  for(const k of stages){
    const src=raw.phases[k]??{};
    const file=lib.valid(src.file)?src.file:"";
    p[k]={file,anchors:raw.mode==="effect"?null:savedAnchors(src.anchors,file),webmAudio:src.webmAudio===true&&webmCapable(file),sound:lib.valid(src.sound,true)?src.sound:"",
      volume:clamp(src.volume,0,1,.5),delay:clamp(src.delay,0,30000,0),scale:clamp(src.scale,.1,8,1),
      opacity:clamp(src.opacity,.05,1,1),color:/^#[0-9a-f]{6}$/i.test(src.color)?src.color:""};
  }
  p.impact.scaleFrom=raw.phases.impact?.scaleFrom==="source"?"source":"target";
  const mode=Object.hasOwn(modes,raw.mode)?raw.mode:"target";
  if(mode==="effect"){
    for(const k of ["start","impact"]){p[k].file="";p[k].sound=""}
    for(const k of stages)p[k].webmAudio=false;
    p.impact.scaleFrom="target";p.file.sound="";p.file.delay=0;
  }
  const {anchors,...main}=p.file;
  return {...main,mode,start:p.start.file,file:p.file.file,impact:p.impact.file,phases:p,
    timing:p.impact.delay-p.file.delay,diameter:clamp(raw.diameter,0,100,0),hitsOnly:raw.hitsOnly===true};
}
export function sanitize(raw,lib){
  if(raw?.phases&&typeof raw.phases==="object")return phaseConfig(raw,lib);
  const valid=p=>lib.valid(p)?p:"";
  return {
    mode:Object.hasOwn(modes,raw?.mode)?raw.mode:"target",
    file:valid(raw?.file),impact:valid(raw?.impact),start:valid(raw?.start),
    sound:lib.valid(raw?.sound,true)?raw.sound:"",
    color:/^#[0-9a-f]{6}$/i.test(raw?.color)?raw.color:"",
    opacity:clamp(raw?.opacity,0.05,1,1),scale:clamp(raw?.scale,.1,8,1),
    volume:clamp(raw?.volume,0,1,.5),delay:clamp(raw?.delay,0,3500,0),
    timing:clamp(raw?.timing,0,4000,500),diameter:clamp(raw?.diameter,0,100,0),
    hitsOnly:raw?.hitsOnly===true
  };
}
// A free JB2A library lacks some variants. Expose substitutes explicitly.
function substitute(row) {
  const name=key(row.label), anim=row.primary?.video?.animation;
  if(row.menu==="melee")return /hp$/.test(anim)?"spear.melee.01.white":/hb$/.test(anim)?"unarmed_strike.physical.01.blue":"melee_generic.slash.01.orange";
  if(row.menu==="range")return /boulder|sling/.test(anim)?"boulder.toss.02.01.stone.brown":"dagger.throw.01.white";
  if(row.menu==="aefx")return "magic_signs.rune.enchantment.loop.pink";
  if(name==="sparethedying")return "healing_generic.03.burst.bluegreen";
  if(name==="freezingburst"||name==="frostbite")return "ice_spikes.radial.burst.white";
  if(name==="tongue")return "melee_generic.slash.01.orange";
  if(name==="bulwarkofforce")return "energy_field.01.blue";
  if(["arcanelock","counterspell","indomitable","magicaltinkering","metamagic","strokeofluck"].includes(name))return "magic_signs.rune.abjuration.complete.blue";
}
export function convert(row,lib,imported=false){
  const p=row.primary??{},d=row.data??{},o=p.options??d.options??{};
  const preset=row.presetType;
  const mode=({proToTemp:"area",thunderwave:"area",teleportation:"travel",dualattach:"range"})[preset]??
    ({melee:"melee",range:"range",templatefx:"area",aura:"effect",aefx:"effect"})[row.menu]??
    (o.playOn==="source"?"source":"target");
  const main=lib.resolve(d.projectile??d.start??p.video??d.video);
  const end=lib.resolve(d.explosion??d.end??(row.target?.enable?row.target.video:row.secondary?.enable?row.secondary.video:null));
  const start=lib.resolve(row.source?.enable?row.source.video:null);
  const sound=[p.sound,d.projectile?.sound,d.explosion?.sound,d.sound].find(x=>x?.enable&&x.file);
  const cfg=sanitize({mode,file:main.file,start:start.file,impact:end.file,sound:sound?.file,volume:sound?.volume,
    delay:o.delay,timing:main.file==="jb2a.fireball.beam.orange"?670:preset==="proToTemp"?1250:500,opacity:o.opacity,scale:o.size??o.scale,
    color:o.tint?o.tintColor:""},lib);
  let substituted=false,changed=false;
  if(imported){
    const name=key(row.label);
    for(const k of ["file","impact","start"]){
      const path=importedVideo(cfg[k],lib);
      if(path!==cfg[k]){substituted=true;cfg[k]=lib.valid(path)?path:""}
    }
    if(cfg.file==="jb2a.fireball.beam.orange"&&cfg.opacity===1)cfg.opacity=.82;
    const audio=importedSound(cfg.sound,name,lib);
    if(audio!==cfg.sound){cfg.sound=audio;changed=true}
    if(row.menu==="ontoken"&&["bless","boomingblade","greenflameblade"].includes(name)){
      cfg.mode="target";changed=true;
      if(name==="bless"&&lib.valid("jb2a.bless.400px.intro.yellow"))cfg.file="jb2a.bless.400px.intro.yellow";
    }
    if(row.menu==="range"&&name==="magicmissile"&&lib.valid("jb2a.magic_missile.purple")){
      cfg.file="jb2a.magic_missile.purple";changed=true;
    }
    // Some old recipes have a transparent placeholder, with the actual
    // animation in the source or impact slot. Keep manual settings intact.
    if(cfg.opacity===.05&&cfg.mode==="target"&&cfg.impact){
      cfg.file=name==="graspingvine"?cfg.file:cfg.impact;
      cfg.start=cfg.start===cfg.file?"":cfg.start;cfg.impact="";cfg.opacity=.95;changed=true;
    }
    if(row.menu==="ontoken"&&name==="spiritualweapon"&&lib.valid("jb2a.spiritual_weapon.mace.spectral.blue")){
      Object.assign(cfg,{file:"jb2a.spiritual_weapon.mace.spectral.blue",start:"",impact:lib.valid("jb2a.impact.001.blue")?"jb2a.impact.001.blue":"",
        timing:620,opacity:1,scale:1.75});changed=true;
    }
    if(row.menu==="range"&&name==="guidingbolt"&&cfg.impact.includes("cure_wounds")){
      // The projectile includes its own impact, synchronized to the distance.
      cfg.impact="";changed=true;
    }
  }
  const missing=!cfg.file&&!cfg.impact;
  const sub = missing && row.label && substitute(row);
  if(sub && lib.valid("jb2a."+sub)){
    cfg.file="jb2a."+sub;
    return {label:row.label,menu:row.menu,cfg,status:"substitute"};
  }
  const adapted=!!(changed||main.adapted||main.missing||start.adapted||start.missing||end.adapted||end.missing||
    row.macro?.enable||sound&&!cfg.sound||preset||o.repeat>1||row.secondary?.enable&&row.target?.enable);
  return {label:row.label,menu:row.menu,cfg,status:missing?"missing":substituted?"substitute":adapted?"adapted":"mapped"};
}
const basic=[
  ["Fire Bolt","range","jb2a.fire_bolt.orange"],["Fireball","area","jb2a.fireball.beam.orange","jb2a.fireball.explosion.orange"],
  ["Bless","effect","jb2a.bless.400px.loop.yellow"],["Shield of Faith","effect","jb2a.markers.bubble.loop.blue"],
  ["Sacred Flame","target","jb2a.sacred_flame.target.yellow"],["Longsword","melee","jb2a.sword.melee.01.white"]
];
const translated={dardodifuoco:"firebolt",palladifuoco:"fireball",benedizione:"bless",scudodellafede:"shieldoffaith",fiammasacra:"sacredflame",spadalunga:"longsword",dardoincantato:"magicmissile",passovelato:"mistystep",curaferite:"curewounds",manomagica:"magehand",armaspirituale:"spiritualweapon"};
export function catalog(rows,lib){
  const index=new Map(),list=[],counts={mapped:0,adapted:0,substitute:0,missing:0};
  const add=entry=>{
    const k=key(entry.label);if(!k||entry.status==="missing")return;
    if(!index.has(k))index.set(k,[]);
    index.get(k).push(entry);
  };
  for(const row of rows){
    const e=convert(row,lib,true); counts[e.status]++;list.push(e);add(e);
  }
  for(const [label,mode,file,impact] of basic)if(lib.valid(file))add({label,menu:mode==="effect"?"aefx":mode,cfg:sanitize({mode,file,impact,timing:file==="jb2a.fireball.beam.orange"?670:1250},lib),status:"default"});
  function find(names,mode){
    for(const name of names){
      const k=key(name),group=index.get(k)??index.get(translated[k]);
      if(!group)continue;
      const match=group.find(x=>x.cfg.mode===mode)??(mode==="effect"?null:group.find(x=>x.cfg.mode!=="effect"));
      if(match)return match;
    }
  }
  const rules=new Map();
  function setRules(data){
    rules.clear();
    for(const row of Array.isArray(data?.rows)?data.rows:[]){
      const id=ruleKey(row?.type,row?.identifier);if(!id)continue;
      const cfg=sanitize(row.cfg,lib);
      if(cfg.mode==="none"||cfg.mode==="effect"||!(cfg.start||cfg.file||cfg.impact))continue;
      rules.set(id,{...row,menu:"rule",status:"rule",cfg});
    }
  }
  function lookup(item,activity,effect){
    const custom=item?.flags?.[HOST]?.animations??item?.flags?.[ID];
    let cfg=effect?custom?.effect:custom?.activities?.[activity?.id]??custom?.default;
    if(cfg)return {status:"custom",cfg:sanitize(cfg,lib)};
    if(!effect){
      const world=rules.get(ruleKey(item?.type,item?.system?.identifier));
      if(world)return world;
      const aa=activity?.flags?.autoanimations??item?.flags?.autoanimations;
      if(aa?.killAnim)return {status:"disabled",cfg:{mode:"none"}};
      if(aa?.primary?.video&&(aa.override||aa.primary.video.enableCustom)){
        const e=convert({...aa,menu:aa.menu??aa.animType??"ontoken"},lib);
        if(e.status!=="missing")return e;
      }
    }
    const mode=effect?"effect":activity?.target?.template?.type?"area":activity?.attack?.type?.value==="melee"?"melee":"range";
    return find([effect?.name,activity?.name,item?.system?.identifier,item?.name],mode);
  }
  return {list,index,counts,lookup,find,lib,rules,setRules};
}
