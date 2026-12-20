import {values,scope,turnKey} from "./class-model.mjs";
import {features} from "./class-events.mjs";
import {plans as classes} from "../blocks/classes.mjs";
import {configOf,elements} from "./talent-model.mjs";
import {throwDice,tell,each,advance,choose} from "./spell-tools.mjs";
import {buff,tagged} from "./subclass-effects.mjs";
import {charge,counted,planCast,selectInvocation,importFeature} from "./talent-spells.mjs";
import {plans} from "../blocks/recipes.mjs";
import {asItem} from "./class-resources.mjs";
import {activeTalents} from "./talent-passives.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {setHp} from "./subclass-resolution.mjs";
import {pick} from "./class-choices.mjs";
import {multiple} from "./subclass-options.mjs";
import {possibleTypes} from "./subclass-model.mjs";

export async function affinity(i,group){
 if(group==="standard"){
   const key=await pick(i,"Elemental Adept · Tipo di danno",elements);
   return Object.hasOwn(elements,key)?[key]:null;
 }
 const rows=(group==="planar"?["acid","cold","fire"]:possibleTypes[group]).map(id=>({id,label:id}));
 const selected=await multiple(i,group==="energy"?"Scegli due tipi":"Scegli il tipo",rows,configOf(asItem(i)).affinity);
 return selected?.map(r=>r.id)??null;
}
export function talentPorts(i,queue,getPorts){
 let effect,activity,weapons,apex,turn;
 const run=({program,input})=>plans.run(program,input,getPorts());
 const unchanged=()=>{
   const {tokens,positions,scene}=i.prepared;
   return !i.cancelled()&&tokens.every((t,k)=>t.parent===scene&&t.isOwner&&t.x===positions[k].x&&t.y===positions[k].y);
 };
 return {
   "prepared.read":({key})=>i.prepared[key],
   "class.evaluate":({program,kind,twin})=>{
      apex=features(i.owner).get("arcane-apotheosis");
      turn=turnKey();
      return classes.runSync(program,{kind,twin,features:apex?["arcane-apotheosis"]:[],turn:!!turn,
        used:apex?.flags?.[scope]?.freeTurn===turn,innate:!!apex&&values(i.owner.effects)
         .some(e=>!e.disabled&&!e.duration?.expired&&e.flags?.[scope]?.expandedSpell?.classKind==="innate")});
   },
   "turn.claim":({key})=>apex.setFlag(scope,key,turn),
   "spell.modify":({kind,seconds,damageType,selected})=>i.buff({id:"metamagic-"+kind,label:kind,seconds,
     extraState:{classKind:kind,damageType,selected:[...selected]}}),
   "save.reportCount":({amount})=>tell(i,"TS riuscito per "+amount+" destinatari selezionati al prossimo lancio."),
   "effect.prepare":args=>i.buff(structuredClone(args),true),
   "resource.report":({kind,cost})=>tell(i,"Metamagia · "+kind+" · "+cost+" punti. Applica la scelta all’incantesimo."),
   "resource.counted":args=>counted(i,args.key,args.maximum,args.period,()=>run(args)),
   "resource.lock":args=>withDocumentLock(asItem(i),args.key,()=>run(args)),
   "resource.read":({key})=>charge(asItem(i),key),
   "choice.read":({key})=>Number(configOf(asItem(i))[key]??0),
   "counter.report":({remaining,spent})=>tell(i,(spent?"Dosi rimaste · ":"Dosi disponibili · ")+remaining,true),
   "armor.read":({type})=>{
     const f=values(i.owner.items).find(t=>t.system.equipped&&t.system.type?.value===type);
     return {base:Number(f?.system.armor?.value??2),bonus:Number(f?.system.armor?.magicalBonus??0)};
   },
   "item.selectEach":async({type})=>{
     weapons=[];
     for(const t of i.targets){
       const f=await choose(i,t.actor.name+" · oggetto",values(t.actor.items).filter(f=>f.type===type));
       if(f)weapons.push({t,f});
     }
     return weapons.length;
   },
   "effect.weapons":async({element,duration,tags})=>{
     for(const {t,f} of weapons)await buff({...i,element,effectState:{weapon:f.id},targets:[t]},duration,tags.map(t=>t.join(":")).join(","));
   },
   "activity.pick":async({type})=>{
     const chosen=await choose(i,"Attacco da trasformare in colpo",values(i.owner.items).flatMap(f=>values(f.system.activities)
       .filter(a=>a.type===type&&a.rollDamage).map(a=>({a,label:f.name+" · "+a.name}))));
     activity=chosen?.a;
     return !!activity&&!i.cancelled();
   },
   "activity.rollDamage":()=>activity.rollDamage(),
   "activity.prepare":async({kind})=>{
     const cast=await planCast(i,kind);
     if(!cast)return false;
     queue.unshift(cast);
     return true;
   },
   "card.report":({spell,hours})=>tell(i,spell+" · carta pronta per "+hours+" ore."),
   "time.now":()=>Number(game.time.worldTime),
   "feature.pick":()=>selectInvocation(i),
   "feature.import":({uuid})=>importFeature(i,uuid),
   "movement.direction":({directions,index})=>tell(i,"Movimento verso "+directions[index]+". Nessuna azione."),
   "owner.read":({key})=>!!i.owner.system.attributes[key],
   "owner.consume":({key})=>i.owner.system.attributes[key]&&i.owner.update({["system.attributes."+key]:false}),
   "target.identifiers":()=>[...new Set(i.targets.map(t=>t.actor.uuid))],
   "effect.find":({tag})=>{effect=tagged(i.owner,tag,i.owner);return !!effect;},
   "effect.update":({state})=>advance(effect,structuredClone(state)),
   "choice.key":({label,options})=>pick(i,label,options),
   "hitDice.info":()=>({
      prepaid:values(i.instance.activity?.consumption?.targets).some(t=>t.type==="hitDice"),
      formula:i.prepared.formula,type:i.prepared.type,constitution:i.stats.C,minimum:activeTalents(i.owner).has(24)
   }),
   "hitDice.spend":()=>withDocumentLock(i.owner,"resources",async()=>{
     const {use}=i.prepared;
     if(i.cancelled())return;
     if(use.some(({f,n})=>i.owner.items.get(f.id)!==f||f.system.hd.value<n))
        return tell(i,"Dadi vita insufficienti o cambiati. Risoluzione libera senza addebito parziale.",true);
     await i.owner.updateEmbeddedDocuments("Item",use.map(({f,n})=>({_id:f.id,"system.hd.spent":f.system.hd.spent+n})));
   }),
   "save.report":({bonus})=>tell(i,"Tiro salvezza +"+bonus),
   "target.random":async()=>{
     const n=i.targets.length===1?1:await throwDice(i,"1d"+i.targets.length,"Bersaglio casuale");
     i.targets=[i.targets[n-1]];
   },
   "token.unchanged":unchanged,
   "token.rotate":({offset})=>{
     if(!unchanged())return;
     const {tokens,positions,scene}=i.prepared;
     return scene.updateEmbeddedDocuments("Token",tokens.map((t,k)=>({_id:t.id,...positions[(k+offset)%tokens.length]})));
   },
   "roll.replace":({value,delta})=>tell(i,"Nuovo dado "+value+" · correzione del totale "+(delta>=0?"+":"")+delta),
   "roll.compare":({old,value,delta})=>tell(i,"Sostituzione "+old+" → "+value+" · differenza "+delta),
   "hp.ensure":async({value})=>{
     const allowed=[];
     for(const t of i.targets)if(t.actor.system.attributes.hp.value===value||await setHp(i,t,value))allowed.push(t);
     if(!allowed.length||i.cancelled())return false;
     i.targets=allowed;
     return true;
   },
   "save.roll":async({ability})=>{
     const result=await each(i,t=>t.actor.rollSavingThrow({ability}));
     if(result?.errors?.length)i.errors.push(...result.errors);
   }
 };
}
