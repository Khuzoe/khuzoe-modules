import {values} from "./class-model.mjs";
import {subclass} from "./subclass-model.mjs";
import {choose,tell,save,each,live,discard} from "./spell-tools.mjs";
import {inputNumber,saved,remember} from "./subclass-options.mjs";
import {setHp,rollSkill,damage} from "./subclass-resolution.mjs";
import {buff,tagged} from "./subclass-effects.mjs";
import {pay} from "./class-resources.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {actorLevel} from "./class-model.mjs";
import {throwDice} from "./spell-tools.mjs";
import {restoreActor} from "./restoration.mjs";
import {writeSpellDocument} from "./effect-adapter.mjs";
import {plans} from "../blocks/recipes.mjs";

function targetPorts(i,t){
 let selected;
 const a=t.actor,ctx={...i,targets:[t]};
 return {
   "target.read":({key})=>{
     const attrs=a.system.attributes;
     if(key==="maxHp")return Number(attrs.hp.effectiveMax??attrs.hp.max);
     if(key==="exhaustion")return Number(attrs.exhaustion)||0;
     if(key==="hitDice")return Number(attrs.hd?.max)||actorLevel(a);
   },
   "skill.check":async({skill})=>await rollSkill(a,skill)??await inputNumber(i,"Prova contrapposta di "+a.name,-30,10),
   "choice.one":({label,choices})=>choose(i,label,choices),
   "save.check":async({ability,dc,magic})=>magic?save(i,t,ability):(await rollTargetSavingThrow(t,ability,dc,{saveItemUuid:i.item.uuid}))?.success,
   "save.unresolved":()=>tell(i,"TS non risolto · "+a.name,true),
   "hp.confirmSet":({value,payment})=>setHp(i,t,value,payment?()=>pay(i,payment.pool,payment.amount):undefined),
   "effect.grant":({duration,tags})=>buff(ctx,duration,tags.map(tag=>tag.join(":")).join(",")),
   "effect.remove":async({tag})=>{const mark=tagged(a,tag,i.owner);if(mark)await discard(mark);},
   "effect.select":async({transfer,origin})=>{
     selected=await choose(i,"Effetto da dissolvere · "+a.name,
       values(a.effects).filter(e=>live(e)&&!!e.transfer===transfer&&!!e.origin===origin));
     return !!selected;
   },
   "effect.confirm":async()=>!!await choose(i,"Conferma la rimozione dell’effetto scelto",[selected.name]),
   "effect.discard":()=>discard(selected),
   "damage.deal":({formula,type})=>damage(ctx,formula,type),
   "hp.give":({amount,type})=>amount>0&&restoreActor(a,{value:amount,type},i.instance),
   "dice.roll":({count,sides,bonus})=>throwDice(i,count+"d"+sides+"+"+bonus,a.name),
   "attribute.set":({key,value})=>!i.cancelled()&&writeSpellDocument(a,{["system.attributes."+key]:value})
 };
}
export function targetPrograms(i){
 return {
   "recipient.run":async({program,input,serial})=>{
     const run=t=>plans.run(program,input,targetPorts(i,t));
     if(serial){
       let resolved=false;
       for(const t of i.targets){
         if(i.cancelled())break;
         if(await run(t))resolved=true;
       }
       return resolved;
     }
     const result=await each(i,run);
     if(result?.errors?.length)i.errors.push(...result.errors);
   },
   "skill.check":({skill})=>rollSkill(i.owner,skill),
   "choice.one":({label,choices})=>choose(i,label,choices),
   "counter.read":({key})=>Number(saved(i)[key]??0),
   "pool.read":({key})=>saved(i)[key]??[],
   "pool.pick":async({label,values})=>{
     const picked=await choose(i,label,[{label:"Tira una nuova serie",roll:true},...values.map((n,index)=>({index,label:"Usa "+n}))]);
     return picked??null;
   },
   "pool.consume":({key,values,index})=>withDocumentLock(i.owner,key,async()=>{
     if(JSON.stringify(values)!==JSON.stringify(saved(i)[key]))return;
     await remember(i,key,values.filter((_,k)=>k!==index));
     return values[index];
   }),
   "feature.has":({any})=>values(i.owner.items).some(t=>t.id!==i.item.id&&any.includes(subclass(t)?.n)),
   "roll.override":({value})=>tell(i,"Sostituisci il d20 con "+value+" prima dei modificatori."),
   "roll.threshold":({success,failure})=>tell(i,"d20 necessario "+success+" · fallimento "+failure+". Verifica l’affaticamento."),
   "movement.report":({feet})=>tell(i,"Spinta fino a "+feet+" piedi e movimento di reazione facoltativo."),
   "initiative.read":()=>{
     const init=game.combat?.combatant?.actor===i.owner?game.combat.combatant.initiative:values(game.combat?.combatants).find(t=>t.actor===i.owner)?.initiative;
     return init==null?null:Number(init);
   },
   "initiative.report":({value})=>tell(i,"Secondo turno nel primo round a iniziativa "+value)
 };
}
