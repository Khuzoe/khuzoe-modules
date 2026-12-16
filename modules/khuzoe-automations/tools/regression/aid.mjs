// Calcolo e limiti dal sistema installato, rete e persistenza in memoria.
// Eseguito per ultimo perché sostituisce game, foundry e cat con adattatori locali.
import {readFileSync} from "node:fs";
const map=JSON.parse(readFileSync('../../systems/dnd5e/dnd5e-compiled.mjs.map'));
const sources=Object.fromEntries(map.sources.map((v,i)=>[v,map.sourcesContent[i]]));
const get=name=>Object.entries(sources).find(([s])=>s.endsWith(name+'.mjs'))[1];

import {NumberField} from '../../../../../App/resources/app/common/data/fields.mjs';
import * as utils from '../../../../../App/resources/app/common/utils/helpers.mjs';
import {removeAidHitPoints} from '../../scripts/spells-2014.mjs';
import {hitPoints} from '../../../khuzoe-token-stats/scripts/stats.mjs';
const m=JSON.parse(readFileSync('../cat/dist/main.js.map'));
const catSrc=p=>m.sourcesContent[m.sources.findIndex(s=>s.endsWith(p+'.mjs'))];
const extract=(s,n,vars={})=>{const re=new RegExp('^(?:async )?function '+n+'\\(','m'), idx=s.search(re);if(idx<0) throw Error(n);return Function(...Object.keys(vars),'return ('+s.slice(idx,s.indexOf('\n}',idx)+2)+')')(...Object.values(vars));};
const sysAttr=get('actor/templates/attributes');
const getMethod=(s,header)=>{const sub=s.slice(s.indexOf('  '+header));if(sub.length<100)throw Error(header);return sub.slice(0,sub.indexOf('\n  }')+4).trim().replace(/^static /,'')};
const {prepareHitPoints,preUpdateHP}=Function('return ({'+getMethod(sysAttr,'static prepareHitPoints(')+','+getMethod(sysAttr,'static async preUpdateHP(')+'})')();
const coreAE=readFileSync('../../../App/resources/app/client/documents/active-effect.mjs','utf8');
const {applyChangeField}=Function('return ({'+getMethod(coreAE,'static applyChangeField(')+'})')();
const tempmaxField=new NumberField({integer:true, initial:0});
Math.clamp??=((n,min,max)=>Math.max(min,Math.min(max,n)));
globalThis.foundry={utils,dice:{Roll:{create:n=>({evaluateSync:()=>({total:Number(n)})}),defaultImplementation:{replaceFormulaData:x=>x}}}};
const f=catSrc('/dataUtils'),setRules=extract(f,'setRules',{genericUtils:utils});
const dataUtils={buildEffectData:extract(f,'buildEffectData',{genericUtils:utils,setRules})};
const gm={id:'gm',isGM:true}, player={id:'p',isGM:false};
globalThis.game={time:{get worldTime(){return clock}},user:gm,users:new Map([[gm.id,gm],[player.id,player]])};
const queryUtils={hasPermission:extract(catSrc('/queryUtils'),'hasPermission'),gmUser:()=>gm,query:extract(catSrc('/queryUtils'),'query')};
const effectUtils={createEffects:extract(catSrc('/effectUtils'),'createEffects',{queryUtils,dataUtils})};
const handlers=Object.fromEntries(['createEffects','update'].map(n=>['cat.'+n,extract(catSrc('lib/query'),n,{effectUtils})]));
globalThis.cat={utils:{queryUtils,effectUtils}};
import {AsyncLocalStorage} from 'node:async_hooks';
const ctx=new AsyncLocalStorage(); let origin=gm;
Object.defineProperty(game,'user',{get(){return ctx.getStore()??origin;}});
gm.query=async(name,data)=>ctx.run(gm,()=>handlers[name](structuredClone(data)));
let actor,clock=0,mode='',group=[];
globalThis.fromUuid=async uid=>group.find(a=>a.uuid===uid)??group.flatMap(a=>a.effects).find(e=>e.uuid===uid);
const spell=JSON.parse(readFileSync('packData/khuzoe-spells-2014/Aid_KhzAidSpell14001.json')); spell.uuid='Actor.Caster.Item.Aid';spell.documentName='Item';
function start(value=40,max=40,tempmax=0) {
 clock=0;mode='';
 actor={uuid:'Actor.Target',documentName:'Actor',effects:[],testUserPermission:user=>user.isGM,
 _source:{system:{attributes:{hp:{max,value,tempmax,temp:0}}}},getFieldForProperty:()=>tempmaxField,hasConditionEffect:()=>false,
 prepare(){
 this.system=structuredClone(this._source.system);
 for(const ef of this.effects)if(!ef.disabled&&!ef.duration.expired) for(const c of ef.system.changes)applyChangeField(this,c);
 const hp=this.system.attributes.hp;
 prepareHitPoints.call({parent:this},hp,{advancement:hp.max==null?[{getAdjustedTotal:()=>40}]:[]});
 },
 async createEmbeddedDocuments(_,rows){
 if(mode==='dropEffect') return [];
 return rows.map(data=>{
 const e={...structuredClone(data),uuid:this.uuid+'.ActiveEffect.Aid',documentName:'ActiveEffect',parent:this,actor:this,disabled:false,start:{time:clock},async delete(){this.actor.effects=this.actor.effects.filter(e=>e!==this);this.actor.prepare();await removeAidHitPoints({document:this,actor:this.actor})},async update(changes){utils.mergeObject(this,changes);this.actor.prepare();return this;}};
 this.effects.push(e);this.prepare();return e;});
 },
 async update(changes) {
 if(mode==='dropUpdate')return undefined;
 const expanded=utils.expandObject(changes);
 await preUpdateHP.call(this.system,expanded,{},game.user);
 utils.mergeObject(this._source,expanded);this.prepare();return this;
 }
 };
 actor.prepare();
}
const end=async()=>{const document=actor.effects.shift();actor.prepare();await removeAidHitPoints({document,actor})};


const targets=()=>new Set(group.map(actor=>({document:{actor}})));
let applyAid;
const multi=(castLevel)=>applyAid({document:spell,workflow:{item:spell,castData:{castLevel},targets:targets()}});
const state=()=>group.map(a=>{const {current,max}=hitPoints(a);return current+'/'+max;});
function fresh(){
 group=[[40,40,0],[22,40,0],[40,null,null]].map((vals,i)=>{start(...vals);actor.uuid='Actor.Target'+i;return actor;});
}
async function expire(){
 for(const a of group){actor=a;await end();}
}

export async function verificaAid(run, macro){
 applyAid=macro;
 for(const user of [gm,player])for(const level of [2,5])await run(56,'Tre bersagli, '+(user===gm?'GM':'giocatore con richiesta al GM')+', livello '+level,async c=>{
   origin=user;fresh();const base=state();await multi(level);const exp=level===2?['45/45','27/45','45/45']:['60/60','42/60','60/60'];
   c('PF dopo il lancio',state(),exp);clock=7200;await multi(level);c('Rilancio senza accumulo',state(),exp);
   c('Inizio rinnovato in secondi',group[0].effects[0].start.time,clock);
   await expire();c('PF dopo rimozione senza danni nel frattempo',state(),base);
 });
 origin=gm;
 await run(56,'Rilancio con effetto disabilitato',async c=>{
  fresh();await multi(2);const a=group[1];a.effects[0].disabled=true;a._source.system.attributes.hp.value=22;a.prepare();
  await multi(2);c('PF dopo riattivazione',state()[1],'27/45');
 });
 await run(56,'Scrittura dei PF respinta su un bersaglio',async c=>{
  fresh();const a=group[1],update=a.update;a.update=async()=>undefined;await multi(2);
  c('Stato coerente dopo lo stop',state()[1],'22/40');a.update=update;
  await multi(2);c('Nuovo tentativo',state()[1],'27/45');await expire();c('Alla rimozione',state()[1],'22/40');
 });
 await run(56,'Creazione effetto respinta',async c=>{
   fresh();mode='dropEffect';await multi(2);c('PF senza alcun effetto creato',state()[1],'22/40');
 });
   await run(56,'Potenziamento respinto e ripristino del beneficio precedente',async c=>{
   fresh();await multi(2);const a=group[1],update=a.update;a.update=async()=>undefined;clock=900;
   await multi(5);c('Solo il destinatario con errore mantiene il beneficio di secondo livello',state(),['60/60','27/45','60/60']);
   c('Durata e importo ripristinati',[a.effects[0].start.time,a.effects[0].flags['khuzoe-automations'].aid.amount],[0,5]);
   a.update=update;await expire();c('Rimozione dei bonus effettivi',state(),['40/40','22/40','40/40']);
  });
  await run(56,'Token collegati, richieste contemporanee e rimozione duplicata',async c=>{
   fresh();const a=group[0];group.unshift(a);
   await Promise.all([multi(2),multi(2)]);group.shift();
   c('Un effetto per attore',group.map(a=>a.effects.length),[1,1,1]);
   c('Tutti i destinatari distinti accreditati',state(),['45/45','27/45','45/45']);
   const document=a.effects[0];await expire();await removeAidHitPoints({document,actor:a});
   c('Nessuna doppia sottrazione',state()[0],'40/40');
  });
  await run(56,'Danno che porta sotto il valore del bonus',async c=>{
   fresh();await multi(2);await group[0].update({'system.attributes.hp.value':2});await expire();c('PF minimi',state()[0],'0/40');
  });
  await run(56,'Potenziamento e danno nel frattempo',async c=>{
  fresh();await multi(2);await group[1].update({'system.attributes.hp.value':20});await multi(3);c('PF dopo 7 danni e passaggio al 3°',state()[1],'25/50');
  await expire();c('PF dopo la rimozione',state()[1],'15/40');
 });
}
