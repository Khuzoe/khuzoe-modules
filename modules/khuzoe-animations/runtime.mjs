import aliases from "./aliases.mjs";
import {ID,HOST,catalog,library,legacyRows,clamp} from "./catalog.mjs";
import {player,areaPoint,usable} from "./effects.mjs";

export const prefs={quality:"full",limit:18,sound:true,volume:.6,cull:true,warm:true};
const hasAA=()=>!!game.modules.get("autoanimations")?.active;
const registered=()=>game.settings.settings.has(ID+".quality");
const tok=v=>v?.object??v;
const effectList=actor=>actor?.allApplicableEffects?.()??actor?.effects??[];
const privateCard=card=>card?.blind||card?.whisper?.length||card?.isContentVisible===false||card?.visible===false;
const idOk=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(s);

// Only alias files actually referenced by saved Sequencer flags. No document
// edits and no change to the original AA namespace while it is active.
export function bridgeLegacy(){
  const db=globalThis.Sequencer?.Database;
  if(!db?.flattenedEntries?.length||hasAA()||db.entries?.autoanimations)return 0;
  const tree={},ids=new Set();
  // Sequencer 4 stores current persistent effects in a journal. Older
  // tokens may still hold document flags, including unlinked deltas.
  function* refs(){
    const dbDoc=game.journal?.getName?.("sequencerDatabase");
    if(dbDoc)yield dbDoc;
    for(const actor of game.actors)if(actor.flags?.sequencer)yield actor;
    for(const scene of game.scenes){
      yield scene;
      for(const token of scene.tokens){
        yield token;
        if(token._source?.delta?.flags?.sequencer)yield token._source.delta;
      }
    }
  }
  for(const doc of refs()){
    const data=doc.flags?.sequencer;if(!data)continue;
    for(const match of JSON.stringify(data).match(/autoanimations\.[a-z0-9._-]+/ig)??[])ids.add(match);
  }
  let n=0;
  for(const id of ids){
    const fields=id.split(".").slice(1);
    const path=aliases[fields.slice(0,5).join(".")];
    if(!path||fields.some(k=>!k||["constructor","prototype","__proto__"].includes(k)))continue;
    const file=db.getEntry(path,{softFail:true});
    const entry=Array.isArray(file)?file[0]:file;
    if(!entry?.getAllFiles)continue;
    let node=tree;
    for(const part of fields.slice(0,-1))node=node[part]??={};
    node[fields.at(-1)]=entry.getAllFiles()[0];
    n++;
  }
  if(n)db.registerEntries("autoanimations",tree,true);
  return n;
}
// The journal can replay legacy visuals a few hundred ms after canvasReady.
// Match the exact active effect and owner, never just the effect label.
export function restoredOrigins(effects){
  const origins=new Map();
  for(const [owner,rows] of Object.entries(effects??{})){
    if(!Array.isArray(rows))continue;
    for(const row of rows){
      const data=row?.[1];
      if(!data?.origin||!data?.file?.startsWith?.("autoanimations.")||data.persist===false)continue;
      if(!aliases[data.file.split(".").slice(1,6).join(".")])continue;
      if(!origins.has(owner))origins.set(owner,new Set());
      origins.get(owner).add(data.origin);
    }
  }
  return (token,effect)=>{
    for(const uuid of [token.document?.uuid,token.document?.actorLink&&token.actor?.uuid]){
      if(!uuid)continue;
      const keys=origins.get(uuid.replaceAll(".","-"));
      if(keys?.has(effect.uuid))return true;
    }
    return false;
  };
}
export function engine({channel="module."+ID}={}){
  const count={started:0,skipped:0,errors:0,received:0,published:0,duplicates:0,aliases:0};
  const guarded=fn=>(...args)=>{try{return fn(...args)}catch(e){count.errors++;if(count.errors<5)console.warn("Khuzoe Animations",e)}};
  let pref={...prefs},book,restored=()=>false;
  const view=player(()=>pref,count);
  const recent=new Map(),dirty=new Set();
  let tick=0,flush=0,managerScene=null,startTimer;
  const queue=[];
  function defer(packet,flow){
    if(queue.length>=48){count.skipped++;return}
    queue.push([packet,flow]);
    if(flush)return;
    const dispatch=()=>{
      flush=0;
      const batch=queue.splice(0,queue.length);
      for(const [entry,w] of batch)if(!w?.aborted)guarded(render)(entry,w);
    };
    flush=globalThis.requestIdleCallback?requestIdleCallback(dispatch,{timeout:100}):setTimeout(dispatch,16);
  }
  function preferences(){
    if(registered())pref=Object.fromEntries(Object.keys(prefs).map(k=>[k,game.settings.get(ID,k)]));
  }
  function refresh(){
    preferences();
    book=catalog(legacyRows(game.settings.storage.get("world")),library(Sequencer.Database.flattenedEntries));
    if(game.settings.settings.has(ID+".assignments"))book.setRules(game.settings.get(ID,"assignments"));
  }
  refresh();
  function first(id){
    if(recent.has(id)){count.duplicates++;return false}
    if(recent.size>=384)recent.delete(recent.keys().next().value);
    recent.set(id,true);return true;
  }
  function preview(cfg,source,targets=[]){
    if(!usable(source))return false;
    return view.draw(cfg,{source,targets:targets.filter(usable),preview:true});
  }
  function render(packet,flow){
    if(!canvas.ready||hasAA()||packet?.type!==ID||packet.scene!==canvas.scene.id||!idOk(packet.id))return;
    if(!Array.isArray(packet.targets)||!Array.isArray(packet.misses)||packet.misses.length>packet.targets.length||packet.targets.length>canvas.scene.tokens.size)return;
    const source=canvas.tokens.get(packet.source);
    if(!usable(source))return;
    const item=flow?.item??source.actor?.items?.get(packet.item);
    const user=game.users.get(packet.user);
    if(!item||!user||(!user.isGM&&!source.actor?.testUserPermission(user,"OWNER")))return;
    const card=packet.card&&game.messages.get(packet.card);
    if(packet.card&&(!card||privateCard(card)||card.author?.id!==user.id))return;
    if(card?.speaker?.actor&&card.speaker.actor!==source.actor.id)return;
    if(card?.flags?.dnd5e?.item?.id&&card.flags.dnd5e.item.id!==packet.item)return;
    if(!first(packet.user+"-"+packet.id))return;
    const activity=flow?.activity??item.system?.activities?.get(packet.activity);
    const cfg=book.lookup(item,activity)?.cfg;
    if(!cfg)return;
    const targets=Array.from(new Set(packet.targets),k=>canvas.tokens.get(k)).filter(usable);
    if(packet.targets.length&&!targets.length&&!packet.area)return;
    const a=packet.area;
    const area=a&&Number.isFinite(a.x)&&Number.isFinite(a.y)?{x:a.x,y:a.y,diameter:clamp(a.diameter,.25,100,3),height:Number.isFinite(a.height)?clamp(a.height,.25,100,1):undefined,angle:clamp(a.angle,-360,360,0)}:null;
    if(!flow)count.received++;
    return view.draw(cfg,{source,targets,misses:new Set(packet.misses),area});
  }
  const published=new WeakSet(),sent=new Set();
  function play(w){
    if(hasAA()||w?.aborted||!canvas.ready||!w?.item||w.userId!==game.user.id||published.has(w))return;
    const source=tok(w.token)??w.actor?.getActiveTokens?.()[0];
    const card=w.itemCardId&&game.messages.get(w.itemCardId);
    if(!usable(source)||privateCard(card)||w.itemCardId&&!card)return;
    const cfg=book.lookup(w.item,w.activity)?.cfg;
    if(!cfg||cfg.mode==="none"||cfg.mode==="effect")return;
    const targets=[...new Set(Array.from(w.targets??[],tok).filter(usable))];
    if(w.targets?.size&&!targets.length&&!w.template)return;
    const hits=new Set(Array.from(w.hitTargets??[],x=>tok(x)?.id));
    const packet={type:ID,scene:canvas.scene.id,id:w.id??foundry.utils.randomID(),user:game.user.id,source:source.id,
      item:w.item.id,activity:w.activity?.id,card:w.itemCardId||null,targets:targets.map(t=>t.id),
      misses:w.attackRoll?targets.filter(t=>!hits.has(t.id)).map(t=>t.id):[],
      area:w.template?areaPoint(w.template,targets,source):null};
    published.add(w);
    if(sent.has(packet.id)){count.duplicates++;return}
    if(sent.size>=384)sent.delete(sent.values().next().value);
    sent.add(packet.id);
    // Keep hidden tokens and the coordinates of private actions off the wire.
    if(!source.document.hidden&&!targets.some(t=>t.document.hidden)&&!w.template?.hidden){
      count.published++;game.socket.emit(channel,packet);
    }
    defer(packet,w);
  }
  function sync(t){
    if(!t?.id)return;
    const keep=new Set(),pending=[];
    if(usable(t)&&pref.quality!=="off"&&!hasAA()){
      for(const effect of effectList(t.actor)){
        if(restored(t,effect)||effect.disabled||effect.isSuppressed||effect.active===false||effect.flags?.[ID]?.hidden)continue;
        const item=effect.parent?.documentName==="Item"?effect.parent:
          (effect.origin?.includes(".Item.")?t.actor?.items?.get(effect.origin.split(".Item.")[1].split(".")[0]):null);
        const cfg=book.lookup(item,null,effect)?.cfg;
        if(!cfg||cfg.mode!=="effect")continue;
        const key=t.id+"|"+effect.uuid+"|"+cfg.file+"|"+cfg.scale+"|"+cfg.opacity+"|"+cfg.color;
        keep.add(key);
        if(!view.has(key))pending.push([key,cfg]);
      }
    }
    view.reconcile(t,keep);
    for(const [binding,cfg] of pending)view.draw(cfg,{source:t,binding});
  }
  function request(token){
    if(!token?.id||!canvas.ready||managerScene!==canvas.scene.id||hasAA())return;
    dirty.add(token);
    if(!tick)tick=requestAnimationFrame(()=>{
      tick=0;
      for(const t of dirty)guarded(sync)(t);
      dirty.clear();
    });
  }
  function changed(doc){
    const actor=doc?.parent?.documentName==="Actor"?doc.parent:doc?.parent?.parent;
    if(actor?.documentName==="Actor")for(const t of actor.getActiveTokens())request(t);
  }
  function scan(){
    if(!canvas.ready||hasAA())return;
    restored=restoredOrigins(game.journal?.getName?.("sequencerDatabase")?.flags?.sequencer?.effects);
    for(const t of canvas.tokens.placeables)request(t);
  }
  function reset(){
    if(flush)(globalThis.cancelIdleCallback??clearTimeout)(flush);flush=0;queue.length=0;
    cancelAnimationFrame(tick);tick=0;dirty.clear();view.reset();recent.clear();sent.clear();
  }
  // Sequencer clears persistent sprites at the beginning of each canvas
  // initialization. Creating local attachments before its ready hook loses
  // them and can destroy a sprite while its video is still loading.
  function managerReady(){
    if(!canvas.scene)return;
    clearTimeout(startTimer);
    managerScene=canvas.scene.id;
    scan();
  }
  function sceneReady(){
    if(!canvas.ready)return;
    if(managerScene===canvas.scene.id){scan();return}
    const scene=canvas.scene;
    clearTimeout(startTimer);
    // Fallback for late registration after the first ready notification.
    startTimer=setTimeout(()=>{if(canvas.ready&&canvas.scene===scene)managerReady()},2400);
  }
  function warm(t){
    if(!pref.warm||pref.quality!=="full"||!t?.actor||hasAA())return;
    for(const item of t.actor.items){
      if(item.type!=="weapon"&&!item.system?.prepared)continue;
      const cfg=book.lookup(item,item.system.activities?.contents?.[0])?.cfg;
      if(cfg?.file)view.warm(cfg.file);
    }
  }
  function install(){
    if(hasAA())return;
    count.aliases=bridgeLegacy();
    const hook=(event,fn)=>Hooks.on(event,guarded(fn));
    // No returned promise is awaited by the combat engine.
    for(const phase of ["premades.postAttackRollComplete","RollComplete"])hook("khuzoe-automations.roll."+phase,w=>{play(w)});
    game.socket.on(channel,guarded((packet,sender)=>{
      if(packet?.type!==ID||packet.user===game.user.id||!idOk(packet.user))return;
      if(typeof sender==="string"&&sender!==packet.user)return;
      defer(packet);
    }));
    for(const action of ["create","update","delete"])hook(action+"ActiveEffect",changed);
    hook("updateItem",(item,delta)=>{if(delta.flags?.[HOST]?.animations||delta.flags?.[ID]||delta.system?.equipped!==undefined)changed(item)});
    hook("updateJournalEntry",(doc,delta)=>{
      if(doc.name==="sequencerDatabase"&&delta.flags?.sequencer)restored=restoredOrigins(doc.flags?.sequencer?.effects);
    });
    hook("sequencerEffectManagerReady",managerReady);
    hook("canvasReady",sceneReady);
    hook("canvasTearDown",()=>{clearTimeout(startTimer);managerScene=null;reset()});
    hook("drawToken",request);hook("destroyToken",t=>{dirty.delete(t);view.reconcile(t,new Set())});
    hook("updateToken",(doc,delta)=>{if("actorId" in delta||"hidden" in delta||"actorLink" in delta)request(doc.object)});
    hook("createSequencerEffect",e=>view.tracked(e.data?.name,true));
    hook("endedSequencerEffect",e=>view.tracked(e.data?.name,false));
    hook("controlToken",(t,on)=>{if(on)warm(t)});
    sceneReady();
  }
  const stats=()=>({...count,...view.stats(),catalog:book.counts,standby:hasAA()});
  return {install,play:guarded(play),preview,stats,get book(){return book},reload({settingsOnly=false}={}){reset();if(settingsOnly)preferences();else refresh();sceneReady()}};
}
