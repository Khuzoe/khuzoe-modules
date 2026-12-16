// Adattatore locale. Esegue le macro del modulo. Simula documenti, esito dei dialoghi,
// rete CAT e tiri secondari. I comandi emessi verso questi confini sono osservabili.
import {at,packs} from './catalogo.mjs';
import * as utils from '../../../../../App/resources/app/common/utils/helpers.mjs';
import * as expanded from '../../scripts/expanded-spells-2014.mjs';
export const usePass=(n,key)=>at(n).macros.some(m=>m.roll?.some(r=>r.pass===key));
export const mod='khuzoe-automations';
export const state=e=>e?.flags?.[mod]?.expandedSpell??{};
const copy=structuredClone;
String.prototype.slugify??=function(){return this.toLowerCase().replace(/\W+/g,'-')};
let nextFixture=0;
export function setup(n,opts={}){
 const row=at(n), raw=copy(packs.get(row.item._id)), log=[],refs=new Map();
 let id=1000*(++nextFixture);
 const record=(op,...args)=>log.push([op,...args]);
 const of=op=>log.filter(e=>e[0]===op);
 const doc=(data,kind,parent)=>{
   const key=data._id??'d'+(++id),uuid=(parent?.uuid?parent.uuid+'.':'')+kind+'.'+key;
   const d={...data,id:key,uuid,documentName:kind,parent,isOwner:true,
     async update(patch){record('update',this,patch);if(opts.reject)return;utils.mergeObject(this,utils.expandObject(patch));return this},
     async delete(){record('delete',this);refs.delete(this.uuid);this.removed=true;const c=kind==='Item'?parent?.items:parent?.effects;if(c?.includes(this))c.splice(c.indexOf(this),1);return this},
     async setFlag(scope,k,v){return this.update({['flags.'+scope+'.'+k]:v})},getFlag(s,k){return this.flags?.[s]?.[k]}};
   refs.set(uuid,d);return d;
 };
 const scene=doc({grid:{size:100,distance:5,units:'ft'},tokens:[]},'Scene');
 const token=(i)=>{
   const actor=doc({name:'PG'+i,type:'character',effects:[],items:[],flags:{},statuses:new Set(),
    system:{attributes:{hp:{max:40,effectiveMax:opts.effectiveMax??40,value:opts.hp??22,temp:0},spell:{dc:16,mod:4},movement:{walk:30}},
    traits:{size:'med'},details:{level:opts.actorLevel??11,type:{value:'humanoid'}},skills:{ste:{value:1},arc:{value:0}},abilities:{int:{mod:4}},spellcasting:'int'}},'Actor');
   const t=doc({name:actor.name,actor,disposition:i?-1:1,x:i*300,y:0,width:1,height:1,texture:{scaleX:1,scaleY:1},flags:{},light:{}},'Token',scene);
   t.object={document:t,actor,center:{x:t.x+50,y:50}};actor.getActiveTokens=()=>[t];actor.getRollData=()=>({});scene.tokens.push(t);
   if(i)actor.items.push(doc({name:'Oggetto',type:'weapon',system:{activities:new Map(),equipped:true,properties:new Set(),magicalBonus:0}},'Item',actor));
   return t;
 };
 const source=token(0), targets=Array.from({length:opts.count??2},(_,i)=>token(i+1));
 const actor=source.actor;
 const makeItem=(data,parent)=>{
   const item=doc({...copy(data),actor:parent,toObject:()=>copy(data)},'Item',parent);
   item.system.activities=new Map(Object.values(data.system.activities).map(a=>[a._id,doc({...copy(a),item,abilityMod:4,toObject:()=>copy(a)},'Activity',item)]));
   return item;
 };
 const item=makeItem(raw,actor);actor.items.push(item);
 if([51,93].includes(n))actor.items.push(makeItem({type:'weapon',name:'Test',system:{activities:{a:{_id:'a',type:'attack',attack:{type:{value:'melee'}},damage:{parts:[]}}}}},actor));
 const activity=Array.from(item.system.activities.values()).find(a=>!a.midiProperties?.automationOnly&&!a.flags?.cat?.hidden);
 const concentration=doc({flags:{},origin:item.uuid},'ActiveEffect',actor);
 const target=targets[0],victim=target?.actor;
 const workflow={actor,item,activity,token:source.object,targets:new Set(targets),hitTargets:new Set(target?[target]:[]),failedSaves:new Set(target?[target]:[]),
  id:'uso1',uuid:activity?.uuid,itemCardUuid:'ChatMessage.n1',castData:{castLevel:opts.level??raw.system.level,saveDC:16},workflowOptions:{},template:{x:50,y:50,direction:45},damageList:[],damageRolls:[{total:13,options:{},terms:[]}],damageTotal:13,
  async setDamageRolls(rolls){this.damageRolls=rolls}};
 const context={actor,workflow,item,document:item,activity,token:source};
 const create=async(parent,kind,data)=>{
  if(opts.drop)return [];
  return data.map(r=>{const d=doc(copy(r),kind,parent);if(kind==='ActiveEffect')parent.effects.push(d);if(kind==='Item')parent.items.push(d);record(kind,d);return d});
 };
 const synthetic=async(a,t,o)=>{record('roll',a,t,o);return {aborted:opts.abortRoll,damageRolls:[{total:13}],damageTotal:13,hitTargets:new Set(t),failedSaves:new Set(t)}};
 globalThis.fromUuid=async uid=>refs.get(uid);globalThis.fromUuidSync=uid=>refs.get(uid);
 globalThis.canvas={scene,grid:scene.grid,tokens:{placeables:scene.tokens.map(t=>t.object)}};
 globalThis.Ray=class {constructor(A,B){Object.assign(this,{A,B})}};
 globalThis.MidiQOL={setReactionUsed:a=>record('reaction',a),playerForActor:()=>game.user};
 globalThis.CONST={COMPATIBILITY_MODES:{SILENT:0,WARNING:1}};
 globalThis.CONFIG={compatibility:{mode:0},DND5E:{damageTypes:{},abilities:{str:{label:'Forza'},dex:{label:'Destrezza'}},skills:{arc:{label:'Arcana'},ste:{label:'Furtività'}},actorSizes:{tiny:{},sm:{},med:{},lg:{},huge:{},grg:{}}},RegionBehavior:{dataModels:{}}};
 globalThis.foundry={utils,data:{regionBehaviors:{RegionBehaviorType:class {}}}};
 globalThis.ui.notifications={warn:m=>record('warn',m),error:m=>record('error',m),info:m=>record('info',m)};
 cat.utils={
   effectUtils:{createEffects:(a,d)=>create(a,'ActiveEffect',d),getConcentrationEffect:()=>concentration},
   actorUtils:{typeOrRace:a=>opts.race??a.system.details.type.value,applyConditions:(a,ss)=>{ss.forEach(s=>a.statuses.add(s));record('condition',a,ss)},hasUsedReaction:()=>true,getFirstToken:a=>a.getActiveTokens()[0]},
   documentUtils:{deleteDocument:d=>d.delete(),update:(d,p)=>d.update(p),makeDependent:(d,rows)=>{record('link',d,rows)},createEmbeddedDocuments:create},
   queryUtils:{firstOwner:()=>game.user.id},
   itemUtils:{syntheticItem:(data,parent)=>{const saved=new Map(refs);const result=makeItem(data,parent);refs.clear();for(const [k,v]of saved)refs.set(k,v);return result},enchantItem:(w,d)=>create(w.parent,'ActiveEffect',[d])},
   dialogUtils:{confirm:async()=>true,buttonDialog:async(t,p,b)=>opts.cancel?false:p.includes('Quanto')?10:b[0][1],
    selectTargetDialog:async(t,p,ts,config)=>({result:config?.type==='selectAmount'?[{document:ts[0],value:1},{document:ts[1],value:50}]:config?.type==='one'?ts[0]:ts.slice(0,1)}),
    selectHitDie:async()=>[]},
   workflowUtils:{updateTargets:(w,t)=>{w.targets=new Set(t)},syntheticItemDataRoll:(a,i,t,o)=>synthetic(a,t,o),syntheticActivityRoll:synthetic,syntheticActivityDataRoll:(a,i,t,o)=>synthetic(a,t,o),
    completeActivityUse:synthetic,bonusDamage:(w,f,o)=>record('bonus',f,o),negateDamageItemDamage:d=>{d.zero=true},isAttackType:()=>false},
   crosshairUtils:{aimCrosshair:async()=>({x:10,y:15})},
   activityUtils:{getDamageModifiedActivityData:(a,formula,o)=>({...a.toObject(),formula,...o}),getSaveDC:()=>16},
   tokenUtils:{getDistance:()=>15,findNearby:t=>targets.filter(x=>x!==t),isEnemy:(a,b)=>a.disposition!==b.disposition,slideToken:(t,o)=>record('move',t,o),teleportToken:(t,o)=>record('teleport',t,o)}
 };
 const pass=async(key,extra={})=>{
   if(n>=62 && n<=139 && ["itemDamage","itemDamageRoll","itemDamageRollBonuses"].includes(key) && !usePass(n,key))return;
   const fn=row.macros.flatMap(m=>m.roll??[]).find(m=>m.pass===key)?.macro;
   if(!fn)throw Error('Passaggio assente '+key);return await fn({...context,activity:workflow.activity,...extra});
 };
 const prep=()=>pass('itemPreambleComplete'),finish=()=>pass('itemRollFinished');
 const native=async()=>create(victim,'ActiveEffect',item.effects.map(d=>({...d,origin:item.uuid})));
 return {n,row,actor,target,targets,source,victim,scene,activity,workflow,item,concentration,context,log,of,pass,prep,finish,native,expanded,create};
}
