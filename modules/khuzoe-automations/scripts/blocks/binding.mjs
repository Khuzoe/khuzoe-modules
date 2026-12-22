// Portable contract for a single owned NPC item. Wiki, service and game validate
// the same program. Only the adapter supplies targets, rolls and live inputs.
import {compose} from './compose.mjs';

export const SDK='0.56.2';
export const PROGRAM_PATH='flags.khuzoe-automations.program';
const turn=new Set(['turn.start','turn.end']);
const attacks=new Set(['attack.hit','attack.critical','attack.miss','attack.complete','attack.after']);
const saves=new Set(['save.failed','save.success']);
const casts=new Set(['spell.cast','spell.finish','spell.resolve','cast.finish']);
const activation=new Set(['use','activity.use','action.use','action.activate','feature.use']);
const events=new Set([...turn,...attacks,...saves,...casts,...activation,'damage.applied','heal.after']);
const facts=new Set('level dc abilityMod talents hit critical damage healing amount range proficiency casterLevel str dex con int wis cha online hp maxHp tempHp missingHp uses maxUses targetCount'.split(' '));
const signatures={
  'activity.select':['id'],
  'activity.use':['consume','consume targets','consumeResources consumeUsage spellSlot'],
  'attack.roll':['mode spell'],
  'counter.streak':['family threshold hit'],
  'dice.roll':['formula','formula label','formula bonus','count sides','count sides bonus','count sides label','count sides type critical','number faces label'],
  'damage.apply':['amount type','formula type','amount type recipient','formula type recipient','amount type magic multiplier'],
  'hp.give':['amount type','amount type self'],
  'hp.current':[''],
  'hp.apply':['amount type'],
  'hp.restore':['amount type','amount at type'],
  'hp.grant':['formula type','formula self type'],
  'hp.heal':['amount fast'],
  'hp.temporary':['amount','amount target','count sides bonus'],
  'condition.apply':['status','condition','status seconds expiry'],
  'effect.self':['changes seconds suffix'],
  'effect.apply':['changes seconds concentration recipients','changes seconds concentration recipients statuses','changes seconds recipients statuses',
    'recipients seconds statuses','changes seconds recipients','changes seconds recipients expiry','changes seconds concentration recipients expiry statuses',
    'changes seconds label','changes seconds concentration label','changes seconds concentration','changes seconds','changes seconds label statuses',
    'changes seconds concentration recipients expiry','changes seconds concentration label expiry','changes seconds expiry','changes seconds recipients expiry statuses',
    'seconds label','seconds label concentration','seconds statuses','seconds label statuses','seconds label concentration statuses','seconds concentration statuses',
    'seconds label expiry statuses','seconds expiry statuses','seconds label expiry','seconds label concentration expiry statuses',
    'seconds label suffix expiry','seconds suffix statuses expiry','seconds label suffix concentration statuses','seconds label suffix statuses','changes seconds suffix expiry'],
  'effect.add':['expiry seconds statuses','changes seconds statuses','changes seconds','changes label seconds','changes expiry seconds','expiry label seconds statuses','changes expiry label seconds'],
  'choice.confirm':['','prompt','label text','subject','count','bonus','formula','formula type','previous value','feet voluntary','feet penalty'],
  'choice.pick':['options','options labels','options prompt','options labels prompt'],
  'choice.index':['label labels','label labels indices'],
  'choice.ability':['prompt'],
  'choice.one':['choices label'],
  'choice.key':['options label'],
  'dice.choose':['sides','label sides'],
  'number.request':['minimum label','minimum start label','minimum maximum suggested'],
  'save.roll':['ability','ability dc','ability dc magic','ability dc disadvantage magic'],
  'save.check':['ability dc','ability magic'],
  'save.setDC':['dc'],
  'resource.info':['pool'],
  'resource.spend':['','amount','amount pool','pool'],
  'resource.pay':['pool amount'],
  'resource.refund':['pool amount'],
  'flow.commit':[''],
  'range.check':['feet'],
  'movement.force':['direction feet'],
  'movement.push':['feet optional','feet range'],
  'movement.slide':['feet toward'],
  'movement.confirm':['feet'],
  'token.push':['feet'],
  'token.within':['feet','feet wallsBlock'],
  'roll.saveDamage':['number faces bonus type dc save half recipients'],
  'roll.health':['formula type','bonus faces number recipients type','bonus faces minimum number recipients type','bonus number recipients type'],
  'target.each':['program','program input','program serial','program input serial'],
  'target.resolve':['group','minimum fallback'],
  'target.distance':['walls','wallsBlock'],
  'target.choose':['allowEmpty multiple prompt','excludePrimary prompt','excludePrimary','prompt skipDeadAndUnconscious'],
  'target.confirm':['prompt'],
  'target.identifiers':[''],
  'target.clear':[''],
  'program.run':['program input']
};
const patterns=new Map(Object.entries(signatures).map(([op,variants])=>[op,new Set(variants.map(s=>s.split(' ').sort().join(',')))]));
// Older snapshots have the same SDK number, but their Foundry adapter
// predates profiles, activity chains, resource payments and new variants.
const originalOps=new Set(('attack.roll counter.streak dice.roll damage.apply hp.give hp.heal hp.temporary condition.apply '+
  'effect.self effect.apply choice.confirm choice.pick number.request save.roll range.check token.within roll.saveDamage '+
  'roll.health target.each target.resolve program.run').split(' '));
const newEffects=new Set(['changes,recipients,seconds,statuses','changes,concentration,expiry,recipients,seconds',
  'changes,concentration,expiry,label,seconds','changes,expiry,recipients,seconds,statuses','expiry,label,seconds',
  'concentration,expiry,label,seconds,statuses']);
const upgrade='Questa proposta richiede il nuovo collegamento NPC. Aggiorna Khuzoe Automations e Wiki Sync, poi sincronizza la scheda.';
function checkOriginal(step){
  if(!patterns.has(step.op))return;
  check(originalOps.has(step.op),upgrade);
  const keys=Object.keys(step.args??{}).sort().join(',');
  if(step.op==='choice.confirm')check(['','prompt','label,text'].includes(keys),upgrade);
  if(step.op==='save.roll')check(['ability,dc','ability,dc,magic'].includes(keys),upgrade);
  if(step.op==='effect.apply')check(!newEffects.has(keys)&&!keys.includes('suffix')&&(step.args.changes||step.args.statuses),upgrade);
}
const changes=new Set('attacks allSaves allChecks ac speed weaponHit weaponDamage meleeDamage trait saveBonus'.split(' '));
const statuses=new Set('blinded charmed deafened frightened grappled incapacitated invisible paralyzed petrified poisoned prone restrained stunned unconscious'.split(' '));
const types=new Set('acid bludgeoning cold fire force lightning necrotic piercing poison psychic radiant slashing thunder'.split(' '));
for(const variants of Object.values(signatures))Object.freeze(variants);
export const bindingCapabilities=Object.freeze({
  signatures:Object.freeze(signatures),events:Object.freeze([...events]),inputs:Object.freeze([...facts]),
  changes:Object.freeze([...changes]),statuses:Object.freeze([...statuses])
});
const attackType=a=>a?.type==='attack';
const list=v=>Array.isArray(v)?v:typeof v?.values==='function'?[...v.values()]:Object.values(v??{});
const has=(x,y)=>Object.hasOwn(x,y);
const check=(ok,message)=>{if(!ok)throw TypeError(message);};
const dynamic=v=>v && typeof v==='object' && (has(v,'$ref')||has(v,'$calc'));
// D&D5e initializes consumption.spellSlot to true even on mundane weapons.
// As on the sheet, it only represents a real slot cost on a spell.
export const consumes=(a,item)=>list(a?.consumption?.targets).length>0||
  (a?.requiresSpellSlot??item?.type==='spell')&&a?.consumption?.spellSlot!==false;
export function sequenceAttack(item,a){
  const data=item?.definition??item?.system;
  const flags=data?.flags?.['khuzoe-automations']??item?.flags?.['khuzoe-automations'];
  const timing=a?.activation?.override===false ? data?.activation?.type??a.activation.type : a?.activation?.type??data?.activation?.type;
  return ['weapon','feat'].includes(item?.type)&&attackType(a)&&(!timing||timing==='action')&&
    !a.hidden&&!a.secret&&!a.private&&!a.isRider&&!['gm','private'].includes(a.visibility)&&
    !item.disabled&&!item.isSuppressed&&!item.areEffectsSuppressed&&data?.equipped!==false&&
    !(data?.attunement==='required'&&!data?.attuned)&&!flags?.manualOnly&&
    !list(flags?.composition?.rules).some(r=>r?.action==='strike')&&
    !a.flags?.cat?.hidden&&!a.midiProperties?.automationOnly&&!a.flags?.['khuzoe-automations']?.payment&&
    !a.flags?.['khuzoe-automations']?.saveOnly&&!a.disabled&&a.canUse!==false&&!consumes(a,item)&&
    Number(a.uses?.max??0)===0&&Number(data?.uses?.max??0)===0&&!data?.ammunition?.id&&
    !list(data?.properties).includes('amm')&&!a.target?.template?.type;
}
const freeUse=a=>has(a,'consume')?
  (has(a,'targets')?a.consume===false:
    a.consume?.resources===false&&a.consume.spellSlot===false&&a.consume.action===false&&Object.keys(a.consume).length===3):
  a.spellSlot===false&&a.consumeUsage===false&&a.consumeResources===false;
function checkStep(step) {
  const {op,args:a={}}=step;
  check(!has(step,'rollback')||op==='resource.pay'&&step.rollback==='resource.refund','Compensazione non supportata.');
  check(has(step,'commit')===(op==='flow.commit')&&op!=='resource.refund','La risorsa può essere rimborsata solo dal motore.');
  if (['guard','return','set'].includes(op))return;
  check(patterns.get(op)?.has(Object.keys(a).sort().join(',')),'Variante non disponibile in Foundry · '+op);
  if(op==='activity.select')check(typeof a.id==='string'&&/^[A-Za-z0-9_-]{1,96}(:[A-Za-z0-9_-]{1,96})?$/.test(a.id)||
    typeof a.id?.$ref==='string','Seleziona un attacco della scheda.');
  if(op==='activity.use'){
    check(freeUse(a),'L’attacco in sequenza deve essere privo di costi.');
    check(!has(a,'targets')||typeof a.targets?.$ref==='string','Usa la selezione corrente per l’attacco.');
  }
  if(op.startsWith('resource.')){
    check(!has(a,'pool')||['self','item'].includes(a.pool),'Si possono usare solo le cariche di questa capacità.');
    check(!has(a,'amount')||dynamic(a.amount)||a.amount>=1,'Consumo non valido.');
  }
  if(op==='effect.apply'||op==='effect.self'||op==='effect.add'){
    check(!has(a,'changes') || Array.isArray(a.changes) && a.changes.every(c=>Array.isArray(c)&&changes.has(c[0])&&
      (c[0]!=='trait'||['dr','di'].includes(c[1]))),'Modifica dell’effetto non supportata da Foundry.');
    const marker=op==='effect.apply'&&!has(a,'changes')&&!has(a,'statuses')&&
      (typeof a.label==='string'&&a.label.trim()||dynamic(a.label));
    check(marker || a.changes?.length || a.statuses?.length || dynamic(a.statuses),'L’effetto non ha cambiamenti o condizioni applicabili.');
  }
  if(has(a,'expiry')){
    const ends=[a.expiry].flat().filter(e=>e!=null);
    check(ends.length<=1&&ends.every(e=>e==='turnEnd'||e==='turnStart'),'Usa una sola scadenza, a inizio o fine turno.');
  }
  if(has(a,'recipient'))check(['self','target','caster','first'].includes(a.recipient),'Destinatario non supportato.');
  if(has(a,'recipients')&&!dynamic(a.recipients))check(['self','targets'].includes(a.recipients?.selection)&&
    (a.recipients.ifEmpty==null||['none','self'].includes(a.recipients.ifEmpty))&&a.recipients.distinct!==false,'Selezione dei destinatari non supportata.');
  if(has(a,'multiplier')&&!dynamic(a.multiplier))check([0,.5,1,2].includes(a.multiplier),'Moltiplicatore del danno non supportato.');
  if(op==='target.resolve'&&has(a,'group'))check(['targets','selected'].includes(a.group),'Selezione non supportata.');
  if(op==='target.each')check(a.serial!==false,'La prova al tavolo richiede bersagli in sequenza.');
  if(op==='counter.streak')check(typeof a.family==='string' && a.family.trim() && Number.isInteger(a.threshold) && a.threshold>=2,'Serie di colpi non valida.');
  if(op==='condition.apply')check(statuses.has(a.status??a.condition)||dynamic(a.status??a.condition),'Condizione non supportata.');
  if(has(a,'statuses')&&!dynamic(a.statuses))check(Array.isArray(a.statuses)&&a.statuses.every(s=>statuses.has(s)||dynamic(s)),'Condizioni non supportate.');
  if(['roll.saveDamage','damage.apply'].includes(op))check(types.has(a.type)||dynamic(a.type),'Tipo di danno non supportato.');
  if(['roll.health','hp.give','hp.grant','hp.restore','hp.apply'].includes(op))check(['healing','temphp','temporary'].includes(a.type)||dynamic(a.type)||op==='hp.apply'&&a.type==='radiant','Tipo di recupero non supportato.');
  if(op==='movement.force')check(['away','toward','push','pull'].includes(a.direction),'Direzione non valida.');
  if(op.startsWith('movement.')||op==='token.push')check(dynamic(a.feet)||a.feet<=120,'Spostamento troppo lungo.');
  if(op==='number.request')check(['minimum','maximum','suggested','start'].every(k=>!has(a,k)||dynamic(a[k])||
    Number.isInteger(a[k])&&a[k]>=0&&a[k]<=10000),'Valore richiesto fuori intervallo.');
  for (const [k,min,max] of [['dc',1,40],['number',op==='roll.health'?0:1,100],['count',1,100],['seconds',1,604800],['feet',0,10000],['amount',0,10000]]) {
    if(has(a,k)&&!dynamic(a[k]))check(Number.isInteger(a[k])&&a[k]>=min&&a[k]<=max,'Valore fuori intervallo · '+k);
  }
  for(const key of ['sides','faces'])if(has(a,key)&&!dynamic(a[key])){
    const options=op==='dice.choose'?a[key]:[a[key]];
    check(Array.isArray(options)&&options.length>0&&options.length<=24&&options.every(d=>[4,6,8,10,12,20,100].includes(d)),'Tipo di dado non valido.');
  }
  if(has(a,'formula')&&!dynamic(a.formula)){
    const m=typeof a.formula==='string'&&a.formula.length<=32&&
      /^([1-9]\d{0,2})(?:d(4|6|8|10|12|20|100))?([+-]\d{1,4})?$/i.exec(a.formula.replace(/\s/g,''));
    check(m&&(!m[2]||Number(m[1])<=100)&&Math.abs(Number(m[3]??0))<=1000,'Formula non supportata al tavolo.');
  }
  if(op==='save.roll'||op==='save.check'||op==='roll.saveDamage') {
    const stat=a.save??a.ability;
    check(dynamic(stat)||['str','dex','con','int','wis','cha'].includes(stat),'Caratteristica del tiro salvezza non valida.');
  }
}
function checkItem(item,activity,ports,on) {
  const data=item?.definition??item?.system;
  const flags=data?.flags?.['khuzoe-automations']??item?.flags?.['khuzoe-automations'];
  check(!flags?.composition?.rules?.length && !Object.keys(flags?.npcRules?.activities??{}).length,
    'Esistono già regole Khuzoe su questa capacità.');
  check(!data?.programManaged && !item?.flags?.cat?.automation?.source && !flags?.sheet && !flags?.compatibility,
    'Questa capacità ha già un profilo Khuzoe.');
  if(turn.has(on))return;
  const a=activity;
  const attack=attackType(a);
  check(!attacks.has(on)&&!ports.has('attack.roll')&&!ports.has('counter.streak') || attack,'Scegli un’attività di attacco.');
  check(!saves.has(on)||a.type==='save','Scegli un’attività con tiro salvezza.');
  if (casts.has(on) && item) check(item.type==='spell'||a.type==='cast','Scegli un incantesimo.');
  const nativeDamage=a.type==='damage'||list(a.damage?.parts).length||
    (attack&&a.damage?.includeBase!==false&&(data?.damage?.base?.number||data?.damage?.base?.custom?.enabled));
  if (ports.has('activity.use'))check(a.type==='utility'&&activation.has(on)&&ports.has('activity.select')&&
    !ports.has('damage.apply')&&!ports.has('roll.saveDamage')&&!ports.has('hp.apply')&&!nativeDamage,
    'Collega la sequenza a un’attività di utilità senza danni aggiuntivi.');
  if(ports.has('resource.spend')||ports.has('resource.pay'))
    check(!consumes(a,item),'L’attività ha già un costo nativo.');
  if (ports.has('damage.apply')||ports.has('roll.saveDamage')||ports.has('hp.apply'))
    check(!nativeDamage,'L’attività infligge già danni. Il programma rischierebbe di applicarli due volte.');
  if (ports.has('save.roll')||ports.has('save.check')||ports.has('roll.saveDamage'))
    check(a.type!=='save','L’attività chiede già un tiro salvezza.');
  if (['hp.give','hp.heal','hp.temporary','roll.health','hp.apply','hp.restore','hp.grant'].some(key=>ports.has(key)))
    check(a.type!=='heal'&&!a.healing?.number&&!a.healing?.custom?.enabled,'L’attività gestisce già il recupero dei PF.');
  if (ports.has('effect.apply')||ports.has('condition.apply')||ports.has('effect.self')||ports.has('effect.add'))
    check(!list(a.effects).length,'L’attività applica già effetti. Controlla la scheda prima di aggiungerne altri.');
}

export function compileBinding(value,activities,{item,revision=2}={}) {
  check(value && Object.keys(value).sort().join(',')==='activity,entry,manifest,sdk,version' &&
    value.version===1 && value.sdk===SDK && value.manifest?.version===1 && typeof value.entry==='string' &&
    typeof value.activity==='string','Versione o formato di collegamento incompatibile.');
  const {entry,activity,manifest}=value;
  check(Array.isArray(manifest.rules)&&manifest.rules.length<=32,'Troppi programmi collegati.');
  const engine=compose(manifest,{allow:[...patterns.keys()]});
  check(new TextEncoder().encode(JSON.stringify(value)).length<=64000,'Programma troppo grande per la scheda.');
  const {on,inputs,ports}=engine.describe(entry);
  if(revision===1)check(on!=='use'&&!inputs.some(k=>/^input\.(hp|maxHp|tempHp|missingHp|uses|maxUses|targetCount)$/.test(k)),upgrade);
  check(events.has(on),'Evento non disponibile per gli NPC in Foundry · '+on);
  for(const path of inputs)check(path.startsWith('input.')&&facts.has(path.slice(6)),'Dato non fornito da Foundry · '+path);
  const scope=new Set(ports);
  check(!scope.has('counter.streak')||[...activation,'attack.complete','attack.after'].includes(on),
    'Per contare i colpi consecutivi la capacità deve vedere anche i mancati.');
  const rules=new Map(engine.manifest.rules.map(r=>[r.id,r]));
  const seen=new Set();
  let budget=256,attacksLeft=8,costs=0;
  function walk(id,each=false) {
    seen.add(id);
    let paying=false;
    for(const step of rules.get(id).steps){
      check(--budget>=0,'Il programma supera il limite di passaggi al tavolo.');
      checkStep(step);
      if(revision===1)checkOriginal(step);
      if(step.op==='activity.use')check(!each&&--attacksLeft>=0,'Usa una sequenza di massimo otto attacchi, una sola volta.');
      if(each)check(!['target.choose','target.clear','activity.select'].includes(step.op),'Non cambiare la selezione durante un ciclo sui bersagli.');
      if(step.op==='resource.pay'||step.op==='resource.spend')check(!each&&++costs===1,'Una sola spesa per attivazione.');
      if(paying)check(['guard','set','return','flow.commit','choice.confirm','choice.pick','choice.index','choice.one','choice.key','choice.ability','number.request','range.check','target.choose','target.confirm'].includes(step.op),
        'Conferma la spesa prima di applicare altri effetti.');
      if(step.rollback)paying=true;
      if(step.commit)paying=false;
      if(step.op==='target.each' || step.op==='program.run'){
        check(!(each && step.op==='target.each'),'Gruppi di bersagli annidati non supportati.');
        walk(step.args.program,each||step.op==='target.each');
      }
    }
  }
  walk(entry);
  check(seen.size===rules.size,'La bozza contiene programmi scollegati.');
  if(turn.has(on)){
    check(activity===''&&!['attack.roll','counter.streak','target.each','target.resolve','roll.saveDamage','target.choose','activity.select','activity.use'].some(op=>scope.has(op)),
      'Questa capacità di turno richiede dati di un attacco o destinatari non disponibili.');
  } else check(/^[A-Za-z0-9_-]{1,96}$/.test(activity),'Scegli l’attività da collegare.');
  const selected=turn.has(on)?null:typeof activities?.get==='function'?activities.get(activity):
    activities&&has(activities,activity)?activities[activity]:undefined;
  check(selected!==undefined&&(!activity||selected&&(!selected._id||selected._id===activity)),'Attività assente o cambiata.');
  checkItem(item,selected,scope,on);
  return engine;
}
export function validateBinding(value,activities,options) {
  compileBinding(value,activities,options);
  return value;
}
