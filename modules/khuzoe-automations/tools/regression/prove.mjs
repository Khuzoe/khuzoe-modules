import {setup,state,mod,usePass} from './ambiente.mjs';
import {all,at,main,packs,comparePack,reg,files,saveJSON,output,json,read,engineApi,legacy} from './catalogo.mjs';
import {isDeepStrictEqual as same} from 'node:util';
import {rememberDamagePhase, confirmManualDamage} from "../../scripts/damage-adjustment.mjs";
import {diagnostics,registerDiagnostics} from "../../scripts/automation-runtime.mjs";
const tests=[],errors=[];
// On this table extra targets stay selected. Check the recommended maximum
// and the actual selection separately using the in-memory GM trace.
async function targetAdvice(a,check,maximum){
 const settings=game.settings;
 let change;
 game.settings={register:(_m,_k,o)=>{change=o.onChange;},get:()=>true};
 try{registerDiagnostics();}finally{game.settings=settings;}
 try{
   await a.prep();
   const hints=diagnostics.read().flatMap(r=>r.events).filter(e=>e.event==="Bersagli");
   check("Bersagli selezionati e consigliati",hints.map(e=>[e.target,e.maximum]),[[a.targets.length,maximum]]);
   check("Selezione mantenuta",[...a.workflow.targets].map(t=>t.uuid),a.targets.map(t=>t.uuid));
 }finally{change(false);}
}
function preview(a, workflow=a.workflow) {
 const [damageItem]=workflow.damageList;
 damageItem.calcDamageOptions={};
 damageItem.damageSelector="combinedDamage";
 rememberDamagePhase(a.target,{workflow,damageItem});
 return async () => {
  const options=structuredClone(damageItem.calcDamageOptions);
  const updates={"system.attributes.hp.value":damageItem.newHP};
  a.victim.system.attributes.hp.value=damageItem.newHP;
  await confirmManualDamage(a.victim,updates,options);
  await confirmManualDamage(a.victim,updates,options);
 };
}
if(!same(all.map(a=>a.item._id),json(output('coverage.json')).map(row=>row.id))) throw Error('Catalogo o ordine cambiato. Riallineare gli scenari prima di attribuire i risultati.');
async function run(n,title,fn,kind='simulazione'){
 const results=[];
 function check(what,got,expected){
  if(got===undefined)got=null;
  results.push({what,got,expected,ok:same(got,expected)});
 }
 try{await fn(check);if(!results.length)throw Error('Manca una verifica')}
 catch(e){errors.push([n,title,e.message]);console.error(n,title,e.stack?.split('\n').slice(0,3).join(' '))}
 tests.push({n,title,kind,results,ok:results.length>0&&results.every(t=>t.ok)});
}
const idChange=(e,k)=>e?.system?.changes.find(c=>c.key.endsWith(k))?.value;
const has=(e,k,v)=>!!e?.system?.changes?.some(c=>c.key.endsWith(k)&&String(c.value)===String(v));
const overtime=e=>idChange(e,'OverTime');
const countRolls=a=>a.of('roll').length;
const heal=a=>a.of('roll').at(-1)?.[1]?.healing?.custom?.formula;
const smites={69:'3d8',71:'2d6',96:'',107:'',119:'1d6',126:'4d6',131:'2d6',139:'1d6'};
const manual=[72,90,91,95,111,114,125];
for(let n=62;n<=139;n++){
 await run(n,'Chiusura annullata e richiamo interno',async check=>{
  for(const field of ['aborted','internal']){
   const a=setup(n);if(field==='aborted')a.workflow.aborted=true;else a.workflow.workflowOptions.khuzoeInternalActivity=true;
   await a.finish();check(field==='aborted'?'Comandi dopo annullamento':'Comandi ricorsivi',a.log.length,0);
  }
 },'guardia');
 await run(n,'Lancio dal documento del compendio',async c=>{
   const counts={74:4,93:1,109:2,110:8,120:1,134:1,137:1,136:1};
   const a=setup(n,{count:counts[n]??2,level:({62:4,74:2,83:7,99:3,109:4,118:4,120:7,128:3})[n],race:n===68?'plant':n===75?'undead':'humanoid'});
   const {workflow:w,actor,victim:v,item,activity:b,of,pass,expanded:ex,targets}=a;
   if([62,99,127,128,135].includes(n))await a.native();
   if(n===62)w.hitTargets.clear();
   if(n===80){
    a.victim.system.attributes.hp.value=0;
    w.damageList=[{targetUuid:a.target.uuid,newHP:0},{targetUuid:targets[1].uuid,newHP:2}];
   }
   const hd={system:{hd:{max:4,spent:1,denomination:'d8'}},async update(p){this.system.hd.spent=p['system.hd.spent'];return this}};
   if(n===138)cat.utils.dialogUtils.selectHitDie=()=>[{document:hd,amount:1}];
   if(n===74||n===110)await targetAdvice(a,c,n===74?2:6);
   else await a.prep();
   const ditem={};if(n===108)await pass('itemDamage',{ditem});
   if(n===76)await pass('itemDamageRoll');
   if(n===78)await pass('itemDamageRollBonuses');
   await a.finish();
   const e=actor.effects[0],t=v.effects[0],roll=of('roll')[0]?.[1],prone=()=>c('Proni fra chi fallisce e chi supera il TS',targets.map(x=>x.actor.statuses.has('prone')),[true,false]);
   const linked=()=>c('Legame con concentrazione',of('link').some(r=>r[1]===a.concentration),true);
   const fields=(effect,key,value)=>c(key+' contiene '+value,has(effect,key,value),true);
   if(n in smites){
     c('Innesco e CD',[state(e).kind,state(e).saveDC],['weapon-trigger',16]);linked();
     w.activity={actionType:[96,107].includes(n)?'rwak':'mwak'};
     const hit=()=>ex.expandedEffectDamageBonuses({document:e,workflow:w});
     if(n!==107){w.hitTargets.clear();await hit();c('Resta dopo mancato',actor.effects.includes(e),true);w.hitTargets.add(a.target)}
     if([69,139].includes(n))await a.native();
     await hit();c('Consumo dopo il colpo',actor.effects.includes(e),false);
     c('Dadi aggiunti',of('bonus')[0]?.[1]??'',smites[n]);
     if([69,139].includes(n))c('CD periodica del lanciatore',overtime(v.effects[0])?.includes('saveDC=16'),true);
     if(n===119)c('Ustione al turno',overtime(v.effects[0])?.includes('damageRoll=1d6'),true);
     if(n===71)c('Marchio visibile',state(v.effects[0]).kind,'branded');
     if(n===126)c('Reazione spesa',of('reaction').length,1);
     if(n===131){prone();c('Spinta in piedi',of('move')[0]?.[2].distance,10)}
     if([96,107].includes(n))c('Bersagli del secondo tiro',of('roll')[0]?.[2].length,n===96?2:1);
   }else switch(n){
    case 62:c('Acido al turno al 4°',overtime(t)?.includes('damageRoll=4d4'),true);c('Mancato su 13 danni',roll.damage.parts[0].custom.formula,'6');break;
    case 63:c('Reazione già spesa',roll.damage.parts[0].custom.formula,'1d4');break;
    case 64:case 122:c('Solo il bersaglio valido perde la reazione',of('reaction').map(r=>r[1].name),[v.name]);break;
    case 65:case 77:case 113:{
      linked();const ef=(await ex.createExpandedAuraTarget({document:e,token:a.target})).effectData;
      c('Effetto preparato per CAT',state(ef).kind,'aura-target');
      if(n===65){fields(ef,'dr.value','poison');fields(ef,'ci.value','diseased')}
      if(n===77)for(const k of ['mwak','rwak'])fields(ef,k+'.damage','1d4[radiant]');
      if(n===113)fields(ef,'ste.bonuses.check',10);
      break}
    case 66:c('Effetti su due alleati',of('ActiveEffect').length,2);fields(t,'save.wis',1);fields(t,'deathSave',1);linked();break;
    case 67:{let delta=0;cat.utils.workflowUtils.modifyDamageAppliedFlat=(_,x)=>delta+=x;
      ex.expandedEffectFlatReduction({document:{...item.effects[0],parent:v},workflow:{activity:{actionType:'mwak'}},ditem:{damageDetail:[{type:'slashing',value:5},{type:'fire',value:4}]}});c('Riduzione sul solo tagliente',delta,-3);break}
    case 68:fields(t,'disadvantage.ability.save.con',1);c('Durata speciale',t.flags.dae.specialDuration,['isSave']);break;
    case 70:case 123:fields(t,n===70?'skills.arc.value':'skills.ste.value',n===70?1:2);c('Durata in secondi',t.duration.value,3600);break;
    case 72:case 90:case 95:case 111:case 114:case 125:{
      const p=b.damage.parts[0];c('Danni attività',[p.number,p.denomination,p.types[0]],({72:[3,6,'fire'],90:[2,8,'cold'],95:[4,6,'radiant'],111:[1,6,'psychic'],114:[7,6,'psychic'],125:[2,10,'force']})[n]);
      if(n===95)fields(item.effects[0],'advantage.attack.all',1);
      if(n===111)fields(item.effects[0],'abilities.save','-1d4');
      if(n===114||n===125)c('Stato associato',item.effects[0].statuses[0],n===114?'incapacitated':'blinded');
      break}
    case 73:c('Danno propagato',roll.formula,'13');c('Salto esclude il primo',of('roll')[0][2].includes(a.target),false);break;
    case 74:c('Stato associato',item.effects[0].statuses,['charmed']);break;
    case 75:c('Distinzione non morto',state(t).undead,true);fields(t,'di.value','healing');break;
    case 76:c('Tipo scelto su tiro e attività',[w.damageRolls[0].options.type,w.activity.damage.parts[0].types[0]],['acid','acid']);break;
    case 78:prone();c('Bonus a scelta',of('bonus')[0]?.slice(1),['5d6',{damageType:'radiant'}]);break;
    case 79:c('Durata del rilevamento',e.duration.value,600);linked();break;
    case 80:c('Stato morto per PF finali',targets.map(x=>x.actor.statuses.has('dead')),[true,false]);break;
    case 81:case 92:case 102:case 104:{
      if([81,92].includes(n))prone();
      const region=of('Region')[0]?.[1];c('Forma della zona',region?.shapes?.[0]?.type,n===92?'rectangle':'ellipse');c('Zona dipendente',of('link').some(r=>r[2].includes(region)),true);
      if(n===104)fields(e,'di.value','cold');break}
    case 82:case 109:case 118:c('Numero massimo con richiesta eccessiva',countRolls(a),n===82?3:n===109?6:5);c('Prima assegnazione',of('roll').filter(r=>r[2][0]===a.target).length,1);break;
    case 83:fields(t,'magicalBonus',3);fields(t,'damage.base.bonus','3d4[acid]');linked();break;
    case 84:c('Dopo il consenso',v.effects.map(x=>state(x).kind),['size']);fields(t,'traits.size','lg');break;
    case 85:c('Solo TS fallito',of('ActiveEffect').length,1);fields(t,'light.dim',10);break;
    case 86:case 112:c('Teletrasporto del lanciatore',of('teleport')[0]?.[1]===a.source,true);c('Effetti residui',actor.effects.length,n===86?1:0);break;
    case 87:fields(e,'dr.value','cold');c('Ritorsione e durata',[state(e).damageType,e.duration.value],['fire',600]);break;
    case 88:c('Durata della lama',e.duration.value,600);fields(e,'light.bright',10);linked();break;
    case 89:c('Velocità di volo',idChange(t,'movement.fly'),'60');linked();break;
    case 91:fields(item.effects[0],'movement.walk',0);fields(item.effects[0],'movement.fly',10);fields(item.effects[0],'save.con',1);break;
    case 93:c('Attacco e salto a livello 11',[countRolls(a),of('roll')[1]?.[1]?.formula],[2,'2d8 + 4']);break;
    case 94:c('Forma scelta',state(e).choice,'beast');fields(e,'darkvision',120);break;
    case 97:await ex.expandedEffectTurnStart({document:t});c('PF temporanei al turno',v.system.attributes.hp.temp,4);v.system.attributes.hp.temp=8;await ex.expandedEffectTurnStart({document:t});c('PF superiori conservati',v.system.attributes.hp.temp,8);break;
    case 98:case 100:{
      w.activity={actionType:'mwak'};w.defaultDamageType='slashing';cat.utils.workflowUtils.isAttackType=()=>true;
      const hit=()=>ex.expandedEffectDamageBonuses({document:e,workflow:w});
      await hit();w.hitTargets=new Set([targets[1]]);await hit();c('Un bonus su due colpi a bersagli diversi',of('bonus').map(r=>r[1]),['1d6']);break}
    case 99:case 101:case 128:
      if(n===99)c('TS ripetuto a CD 16',overtime(t)?.includes('saveDC=16'),true);
      if(n===101)c('Stati inclusi',item.effects[0].statuses.slice().sort(),['charmed','incapacitated']);
      if(n===128)c('Acido al 3°',overtime(t)?.includes('damageRoll=6d4'),true);
      w.failedSaves.clear();await a.finish();c('Concentrazione rimossa se tutti resistono',a.concentration.removed,true);break;
    case 103:fields(e,'di.value','fire');fields(e,'dr.value','cold');break;
    case 105:fields(e,'dr.value','physical');fields(e,'dr.bypasses','mgc');break;
    case 106:c('Sacrificio prima della cura',of('roll').map(r=>r[2][0].name),[a.source.name,a.target.name]);c('Cura doppia su tiro 13',heal(a),'26');break;
    case 108:c('Trazione su TS fallito',of('move')[0]?.[2].distance,10);c('Danno annullato se resta lontano',ditem.zero,true);break;
    case 110:c('Dadi base della cura',b.healing.number,3);break;
    case 115:c('TS periodico',overtime(t)?.includes('saveDC=16'),true);c('Solo colpito',of('ActiveEffect').length,1);break;
    case 116:fields(t,'movement.all','*0');c('Solo TS fallito',of('ActiveEffect').length,1);break;
    case 117:case 133:prone();break;
    case 120:c('Danni della lama al 7°',of('Item')[0]?.[1].system.damage.base.custom.formula,'5d8');c('Oggetto gestito',state(e).kind,'generated-item');break;
    case 121:fields(e,'dr.value','radiant');c('Ritorsione',[state(e).formula,state(e).damageType],['2d8','necrotic']);break;
    case 124:c('Danno evocato',[state(e).formula,state(e).damageType],['1d8','cold']);linked();break;
    case 127:c('TS e CD normalizzati',overtime(t)?.includes('saveDC=16'),true);fields(t,'abilities.check','-1d6');break;
    case 129:fields(e,'movement.fly',40);fields(e,'ac.bonus',2);fields(e,'ci.value','poisoned');fields(e,'di.value','fire');fields(e,'di.value','poison');break;
    case 130:case 132:c('Spostamento unico',of('move').map(r=>r[2].distance),[10]);break;
    case 134:c('Ferito sotto il massimo base',w.activity.damage.parts[0].denomination,12);break;
    case 135:c('Danni differiti',overtime(t)?.includes('damageRoll=5d4'),true);break;
    case 136:c('Bersagli e trasporti',[w.targets.size,of('teleport').length],[1,1]);c('Consenso residuo',v.effects.length,0);break;
    case 137:c('Estremi del legame',[state(e).kind,state(t).kind],['bond-source','bond-target']);c('Riferimento alla fonte',state(t).sourceEffectUuid,e.uuid);break;
    case 138:c('Beneficiario escluso dai danni',w.targets.has(a.target),false);c('Dado consumato e formula',[hd.system.hd.spent,heal(a)],[2,'1d8 + 4']);break;
   }
 },manual.includes(n)?'documento':'simulazione');
}

// Verifica indipendente dei dati effettivamente distribuiti e del selettore di CAT.
const cm=json('../cat/dist/main.js.map');
const schema=cm.sourcesContent[cm.sources.findIndex(f=>f.endsWith('/lib/automations.mjs'))];
const match=schema.match(/    getAutomationByIdentifier\(([^\n]*)\) \{([\s\S]*?)\n    \}/);
const lookup=Function('return function('+match[1]+'){'+match[2]+'}')();
const registry={automations:new Map(all.map(a=>[a.d.uuid,a.d]))};
const canonical=effects=>effects.map(e=>({id:e._id,name:e.name,disabled:e.disabled,transfer:e.transfer,
  duration:{...e.duration,expiry:e.duration?.expiry??null},statuses:e.statuses,flags:e.flags,
  changes:e.system?.changes?.map(c=>({...c,value:String(c.value)}))}));
for(const {n,d,item} of all){
 await run(n,'Riconoscimento e distribuzione',c=>{
  const db=packs.get(item._id);
  c('Compendio, dati, flag e attività',comparePack(item).filter(k=>k!=='effects'),[]);
  c('Effetti normalizzati',same(canonical(item.effects),canonical(db.effects)),true);
  c('Scelta di Khuzoe',main.getSupportedAutomation(db)?.uuid,d.uuid);
  c('Scelta di CAT per tipo, regole e sorgente',lookup.call(registry,db.system.identifier,{type:db.type,source:d.source,rules:db.system.source.rules,multiple:true,sourceType:d.sourceType}).map(r=>r.uuid),[d.uuid]);
 },'catalogo');
}
for (const n of [1,48,49,54,55]){
 await run(n,'Effetto passivo o collegato',c=>{
  const a=setup(n);const e=a.item.effects[0];
  if([48,49].includes(n))c('Trasferimento passivo',e.transfer,true);
  else c('Attività collegata',a.activity.effects.some(x=>x._id===e._id),true);
  if(n===1)c('TS e quattro categorie di attacco',['abilities.save','mwak.attack','rwak.attack','msak.attack','rsak.attack'].map(k=>idChange(e,k)),Array(5).fill('1d4'));
  else if(n===48)c('Condizione su danno dimezzato',String(idChange(e,'superSaver.dex')).includes('half'),true);
  else if(n===49)c('Talento affidabile',String(idChange(e,'reliableTalent')),'1');
  else c('Modifica della CA',[e.system.changes[0].type,Number(idChange(e,'ac.bonus'))],['add',n===54?2:5]);
 },'documento');
}
for(const [n,dice] of [[7,'1d6'],[15,'1d8'],[17,'1d10']])await run(n,'Progressione con e senza capacità passiva',async c=>{
 const a=setup(n);
 cat.utils.workflowUtils.isAttackType=()=>true;
 cat.utils.tokenUtils.getCombatData=()=>({inCombat:false});
 cat.utils.combatUtils={isStampedThisTurn:()=>false};
 const fn=reg.find(r=>r.identifier==='giants-might-active').roll[0].macro;
 await fn({document:{parent:a.actor,flags:{}},workflow:a.workflow,token:a.source});
 c('Dado della forma gigante',a.of('bonus')[0]?.[1],dice);
});
for(const n of [26,134])for(const [value,max] of [[37,40],[42,45],[40,40]])await run(n,'PF '+value+'/'+max+' con massimo base 40',async c=>{
 const a=setup(n,{hp:value,effectiveMax:max,count:1});
 if(n===134){await a.prep();c('Facce del dado',a.workflow.activity.damage.parts[0].denomination,value<max?12:8)}
 else{
  a.item.system.uses={max:10,spent:0};
  let field;
  cat.utils.dialogUtils.numberDialog=async(t,p,o)=>{field=o.options.value;return false};
  await a.pass('itemPreItemRoll');
  c('Cura proposta',field,Math.max(1,max-value));c('Riserva dopo rinuncia',a.item.system.uses.spent,0);
 }
});
for(const n of [84,136])await run(n,'Due consensi sullo stesso bersaglio',async c=>{
 const a=setup(n,{count:1});const second={...a.workflow,id:'uso2'};
 await a.prep();await a.pass('itemPreambleComplete',{workflow:second});
 c('Consenso del secondo prima della chiusura',a.expanded.acceptsSpell(second,a.target),true);
 await a.finish();
 c('Consenso del secondo dopo la chiusura del primo',a.expanded.acceptsSpell(second,a.target),true);
 c('Primo chiuso',a.expanded.acceptsSpell(a.workflow,a.target),false);
 a.expanded.clearSpellConsent(second);
 c('Secondo annullato',a.expanded.acceptsSpell(second,a.target),false);
});
for(const n of [98,100,137])await run(n,'Creazione della sola fonte respinta',async c=>{
 const a=setup(n,{count:1});const create=cat.utils.effectUtils.createEffects;
 cat.utils.effectUtils.createEffects=(actor,...rest)=>actor===a.actor?[]:create(actor,...rest);
 await a.finish();c('Effetti sul beneficiario senza fonte',a.victim.effects.length,0);
});
for(const n of [98,100,137])await run(n,'Creazione sul destinatario respinta dopo la fonte',async c=>{
 const a=setup(n,{count:1});const create=cat.utils.effectUtils.createEffects;
 cat.utils.effectUtils.createEffects=(actor,...rest)=>actor===a.victim?[]:create(actor,...rest);
 await a.finish();c('Nessuna fonte rimasta senza destinatario',a.actor.effects.length,0);
 c('Nessun effetto residuo sul destinatario',a.victim.effects.length,0);
});
await run(138,'Secondo Dado Vita respinto dopo il primo addebito',async c=>{
 const a=setup(138,{level:3});
 const die={system:{hd:{max:1,spent:0,denomination:'d8'}},async update(p){this.system.hd.spent=p['system.hd.spent'];return this}};
 const second={system:{hd:{max:1,spent:0,denomination:'d10'}},async update(){return undefined}};
 cat.utils.dialogUtils.selectHitDie=()=>[die,second].map(document=>({document,amount:1}));
 await a.prep();await a.finish();c('Rimborso del primo Dado Vita, nessuna cura',[die.system.hd.spent,second.system.hd.spent,countRolls(a)],[0,0,0]);
});
await run(120,'Fallimento dopo creazione della lama',async c=>{
 const a=setup(120);cat.utils.effectUtils.createEffects=()=>[];let threw=false;
 try{await a.finish()}catch{threw=true}
 c('Errore segnalato',threw,true);c('Oggetti temporanei residui',a.actor.items.filter(i=>i.type==='weapon').length,0);
});
await run(138,'Addebito del Dado Vita rifiutato',async c=>{
 const a=setup(138);const die={system:{hd:{max:1,spent:0,denomination:'d8'}},async update(){return undefined}};
 cat.utils.dialogUtils.selectHitDie=()=>[{document:die,amount:1}];
 await a.prep();await a.finish();c('Dadi spesi',die.system.hd.spent,0);c('Cure lanciate',countRolls(a),0);
});
for(const n of [80,145])for(const manual of [true,false])await run(n,manual?'Danno proposto su carta, applicazione manuale':'Danno automatico confermato',async c=>{
 const a=setup(n,{count:1});let healed=0;
 const hp=a.victim.system.attributes.hp;
 if(!manual)hp.value=0;
 MidiQOL.configSettings=()=>({autoApplyDamage:manual?'noCard':'yesCard'});
 MidiQOL.applyTokenDamage=async(rows,amount)=>{healed+=amount};
 a.workflow.damageList=[{tokenUuid:a.target.uuid,targetUuid:a.target.uuid,actorUuid:a.victim.uuid,isHit:true,newHP:0,oldHP:22,hpDamage:22,damageDetail:[{type:'necrotic',value:22}]}];
 const apply=manual && preview(a);
 if(n===80){await a.finish();c('Stato morto applicato',a.victim.statuses.has('dead'),!manual)}
 else{const {healVampiricTouch}=await import('../../scripts/special-spells-2014.mjs');await healVampiricTouch(a.workflow);c('Cura forzata',healed,manual?0:11)}
 if(manual){
  await apply();
  c('Doppia conferma della carta', n===80?a.victim.statuses.has('dead'):healed,n===80?true:11);
 }
});
for(const n of [82,109,118])await run(n,'Interruzione alla prima attività secondaria',async c=>{
 const a=setup(n,{abortRoll:true});await a.finish();c('Attività lanciate prima dello stop',countRolls(a),1);
});
await run(76,'Rinuncia al tipo di danno',async c=>{const a=setup(76,{cancel:true});await a.prep();c('Lancio fermato',a.workflow.aborted,true)});
await run(59,'Entrata, protezione e uscita',async c=>{
 const a=setup(59);const s=await import('../../scripts/spells-2014.mjs');
 const updates={system:{changes:[{key:'system.attributes.hp.tempmax',value:'-8'},{key:'system.attributes.hp.tempmax',value:'5'}]}};
 s.suppressAuraLifeHpMaxReduction({effect:{},updates});const [e]=await a.create(a.victim,'ActiveEffect',[updates]);
 c('Variazioni sotto aura',e.system.changes.map(x=>x.value),['0','5']);
 await s.restoreAuraLifeHpMaxReductions({actor:a.victim});c('Uscita',e.system.changes.map(x=>x.value),['-8','5']);
});
await run(59,'Cambio del campo durante la protezione',async c=>{
 const a=setup(59);const s=await import('../../scripts/spells-2014.mjs');
 const updates={system:{changes:[{key:'system.attributes.hp.tempmax',value:'-8'}]}};
 s.suppressAuraLifeHpMaxReduction({effect:{},updates});const [e]=await a.create(a.victim,'ActiveEffect',[updates]);
 const next={system:{changes:[{key:'system.attributes.ac.bonus',value:'2'}]}};
 s.suppressAuraLifeHpMaxReduction({effect:e,updates:next});await e.update(next);
 await s.restoreAuraLifeHpMaxReductions({actor:a.victim});c('CA in posizione riutilizzata',idChange(e,'ac.bonus'),'2');
});
for(const [n,count] of [[153,3],[158,2]])for(const abortRoll of [false,true])await run(n,abortRoll?'Multiattacco interrotto':'Sequenza completa',async c=>{
 const attack=setup(n+1).item;const a=setup(n,{count:1,abortRoll});attack.actor=a.actor;a.actor.items.push(attack);
 globalThis.game.user.targets=new Set();await a.finish();c('Attacchi avviati',countRolls(a),abortRoll?1:count);
});
await run(162,'Due TS con un solo fallimento',async c=>{
 const a=setup(162);await a.finish();c('Effetti sul primo e sul secondo',a.targets.map(t=>t.actor.effects.length),[1,0]);
});
await run(163,'Carisma e paura con e senza armatura',async c=>{
 const a=setup(163);a.actor.system.abilities.cha={mod:4};cat.utils.rollUtils={addToRoll:(_,v)=>v};
 const [bonus,adv]=a.row.macros[0].save;
 for(const armored of [false,true]){
 if(armored)a.actor.items.push({type:'equipment',system:{equipped:true,type:{value:'heavy'}}});
 const options={subject:{name:'Paura'}};adv.macro({...a.context,options});
 c('Vantaggio con armatura '+armored,!!options.advantage,!armored);
 c('Bonus con armatura '+armored,await bonus.macro({...a.context,roll:{}})??0,armored?0:'4');
 }
});

const resources=await import('../../scripts/resource-transactions.mjs');
for(const n of [154,159])for(const manual of [true,false])await run(n,manual?'Solo anteprima dei danni':'Colpo con danni confermati',async c=>{
 const a=setup(n,{count:1});
 game.khuzoeAuras={getAuraSources:()=>[{token:a.source,aura:{id:'prova'}}],getEligibleTargets:()=>[a.source]};
 MidiQOL.configSettings=()=>({autoApplyDamage:manual?'noCard':'yesCard'});
 a.workflow.damageList=[{oldHP:22,newHP:15,hpDamage:7,actorUuid:a.victim.uuid,tokenUuid:a.target.uuid,isHit:true,damageDetail:[{type:'radiant',value:7}]}];
 const apply=manual && preview(a);
 if(!manual)a.victim.system.attributes.hp.value=15;
 await a.finish();
 if(n===154)c('Formula di cura avviata',heal(a)??null,manual?null:'7');
 else c('PF temporanei del beneficiario',a.actor.system.attributes.hp.temp,manual?0:7);
 if(manual){
  await apply();
  c('Conferma unica anche con un doppio clic',n===154?[heal(a),countRolls(a)]:a.actor.system.attributes.hp.temp,n===154?['7',1]:7);
 }
 delete game.khuzoeAuras;
});
for(const n of [160,161])await run(n,'Secondo colpo e doppia notifica',async c=>{
 const a=setup(n,{count:1});let saves=0;
 a.victim.rollSavingThrow=async()=>{saves++;return [{total:11}]};
 game.user.active=true;game.users=[game.user];game.users.activeGM=game.user;
 await a.finish();await a.finish();c('TS sul medesimo messaggio',saves,0);
 a.workflow.id=a.workflow.itemCardUuid='ChatMessage.2';await a.finish();
 c('TS dopo due colpi',saves,1);c('Stato del bersaglio',a.victim.effects[0]?.statuses,['stunned']);
});
await run(151,'Modello di evocazione assente e poi disponibile',async c=>{
 const a=setup(151);game.actors=[];cat.lib={constants:{summons:{}}};
 await a.pass('itemPreItemRoll');c('Interruzione senza modello',a.workflow.aborted,true);
 a.workflow.aborted=false;a.victim.items.push(at(155).item);game.actors=[a.victim];await a.pass('itemPreItemRoll');
 c('Modello risolto',a.workflow.khuzoeSpiritSourceUuid===a.victim.uuid,true);delete cat.lib;
});
for(const fail of [false,true])await run(164,fail?'Errore al cambio del bersaglio':'Scambio con un alleato adiacente',async c=>{
 const a=setup(164);const [attacker,ally]=a.targets;
 ally.disposition=a.source.disposition;
 const w={actor:attacker.actor,activity:{attack:{}},token:attacker,targets:new Set([a.source])};
 cat.utils.actorUtils.hasUsedReaction=()=>false;
 cat.utils.tokenUtils.getDistance=()=>5;
 let net=0;MidiQOL.setReactionUsed=()=>net++;MidiQOL.removeReactionUsed=()=>net--;
 let writes=0;cat.utils.documentUtils.updateEmbeddedDocuments=async(scene,k,changes)=>{
  writes++;for(const p of changes)Object.assign(scene.tokens.find(t=>t.id===p._id),p)
 };
 if(fail)cat.utils.workflowUtils.updateTargets=()=>{throw Error('interruzione simulata')};
 try{await a.pass('sceneAttackRollConfig',{workflow:w})}catch(e){if(!fail||e.message!=='interruzione simulata')throw e}
 c('Aggiornamenti di scena',writes,fail?2:1);c('Bersaglio finale',w.targets.has(ally),!fail);c('Coordinate',[a.source.x,ally.x],fail?[0,600]:[600,0]);c('Reazioni spese',net,fail?0:1);
});
await run(170,'Rigenerazione a zero, ferito e a massimo effettivo',async c=>{
 const {guardianRegeneration}=await import('../../scripts/campaign-features.mjs');
 const a=setup(170);let rolls=[];
 for(const value of [0,42,45]){Object.assign(a.actor.system.attributes.hp,{max:40,tempmax:5,effectiveMax:45,value});await guardianRegeneration({document:a.item,token:a.source});rolls.push(countRolls(a))}
 c('Cure cumulative',rolls,[0,1,1]);c('Valore',heal(a),'10');
});
for(const reject of [true,false])await run(39,reject?'Addebito del Campo respinto':'Campo difensivo ripetuto con la stessa richiesta',async c=>{
 const a=setup(39);const {executeArmorerCommand}=await import('../../scripts/armorer.mjs');
 a.actor.classes={artificer:{system:{levels:8}}};a.actor.system.attributes.prof=3;a.item.system.uses={max:3,spent:0};
 if(reject)a.item.update=async()=>undefined;
 const cast=()=>executeArmorerCommand({actorUuid:a.actor.uuid,action:'field',id:'campo1'});
 await cast();await cast();c('Usi spesi e PF temporanei',[a.item.system.uses.spent,a.actor.system.attributes.hp.temp],reject?[0,0]:[1,8]);
});
for(const reject of [true,false])await run(26,reject?'Addebito riserva respinto':'Cura annullata dopo il pagamento',async c=>{
 const a=setup(26,{count:1,abortRoll:!reject});
 a.item.system.uses={max:10,spent:3};
 if(reject)a.item.update=async()=>undefined;
 cat.utils.dialogUtils.numberDialog=async()=>3;
 await a.pass('itemPreItemRoll');await a.finish();
 c('Saldo dopo risoluzione',a.item.system.uses.spent,3);c('Tiri di cura',countRolls(a),reject?0:1);
});
for (const [mode, status] of [["layPoison","poisoned"],["layDisease","diseased"]]) {
 for (const denied of [false,true]) await run(26, status + (denied?" · cancellazione rifiutata":" · condizione rimossa"), async c=>{
  const {PALADIN_ACTIVITY_IDS}=await import("../../scripts/paladin.mjs");
  const a=setup(26,{count:1});
  a.item.system.uses={max:10,spent:3};
  a.workflow.activity=a.item.system.activities.get(PALADIN_ACTIVITY_IDS[mode]);
  const [effect]=await a.create(a.victim,"ActiveEffect",[{statuses:[status]}]);
  if(denied)cat.utils.documentUtils.deleteDocument=async doc=>doc;
  await a.pass("itemPreItemRoll"); await a.finish(); await a.finish();
  c("Effetto presente",a.victim.effects.includes(effect),denied);
  c("Punti già spesi",a.item.system.uses.spent,denied?3:8);
 });
}
await run(0,'Pagamento rifiutato, rimborso dell’uso di un oggetto',async c=>{
 const a=setup(5);a.item.system.uses={max:5,spent:2};
 const update=a.item.update;a.item.update=async()=>undefined;
 const receipt=await resources.reserveResources(a.actor,{item:a.item});a.item.update=update;
 await resources.refundResources(receipt);
 c('Utilizzi già spesi dopo il rimborso',a.item.system.uses.spent,2);
},'servizio');
await run(0,'Dadi senza regola, bersagli misti e cure',async c=>{
 const {configureMidiRolls,midiMapRandomFace,validateMidiRollConfig}=await import('../../scripts/midi-roll-config.mjs');
 const a=setup(160);CONFIG.DND5E.healingTypes={healing:{}};
 const sample=type=>{
 const root={options:{type}};const die={_root:root,faces:6};root.dice=[die];
 configureMidiRolls([root],{subject:a.activity,workflow:{targets:new Set(a.targets)}},'damage');
 return midiMapRandomFace.call(die,()=>4,0.2)};
 c('Dado senza configurazione',sample('fire'),4);
 a.victim.flags[mod]={midiRollConfig:{incomingDamageLowChance:100}};
 c('Bersagli con regole diverse',sample('fire'),4);
 a.targets[1].actor.flags[mod]=a.victim.flags[mod];c('Regole uguali',sample('fire'),1);
 c('Cura esclusa dalla riduzione in entrata',sample('healing'),4);
 let rejected=false;try{validateMidiRollConfig({activities:{x:{damageMaxChance:140}}})}catch{rejected=true}
 c('Regola fuori intervallo respinta',rejected,true);
},'servizio');

for(const n of [2,3])await run(n,'Seconda fonte di PF temporanei e nuovo colpo',async c=>{
 const a=setup(n,{level:2});a.actor.system.attributes.hp.temp=10;await a.finish();
 const e=a.actor.effects[0];const handler=reg.find(m=>m.identifier==='armor-of-agathys-armor'&&m.rules===a.row.d.rules).roll[0].macro;
 const hit=async type=>handler({document:e,sourceToken:a.source,workflow:{hitTargets:new Set([a.source]),activity:{actionType:type},token:a.target}});
 await hit('rwak');c('Ritorsioni a distanza',countRolls(a),0);await hit('mwak');c('Primo colpo in mischia',countRolls(a),1);
 a.actor.flags[mod]={temporaryHPSource:'altro'};a.actor.system.attributes.hp.temp=7;
 await hit('mwak');c('Ritorsioni complessive con origine cambiata',countRolls(a),n===2?1:2);
});
await run(129,'Piani superiori senza seconda scelta',async c=>{
 const a=setup(129);
 a.workflow.activity=a.item.system.activities.get(a.item.flags[mod].activityIdentifiers.tashasOtherworldlyGuiseUpper);
 cat.utils.dialogUtils.buttonDialog=()=>{throw Error("Forma già scelta");};
 await a.prep();await a.finish();
 const effect=a.actor.effects[0];
 c('Forma scelta',state(effect).choice,'upper');
 c('Immunità ai danni e alle condizioni',[has(effect,'di.value','radiant'),has(effect,'di.value','necrotic'),has(effect,'ci.value','charmed')],[true,true,true]);
});
for(const count of [0,1,2])await run(4,'Selezione di '+count+' bersagli',async c=>{
 const a=setup(4,{count});c('Blocco',!!await a.pass('itemPreItemRoll'),count===0);
 if(count)a.workflow.targets.add({...a.target,id:"linked",uuid:"Token.linked"});
 await a.finish();c('Una ispirazione per destinatario distinto',a.of('ActiveEffect').length,count);
});
await run(46,'Tre azioni bonus indipendenti',async c=>{
 const a=setup(46);c('Attività',a.row.acts.map(x=>x.name.split(': ').pop()),['Dash','Disengage','Hide']);c('Costo azione',a.row.acts.map(x=>x.activation.type),['bonus','bonus','bonus']);
},'documento');
for(const n of [1,54,55])await run(n,'Applicazione delle variazioni su campo Foundry',async c=>{
 const {StringField,NumberField}=await import('../../../../../App/resources/app/common/data/fields.mjs');
 const core=read('../../../App/resources/app/client/documents/active-effect.mjs');
 const s=core.slice(core.indexOf('  static applyChangeField('));
 const apply=Function('return ({'+s.slice(0,s.indexOf('\n  }')+4).trim().replace(/^static /,'')+'}).applyChangeField')();
 const a=setup(n);foundry.dice={Roll:{defaultImplementation:{replaceFormulaData:x=>x}}};const target={system:{attributes:{ac:{bonus:1}},bonuses:{}},getFieldForProperty:()=>n===1?new StringField():new NumberField()};
 for(const change of a.item.effects[0].system.changes){
   if(n===1)foundry.utils.setProperty(target,change.key,'');
   apply(target,change);
 }
 if(n===1)c('Formula su tiro e TS',[target.system.bonuses.mwak.attack,target.system.bonuses.abilities.save].map(v=>v.trim()),['1d4','1d4']);
 else c('Bonus iniziale +1 e incantesimo',target.system.attributes.ac.bonus,n===54?3:6);
});
const summon=await import('../../scripts/summon-profiles.mjs');
for(let n=172;n<=177;n++)await run(n,'Aggiornamento e annullamento della sostituzione',async c=>{
 const a=setup(n), raw=structuredClone(a.row.item);
 const def=summon.summonDefinition(a.item);
 raw.flags[mod]={summonConfig:{image:'scelta.webp'}};raw.name='Scelta personale';raw.img='scelta.webp';raw.system.uses={max:'3',spent:1};raw.actor=a.actor;
 const update=structuredClone(a.row.item);
 summon.prepareSummonUpdate(raw,update);
 c('Conservazione nome, immagine e uso',[update.name,update.img,update.system.uses.spent],['Scelta personale','scelta.webp',1]);
 c('Associazione conservata',update.flags[mod]?.summonConfig?.image,'scelta.webp');
 a.item.system.identifier='vecchio';let caught=false;
 try{await summon.applySummonAlias(a.item,def,async()=>{throw Error('annullamento')})}catch(e){caught=e.message==='annullamento'}
 c('Ripristino dopo errore',[caught,a.item.system.identifier],[true,'vecchio']);
 if(n===177)c('Limiti del gruppo a tre livelli',[4,6,8].map(l=>summon.woodlandMaximum(l,8)),[8,16,24]);
});
await run(172,'Mending con massimo modificato',async c=>{
 const a=setup(172,{count:1,hp:42,effectiveMax:45});
 const hp=a.victim.system.attributes.hp;hp.tempmax=5;a.victim.flags[mod]={campaignSummon:{key:'cannon'}};
 const src=read('scripts/campaign-summons.mjs');const text=src.slice(src.indexOf('async function finishSummonDamage('),src.indexOf('async function finishCombatUpdate('));
 const {effectiveMaximum}=await import('../../scripts/automation-runtime.mjs');
 const fn=Function('effectiveMaximum','values','summonState','Roll','ChatMessage','updateDocumentSafely','return ('+text.trim()+')')(effectiveMaximum,summon.values,summon.summonState,class {async evaluate(){return {total:5,toMessage(){}}}},{getSpeaker(){}},(d,u)=>d.update(u));
 const mend=()=>fn({item:{system:{identifier:'mending'}},targets:new Set([a.target])});
 await mend();c('Da 42 su 45 dopo una riparazione da 5',hp.value,45);
 hp.tempmax=0;hp.effectiveMax=40;hp.value=37;await mend();c('Controllo con massimo ordinario',hp.value,40);
});

const dnd=read('../../systems/dnd5e/dnd5e.mjs');
function method(source,header,start=0){
 const i=source.indexOf('  '+header,start);if(i<0)throw Error('Metodo mancante '+header);
 return source.slice(i,source.indexOf('\n  }',i)+4);
}
const scaling=Function('Scaling','return ({'+method(dnd,'_automaticFormula(increase=0)')+','+method(dnd,'scaledFormula(increase)')+'})')(class {});
for(const [n,expected] of [[72,'5d6'],[90,'4d8'],[95,'6d6'],[111,'3d6'],[114,'9d6'],[125,'4d10']]){
 await run(n,'Scaling installato con due incrementi',async c=>{
 const a=setup(n);const p=a.activity.damage.parts[0];
 c('Formula calcolata',scaling.scaledFormula.call({...p,_automaticFormula:scaling._automaticFormula},2),expected);
 });
}
await run(48,'TS su Destrezza con e senza dimezzamento',async c=>{
 const a=setup(48);const expr=idChange(a.item.effects[0],'superSaver.dex');
 if(expr!=="activity.damage.onSave === 'half'")throw Error('Condizione cambiata');
 const predicate=Function('activity','return '+expr);
 const raw=read('../midi-qol/midi-qol.js').match(/const saveMultiplier = hasSaved \? superSaver[^;]+;/)[0];
 const mul=Function('superSaver','hasSaved','defaultSaveMultiplier','semiSuperSaver',raw+'return saveMultiplier');
 for(const onSave of ['half','none']){
  const enabled=predicate({damage:{onSave}});
  c('Moltiplicatori successo e fallimento con '+onSave,[true,false].map(s=>mul(enabled,s,onSave==='half'?.5:0,false)),onSave==='half'?[0,.5]:[0,1]);
 }
});
await run(49,'Soglia di Talento Affidabile',c=>{
 const a=setup(49);const key=a.item.effects[0].system.changes[0];
 const start=dnd.indexOf('  configureModifiers() {',dnd.indexOf('config.options.reliableTalent ??='));
 const fn=Function('return ({'+method(dnd,'configureModifiers()',start)+'})')().configureModifiers;
 for(const proficient of [true,false]){
 let minimum;
 fn.call({validD20Roll:true,options:{advantageMode:0,reliableTalent:proficient&&Boolean(Number(key.value))},d20:{applyAdvantage(){},applyFlag(){},applyRange:r=>{minimum=r.minimum}},resetFormula(){}});
 c('Minimo con competenza '+proficient,minimum??null,proficient?10:null);
 }
});
await run(91,'Forma gassosa su scheda simulata',async c=>{
 const {NumberField}=await import('../../../../../App/resources/app/common/data/fields.mjs');
 const core=read('../../../App/resources/app/client/documents/active-effect.mjs');
 const apply=Function('return ({'+method(core,'static applyChangeField(').replace('static ','')+'}).applyChangeField')();
 const a=setup(91);const movement={walk:30,fly:0,climb:20,swim:15};const target={system:{attributes:{movement}},getFieldForProperty:()=>new NumberField()};
 for(const change of a.item.effects[0].system.changes.filter(x=>x.key.startsWith('system.attributes.movement.')))apply(target,change);
 c('Terra, volo, scalata e nuoto',[movement.walk,movement.fly,movement.climb,movement.swim],[0,10,0,0]);
});
for(const n of [150,155])await run(n,'Aura su token, seconda sincronizzazione e rimozione',async c=>{
 const a=setup(n);let list=[],writes=0;
 const {ensureHomebrewNpcAuras}=await import('../../scripts/homebrew-npcs.mjs');
 game.khuzoeAuras={getEligibleTargets:()=>[],getAuraSources:()=>[],getAura:(t,id)=>list.find(e=>e.id===id),getAuras:()=>list,setAuras:(t,rows)=>{list=rows;writes++}};
 const sync=()=>ensureHomebrewNpcAuras(a.source);
 await sync();await sync();c('Aure e scritture',[list.length,writes],[1,1]);
 c('Formula e frequenza',[list[0]?.actions[0]?.formula,list[0]?.triggers.map(r=>r.event)],['1d6',['turnStart','turnEnd']]);
 a.actor.items=[];await sync();c('Aure dopo rimozione',list.length,0);delete game.khuzoeAuras;
});

const traces=[];
for(let n=62;n<=139;n++){
 const a=setup(n,{race:n===68?'plant':'humanoid',count:2});const w=a.workflow;
 const ditem={};w.damageRolls[0].reroll=async o=>({total:o.maximize?64:13});
 await a.prep();
 for(const key of ['itemDamageRoll','itemDamageRollBonuses','itemDamage']){
  const start=a.log.length;
  await a.pass(key,{ditem});
  traces.push({n,key,called:usePass(n,key),effects:a.log.slice(start).map(([k])=>k),
    state:[w.damageRolls[0]?.total,w.damageRolls[0]?.options?.type,w.defaultDamageType,!!ditem.zero]});
 }
}
saveJSON('tracce.json',traces);
await run(68,'Ricalcolo massimo contro una pianta',c=>{
 c('Danno ricalcolato',traces.find(t=>t.n===68&&t.key==='itemDamageRoll').state[0],64);
});

await run(18,'Cura in forma animale con slot mantenuto',async c=>{
 const a=setup(18);a.actor.isPolymorphed=true;a.actor.flags={dnd5e:{transformOptions:{keep:['spells']}},[mod]:{wildShape:{active:true}}};
 a.actor.system.spells={spell2:{value:1,max:2}};foundry.applications={api:{DialogV2:{prompt:()=> 'spell2'}}};
 globalThis.ChatMessage={getSpeaker:()=>({}),create:()=>{}};
 const [pre,post]=reg.find(m=>m.identifier==='combat-wild-shape-healing').roll;
 await pre.macro(a.context);await post.macro(a.context);await post.macro(a.context);
 c('Slot, formula, cure totali',[a.actor.system.spells.spell2.value,heal(a),countRolls(a)],[0,'2d8',1]);
});
await run(160,'Multiattacco aggiunto sulla scheda di El’Athel',async c=>{
 const ranged=setup(161).item;const a=setup(160,{count:1});
 const {ensureHomebrewNpcHelpers}=await import('../../scripts/homebrew-npcs.mjs');
 const helper={...a.item,name:'Multiattack',type:'feat',system:{identifier:'multiattack'},flags:{}};a.actor.items.push(helper,ranged);
 await ensureHomebrewNpcHelpers(a.actor);await ensureHomebrewNpcHelpers(a.actor);
 c('Collegamenti aggiunti',helper.flags.cat?.macros?.roll?.length,1);
 const fn=reg.find(m=>m.identifier==='multiattack').roll[0].macro;
 const w={...a.workflow,activity:{type:'utility'}};
 await fn({document:helper,workflow:w});c('Colpi richiesti',countRolls(a),3);
});
for(const manual of [true,false])await run(58,manual?'Guardiano e danni in anteprima':'Guardiano e limite di 60',async c=>{
 const a=setup(58,{count:1});const {triggerGuardianOfFaith}=await import('../../scripts/spells-2014.mjs');
 a.actor.flags[mod]={guardianFaith:{spellUuid:a.item.uuid,saveDC:16,damage:40}};
 MidiQOL.configSettings=()=>({autoApplyDamage:manual?'noCard':'yesCard'});
 let apply;let deleted=0;cat.lib={constants:{summons:{getSummonData:()=>({}),deleteSummon:()=>deleted++}}};
 cat.utils.workflowUtils.syntheticActivityDataRoll=async()=>{
  if(!manual)a.victim.system.attributes.hp.value=2;
  const result={damageList:[{tokenUuid:a.target.uuid,isHit:true,hpDamage:20,newHP:2,damageDetail:[{type:'radiant',value:20}]}]};
  if(manual)apply=preview(a,result);
  return result;
 };
 await triggerGuardianOfFaith({document:a.actor,token:a.target});
 c('Contatore e rimozioni',[a.actor.flags[mod].guardianFaith.damage,deleted],manual?[40,0]:[60,1]);
 if(manual){
  await apply();
  c('Limite dopo il doppio clic',[a.actor.flags[mod].guardianFaith.damage,deleted],[60,1]);
 }
 delete cat.lib;
});

await run(46,'Tracciamento delle azioni bonus con Midi installato',async c=>{
 const a=setup(46);const midi=read('../midi-qol/midi-qol.js');
 const activation=midi.match(/get effectiveActivationType\(\) \{\s+return this\.activation\?\.type;\s+\}/)[0];
 const getter=Object.getOwnPropertyDescriptor(Function('return ({'+activation+'})')(),'effectiveActivationType').get;
 const predicate=midi.match(/workflow.itemUsesBonusAction = \["bonus"\].*?;/)[0];
 const check=Function('workflow',predicate+'return workflow.itemUsesBonusAction;');
 const code=midi.match(/async function setBonusActionUsed\(actor\) \{[\s\S]*?\n\}/)[0];
 let recorded;
 const setUsed=Function('debugEnabled','configSettings','MODULE_ID','getStaticID','getBonusActionEffect','asyncHooksCall2','ActiveEffect','asyncHooksCallAll','return ('+code+')')(
  0,{enforceBonusActions:'all'},'midi-qol',id=>id,()=>({updateSource(p){Object.assign(this,p)}}),()=>true,
  {implementation:{create(e){recorded=e['system.changes'].find(x=>x.key.endsWith('bonusActionsUsed')).value}}},()=>{});
 a.actor.effects=new Map();
 for(const act of a.item.system.activities.values()){
  recorded=null;
  if(check.call({effectiveActivationType:getter.call(act)},{}))await setUsed(a.actor);
  c(act.name+' da zero azioni spese',recorded,'1');
 }
});

const {verificaAid}=await import('./aid.mjs');await verificaAid(run, at(56).macros[0].roll.find(t=>t.pass==="itemRollFinished").macro);
const coverage=json(output("coverage.json"));
const catalog=all.map(({item,n,d,macros,acts})=>{
 const checks=tests.filter(test=>test.n===n);
 const row=coverage[n-1];
 const focused=checks.filter(check=>!["guardia","catalogo"].includes(check.kind));
 if(!row.next?.trim()||!row.summary?.trim()||(!focused.length&&!row.assertions?.length))throw Error("Copertura assente "+d.identifier);
 const events=macros.flatMap(m=>Object.entries(m).flatMap(([group,triggers])=>Array.isArray(triggers)
   ?triggers.map(t=>({group,pass:t.pass??group,priority:t.priority})):[]));
 const activity=acts.map(a=>({id:a._id,name:a.name,internal:Boolean(a.midiProperties?.automationOnly||a.flags?.cat?.hidden||item.flags?.dnd5e?.riders?.activity?.includes(a._id))}));
 const dependencies=new Set();
 function collect(data){
  if(!data||typeof data!=="object")return;
  for(const refs of Object.values(data.flags?.cat?.macros??{}))for(const ref of refs){
   if(ref.identifier!==d.identifier)dependencies.add(ref.rules+":"+ref.identifier);
  }
  for(const [key,value] of Object.entries(data))if(key!=="flags")collect(value);
 }
 collect(item);
 return {n,id:item._id,name:item.name,identifier:d.identifier,type:d.type,rules:d.rules,dataVersion:d.version,
  summary:row.summary,scene:row.next,events,activity,dependencies:[...dependencies],suite:row.suite,
  assertions:row.assertions?.length,scenarios:checks.map(t=>t.title),ok:checks.every(t=>t.ok)};
});
// Check every catalog entry. The engine/legacy comparison below covers the
// 15 step rules. Native effects and passive features have no macro to invoke.
const catalogStatus=engineApi.status();
if(catalogStatus.length!==all.length)throw Error("Catalogo incompleto");
for(const row of catalogStatus){
 const matches=all.filter(a=>a.d.identifier===row.identifier&&a.d.type===row.type&&a.d.rules===row.rules);
 // Scenarios 120 and 164 explicitly throw once to verify rollback.
 const injected=!legacy&&[120,164].includes(matches[0]?.n)?1:0;
 if(matches.length!==1||!row.registered||row.errors!==injected||(legacy?row.executions:row.legacy))
   throw Error("Registrazione o percorso non valido · "+JSON.stringify(row));
}
const routes=catalogStatus.filter(row=>row.mode==="steps");
for(const route of routes){
 const entries=all.filter(a=>a.d.identifier===route.identifier&&a.d.type===route.type&&a.d.rules===route.rules);
 if(entries.length!==1||entries[0].macros.length!==1||!route.registered||route.errors
   ||(legacy ? route.executions!==0||!route.legacy : !route.executions||route.legacy!==0)){
  throw Error("Percorso non verificato · "+JSON.stringify(route));
 }
}
saveJSON("motore.json",routes);
saveJSON("catalogo.json",catalog);
saveJSON('prove.json',{tests,errors});
const failed=tests.filter(t=>!t.ok);
console.log('Scenari',tests.length,'difformi',failed.length,'errori di esecuzione',errors.length);
for(const t of failed)console.log(t.n,t.title,t.results.filter(x=>!x.ok).map(x=>[x.what,x.got,x.expected]));
if(errors.length)process.exitCode=2;else if(failed.length)process.exitCode=1;
