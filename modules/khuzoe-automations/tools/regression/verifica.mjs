// Verifica mirata per l'installazione locale di Khuzoe Automations.
// Eseguire con Node 22 dalla cartella Data. Nessuna connessione al mondo.
// I documenti e le scritture sono simulati. Ogni gruppo gira in un processo nuovo.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const tools = fileURLToPath(new URL('../../tools/', import.meta.url));
const version = JSON.parse(readFileSync(join(tools, '../module.json'), 'utf8')).version;
console.log('Khuzoe Automations ' + version + ' · Verifiche isolate');
import {writeFileSync} from "node:fs";
const checks=[];
let passed = 0, failed = 0, errors = 0;

// Riusa soltanto la preparazione e le funzioni di prova già presenti nel modulo.
// Se una nuova release cambia una delle fixture, segnala la prova come non eseguita.
function test(fixture, marker, body) {
  let prefix = '';
  if (fixture) {
    const source = readFileSync(join(tools, 'test-' + fixture + '.mjs'), 'utf8');
    const end = source.indexOf(marker);
    if (end < 0) {
      console.error('Preparazione da aggiornare per ' + fixture);
      errors++;
      return;
    }
    prefix = source.slice(0, end);
  }
  const harness = `
    function compare(name, actual, expected) {
      console.log('AUDIT ' + JSON.stringify({name, actual, expected, ok:JSON.stringify(actual)===JSON.stringify(expected)}));
    }
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
    cwd: tools, input: prefix + '\n' + harness + '\n' + body, encoding: 'utf8',
    windowsHide: true, timeout: 30000
  });
  const rows = (result.stdout || '').split(/\r?\n/).filter(s=>s.startsWith('AUDIT '));
  if (result.status !== 0 || !rows.length) {
    console.error('Errore di esecuzione nel gruppo ' + (fixture || 'diretto'), result.error || result.stderr);
    errors++;
  }
  for (const row of rows) {
    const {name,actual,expected,ok} = JSON.parse(row.slice(6));
    checks.push({name,actual,expected,ok});
    if (ok) passed++;
    else failed++;
    console.log((ok ? 'OK    ' : 'ESITO DIVERSO    ') + name + '    osservato ' + JSON.stringify(actual) + '    atteso ' + JSON.stringify(expected));
  }
}

test('ginevra-damage-integration', 'await spend();', `
  source.disposition = 1;
  target.disposition = -1;
  // Stesso getter di Midi presente in questa installazione. Il messaggio distingue due usi.
  const getter = midi.slice(midi.indexOf('get uuid() {'), midi.indexOf('get suspended() {')).trim();
  const prototype = new Function('debugEnabled', 'return ({' + getter + '})')(0);
  Object.defineProperty(WorkflowAdapter.prototype, 'uuid', Object.getOwnPropertyDescriptor(prototype, 'uuid'));
  let lastFlow;
  const balance = () => effect.flags['khuzoe-automations'].charges;
  async function single(key, act, base, extra = 0) {
    const activity = {uuid:act, item:{type:'feat',flags:{}}, midiProperties:{ignoreTraits:new Set()},attack:{}};
    const flow = new WorkflowAdapter(garun, activity, null, new Set([target.object]), {workflowOptions:{}});
    flow.id = flow.itemCardUuid = 'ChatMessage.' + key;
    flow.hitTargets = new Set([target.object]);
    flow.hitTargetsEC = new Set();
    flow.otherDamageMatches = new Set([target.object]);
    await flow.setDamageRolls([new NumericDamageRoll(String(base), {}, {type:'radiant'})]);
    if (extra) {
      flow.otherDamageRolls = [{}];
      flow.otherDamageDetail = flow.rawOtherDamageDetail = [{value:extra, type:'radiant', properties:new Set()}];
    }
    const before = victim.system.attributes.hp.value;
    await processDamageRoll(flow, 'radiant');lastFlow=flow;
    for (let i=0; i<2; i++) await collectEmbraceCharges({document:item, workflow:flow});
    return before - victim.system.attributes.hp.value;
  }
  charge(0);
  const a = await single(1, 'A', 12);
  compare('Ginevra · due notifiche dello stesso colpo', balance(), a);
  const b = await single(2, 'A', 9);
  compare('G1 · nuovo colpo, stessa attività', balance(), a+b);
  const before = balance();
  await single(3, 'B', 5);
  compare('Ginevra · attività differente', balance()-before, 5);
  charge(0);
  settings.singleConcentrationRoll = false;
  const separate = await single(4, 'C', 12, 5);
  compare('G2 · danno in due fasi', balance(), separate);
  charge(0);
  settings.singleConcentrationRoll = true;
  settings.autoApplyDamage = 'noCard';
  const preview = await single(5, 'D', 13);
  compare('G3 · anteprima senza applicazione dei danni', balance(), preview);
  const {confirmManualDamage}=await import('../scripts/damage-adjustment.mjs');
  const [entry]=lastFlow.damageList;
  victim.system.attributes.hp.value=entry.newHP;
  const changes={'system.attributes.hp.value':entry.newHP};
  for(let i=0;i<2;i++)await confirmManualDamage(victim,changes,structuredClone(entry.calcDamageOptions));
  compare('G5 · conferma manuale con doppio clic', balance(), 13);
`);

test('ginevra', 'const damage =', `
  const t1 = actor('t1',0,1), t2 = actor('t2',0,-1);
  t1.id = t2.id = 'baseNpc';
  for (const t of [t1,t2]) t.uuid = t.token.uuid + '.Actor.' + t.id;
  const event = {actor:garun, token:garun.token, damageList:[{
    actorId:t2.id, actorUuid:t2.uuid, targetUuid:t2.token.uuid, isHit:true, hpDamage:17, tempDamage:0
  }]};
  const sums = [[t1.token,t2.token],[t2.token,t1.token]].map(targets=>ginevra.inflictedDamage({...event,targets},garun));
  compare('G4 · token della stessa base in ordine inverso', sums, [17,17]);
`);

test('registration', 'await reflectMacro({', `
  const {expandObjectInPlace} = await import('../../../../App/resources/app/common/utils/helpers.mjs');
  const scope = 'khuzoe-automations';
  const person = {...actor, uuid:'Actor.G', flags:{[scope]:{temporaryHPSource:'Armor.A'}}, system:{attributes:{hp:{temp:10}}}};
  const hit = async () => reflectMacro({
    workflow:{hitTargets:new Set([{id:'protected'}]),activity:{actionType:'mwak'},token:{document:attackerDocument}},
    sourceToken:{id:'protected'}, document:{...armorEffect,parent:person,uuid:'Armor.A',flags:createdEffect.effect.flags}
  });
  const data = {'system.attributes.hp.temp':7};
  await hit();
  compare('Agathys · prima del danno', [reflectedRollCount,deletedEffect], [1,false]);
  onHooks.get('dnd5e.preApplyDamage')(person,3,data);
  // Foundry espande le chiavi prima del preUpdateActor e pulisce di nuovo le modifiche a valle.
  expandObjectInPlace(data,{shallow:true});
  onHooks.get('preUpdateActor')(person,data);
  expandObjectInPlace(data,{shallow:true});
  Object.assign(person,data);
  await hit();
  compare('A1 · PF temporanei, origine, ritorsioni, eliminazione',
    [person.system.attributes.hp.temp,person.flags[scope].temporaryHPSource,reflectedRollCount,deletedEffect],
    [7,'Armor.A',2,false]);
`);

test('radiant-verdict', '// Both sheet features', `
  for (const hasBoon of [true,false]) {
    actor.items = hasBoon ? [boon,smite] : [smite];
    actor.system.spells = {spell4:pool(4,1)};
    const w = attack();
    await ordinaryOffer({workflow:w,document:smite});
    const afterSpend = actor.system.spells.spell4.value;
    w.aborted = true;
    await abortVerdictSmite(w);
    compare(hasBoon ? 'Smite · con Boon' : 'S1 · Smite ordinario', [afterSpend,actor.system.spells.spell4.value], [0,1]);
  }
`);

test('campaign-summons','// Every fey spell uses', `
  const casterToken = document({id:'hero',actorId:owner.id,actor:owner,x:1,y:2,elevation:0});
  scene.tokens.set('hero',casterToken);
  owner.system.attributes.hp.value = 83;
  owner.system.attributes.death = {success:0,failure:0};
  game.user = player;
  try { await cmd('nythera','return',ny); }
  catch (error) { console.log(error.message); }
  compare('N1 · Rinasci da vivo, PF / posizione X / Nythera presente',
    [owner.system.attributes.hp.value,casterToken.x,game.actors.has(ny.id)], [83,1,true]);
  owner.system.attributes.hp.value=0;
  owner.system.attributes.death.failure=3;
  await cmd('nythera','return',ny);
  compare('N2 · Rinasci alla morte', [owner.system.attributes.hp.value,owner.system.attributes.death.failure,game.actors.has(ny.id)], [40,0,false]);
`);

test(null,null,`
  const {reserveResources,refundResources} = await import('../scripts/resource-transactions.mjs');
  globalThis.cat = {utils:{}};
  globalThis.game = {user:{id:'gm',isGM:true}};
  const pool = {value:1,max:3};
  let cancel = true, receipt;
  const actor = {
    uuid:'Actor.G', system:{spells:{spell1:pool}},
    async update(changes) {
      if (cancel) return undefined;
      pool.value = changes['system.spells.spell1.value'];
      return this;
    }
  };
  globalThis.fromUuid = async () => actor;
  try { receipt = await reserveResources(actor,{slot:'1'}); }
  catch (error) { console.log(error.message); }
  const after = pool.value;
  cancel = false;
  await refundResources(receipt);
  compare('R1 · ricevuta, slot dopo scrittura annullata e dopo rimborso',
    [Boolean(receipt),after,pool.value], [false,1,1]);
`);

test(null,null,`
  const {resolveWardingBondTransfers} = await import('../scripts/expanded-spells-2014.mjs');
  globalThis.ui = {notifications:{warn(){}, error(){}}};
  const attempts = [];
  globalThis.cat = {utils:{workflowUtils:{syntheticActivityDataRoll:async data=>{
    attempts.push(data.id);
    if (data.id===1) throw Error('Interruzione simulata');
    return {aborted:false};
  }}}};
  const flow = {khuzoeWardingTransfers:[1,2].map(id=>({data:{id},item:{},sourceToken:{},visited:[]}))};
  try { await resolveWardingBondTransfers(flow); }
  catch (error) { console.log(error.message); }
  const pending = flow.khuzoeWardingTransfers.some(e=>e.data.id===2);
  compare('W1 · secondo trasferimento eseguito o ancora da elaborare', attempts.includes(2) || pending, true);
  await resolveWardingBondTransfers(flow);
  compare('W2 · nessun invio duplicato, esiti individuali', [attempts,flow.khuzoeWardingResults.map(e=>e.status)], [[1,2],['errore','eseguito']]);
`);

test('expanded-spells-2014','await enlargePrepareMacro({workflow: enlargeWorkflow',`
  cat.utils.documentUtils.deleteDocument = async e => {
    deletedEffects.push(e);
    targetActor.effects = targetActor.effects.filter(other=>other!==e);
  };
  const first = {...enlargeWorkflow,id:'cast-1'};
  const second = {...enlargeWorkflow,id:'cast-2'};
  dialogAnswers.splice(0,dialogAnswers.length,'accept','accept',false);
  const currentConsent = () => [first,second].filter(w=>acceptsSpell(w,targetToken)).map(w=>w.id);
  await enlargePrepareMacro({workflow:first,item:enlargeItem});
  await enlargePrepareMacro({workflow:second,item:enlargeItem});
  const hadSecond = currentConsent().includes('cast-2');
  await enlargeMacro({workflow:first,item:enlargeItem});
  compare('C1 · consenso del secondo lancio prima e dopo la chiusura del primo',
    [hadSecond,currentConsent().includes('cast-2')], [true,true]);
`);

if(process.env.KHUZOE_REPORT_DIR)writeFileSync(join(process.env.KHUZOE_REPORT_DIR,"isolate.json"),JSON.stringify(checks,null,2));
console.log('Attesi ' + passed + '   Divergenti ' + failed + '   Gruppi non completati ' + errors);
process.exitCode = errors ? 2 : failed ? 1 : 0;
