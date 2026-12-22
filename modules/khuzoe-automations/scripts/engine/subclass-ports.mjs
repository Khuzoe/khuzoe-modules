// Bind one prepared workflow to the portable resolution vocabulary.
// Foundry documents, errors and mutable target lists remain in the adapter.
import {values} from "./class-model.mjs";
import {expression,possibleTypes} from "./subclass-model.mjs";
import {buff,tagged} from "./subclass-effects.mjs";
import {failed,damage,setHp,rollSkill,adjustments,inspectTargets} from "./subclass-resolution.mjs";
import {recoverSpell,inputNumber,multiple,remember,saved,subclassSpells} from "./subclass-options.mjs";
import {tell,each,caster,throwDice,discard,live,state,choose} from "./spell-tools.mjs";
import {condition,writeSpellDocument} from "./effect-adapter.mjs";
import {pool,recover,asItem,pay,undoCharge} from "./class-resources.mjs";
import {restoreActor,restoreGroup} from "./restoration.mjs";
import {cleanse} from "./operations.mjs";
import {resolveSummon} from "./companions.mjs";
import {relocate} from "./spell-scene.mjs";
import {plans,recipeCommand,preparedRecipe} from "../blocks/recipes.mjs";
import {talentSpells,saveTalent} from "./talent-spells.mjs";
import {configOf} from "./talent-model.mjs";
import {pick,copy,abilities} from "./class-choices.mjs";
import {affinity,talentPorts} from "./talent-ports.mjs";
import {recipients} from "./dispatch.mjs";
import {targetPrograms} from "./subclass-targets.mjs";

const styles={archery:"Tiro con l’arco",defense:"Difesa",dueling:"Duellare",great:"Armi possenti",two:"Due armi",blind:"Combattere alla cieca",thrown:"Armi da lancio",unarmed:"Combattere senz’armi",interception:"Intercettazione",protection:"Protezione"};
const extraStyles={defense:"Difesa",archery:"Tiro con l’arco",dueling:"Duellare",protection:"Protezione · reazione",two:"Due armi",great:"Armi possenti"};
async function pickChoice(i,{table,key,group,label}){
 if(table==="affinity")return affinity(i,group);
 if(table==="ability")return pick(i,label,abilities);
 if(table==="element")return choose(i,"Elemento",possibleTypes[group]);
 const conf=CONFIG.DND5E,talent=!!i.spec.row;
 if(table==="style")return pick(i,talent?"Stile di combattimento":"Stile aggiuntivo",talent?styles:extraStyles);
 if(table==="skilltemp")return pick(i,"Competenza temporanea",conf.skills);
 if(!talent&&key==="expertise")key="skill";
 const fields={
   language:conf.languages,skill:conf.skills,expertise:conf.skills,tool:conf.tools,
   weapons:Object.fromEntries(Object.keys(conf.weaponIds??conf.weaponProficiencies??{}).map(id=>[id,id]))
 };
 const rows=[];
 function flatten(values){
   for(const [id,t] of Object.entries(values??{})){
     if(t?.children)flatten(t.children);
     else rows.push({id,label:t?.label??(typeof t==="string"?t:id)});
   }
 }
 flatten(fields[table]);
 const selected=talent?configOf(asItem(i)):saved(i);
 const accepted=await multiple(i,talent?"Scegli le competenze · deseleziona per togliere il contributo di questo talento":"Scegli le competenze",rows,selected[key]);
 return accepted?.map(r=>r.id)??null;
}
function selectionPorts(i,queue){
 let activity,workflow,spells,filter;
 const talent=!!i.spec.row;
 return {
   "choice.pick":args=>pickChoice(i,args),
   "choice.save":({key,value})=>talent?saveTalent(i,key,structuredClone(value)):remember(i,key==="expertise"?"skill":key,structuredClone(value)),
   "spell.filter":({key,options})=>{filter=[options[key]];},
   "spell.catalogue":async({expanded,program})=>{
     const context=filter?{...i,spec:{...i.spec,spells:filter}}:i;
     filter=null;
     spells=await (talent?talentSpells(context,expanded,program):subclassSpells(context,program));
     return spells.count;
   },
   "spell.select":args=>spells.select(args),
   "ability.choose":()=>spells.ability(),
   "spell.import":args=>spells.commit(args),
   "activity.current":()=>{
     activity=queue.shift();
     return activity.current();
   },
   "activity.use":async args=>{
     workflow=await activity.use(args);
     return !!workflow;
   },
   "resource.pay":args=>args.pool?pay(i,args.pool,args.amount,!i.committed):activity.pay(),
   "resource.refund":()=>undoCharge(i),
   "target.clear":()=>{i.targets=[];},
   "target.filter":()=>{if(workflow?.hitTargets)i.targets=recipients(workflow.hitTargets);}
 };
}

const active=i=>!i.cancelled()&&i.targets.length>0;
async function collect(i,attempt){
 const result=await attempt;
 if(result?.errors?.length)i.errors.push(...result.errors);
}
export {bind as recipePorts};
function bind(i,queue=i.activities){
 const pools=new Map();
 const group=action=>collect(i,each(i,action));
 const ports={
   "program.run":({program,input})=>plans.run(program,input,ports),
   "damage.total":()=>values(i.last?.damageList).reduce((sum,d)=>sum+Math.max(0,Number(d.hpDamage||0)+Number(d.tempDamage||0)),0),
   "hp.give":({self,amount,type})=>amount>0&&(self?restoreActor(i.owner,{value:amount,type},i.instance):
     group(t=>restoreActor(t.actor,{value:amount,type},i.instance))),
   ...selectionPorts(i,queue),...adjustments(i),...talentPorts(i,queue,()=>ports),...targetPrograms(i),
   "item.select":async({types,clear,minimum,label})=>{
     const items=values(i.owner.items).filter(t=>t.id!==i.item.id&&types.includes(t.type)&&(!minimum||Number(t.system.level)>=minimum));
     const entry=clear?await choose(i,"Associa un oggetto",[{id:null,name:"Rimuovi associazione"},...items]):await choose(i,label??"Magia conservata",items);
     return entry?{id:entry.id,name:entry.name}:null;
   },
   "item.report":({item,spell})=>collect(i,tell(i,item+" · "+spell)),
   "item.copy":({types})=>collect(i,copy(i,values(i.owner.items).filter(t=>(i.spec.row||t.id!==i.item.id)&&types.includes(t.type)))),
   "actor.report":({fields})=>collect(i,inspectTargets(i,fields)),
   "dice.choose":({sides,label})=>choose(i,label??"Dado da ritirare",sides),
   "roll.confirm":async({label})=>!!await choose(i,label,["Sì, spendi il dado"]),
   "flow.active":()=>active(i),
   "save.filter":({ability,by,dc})=>{
     if(dc!=null)i.dc=dc;
     return failed(i,ability,by);
   },
   "damage.deal":({formula,type,stat,mode,attack,weapon,count,sides,self})=>damage(
     weapon?{...i,attackStat:"str",weaponAttack:true}:self?{...i,targets:[caster(i)]}:i,String(formula??count+"d"+sides),type,stat??undefined,mode??undefined,attack),
   "hp.grant":({formula,type,self})=>collect(i,restoreGroup(self?{...i,targets:[caster(i)]}:i,expression(i,formula),type)),
   "hp.distribute":({type})=>group((t,n)=>i.split[n]>0&&restoreActor(t.actor,{value:i.split[n],type},i.instance)),
   "hp.set":({mode})=>group(t=>{
      const hp=t.actor.system.attributes.hp;
      return setHp(i,t,mode==="half"?Number(hp.effectiveMax??hp.max)/2:1);
   }),
   "effect.grant":({duration,tags,self,includeSelf,state})=>{
     const context=includeSelf?{...i,targets:[caster(i),...i.targets.filter(t=>t.actor!==i.owner)]}:state?{...i,effectState:structuredClone(state)}:i;
     return collect(i,buff(context,duration,tags.map(tag=>tag.join(":")).join(","),self));
   },
   "effect.remove":async({tag,self})=>{
     if(self){
       const e=tagged(i.owner,tag,i.owner);
       if(e)await discard(e);
       return;
     }
     return group(async t=>{
       for(const e of values(t.actor.effects)){
         const s=state(e);
         if(live(e)&&s?.subKey===i.spec.n&&s.creator===i.owner.uuid&&s.subTags.includes(tag))await discard(e);
       }
     });
   },
   "condition.remove":({allowed,all})=>group(t=>cleanse(i,t,allowed,all)),
   "condition.apply":args=>group(t=>condition(t.actor,args.condition)),
   "summon.place":({seconds})=>collect(i,resolveSummon({...i,rule:{id:"find-familiar",spell:{seconds:Number(seconds)},edition:i.spec.edition}})),
   "token.relocate":({self})=>collect(i,relocate(i,self?{selfMove:true}:{})),
   "slot.recover":({formula})=>collect(i,recoverSpell(i,formula)),
   "resource.find":async args=>{
     const item=await pool(i,args.pool);
     if(item)pools.set(args.pool,item);
     return !!item;
   },
   "resource.restore":args=>collect(i,recover(i.owner,pools.get(args.pool),args.amount)),
   "dice.roll":({formula,label,count,sides})=>throwDice(i,expression(i,formula??count+"d"+sides),label),
   "roll.report":({stat,bonus})=>collect(i,tell(i,"Correzione del tiro già effettuato · "+stat+" +"+bonus)),
   "skill.roll":({skill,advantage,hint})=>group(async t=>{
      if(await rollSkill(t.actor,skill,advantage)==null)await tell(i,t.actor.name+" · prova "+skill+(hint?" con vantaggio":""));
   }),
   "message.send":args=>collect(i,tell(i,args.text,args.private)),
   "equipment.check":({itemType,subtype})=>values(i.owner.items).some(t=>t.system.equipped&&(t.type===itemType||t.system.type?.value===subtype)),
   "hp.restore":({type,amount,at})=>group(t=>t.actor.system.attributes.hp.value===at&&restoreActor(t.actor,{value:amount,type},i.instance)),
   "stat.read":({key})=>key==="row"?i.spec.row??null:key==="source"?i.spec.n: key==="dc"?i.dc:key==="number"?i.number:i.stats[key],
   "attribute.set":({key,value})=>group(t=>!i.cancelled()&&writeSpellDocument(t.actor,{["system.attributes."+key]:value})),
   "number.request":({label,minimum,start})=>inputNumber(i,label,minimum,start),
   "price.report":({value,currency})=>collect(i,tell(i,"Prezzo scontato · "+value+" "+currency))
 };
 return ports;
}

export function resolveSingle(i,step,activity){
 const command=recipeCommand(step,!!i.spec.row);
 return plans.run("recipe.op."+command.key,command.input,bind(i,[activity]));
}
// Static paths run as a sequence. Mixed paths still resolve every supported
// command with the same blocks, in order, interleaved with host-specific tasks.
export async function resolvePrepared(i,steps,branch,hostAction){
 const commands=steps.map(step=>typeof i.program?.actions?.[step[0]]==="function"?null:recipeCommand(step,!!i.spec.row));
 const plan=commands.every(Boolean)&&preparedRecipe(i.spec,commands,branch);
 const ports=bind(i);
 if(plan)return plans.run(plan.id,plan.input,ports);
 for(const [n,step] of steps.entries()){
   const command=commands[n];
   if(command){
     if(!await plans.run("recipe.op."+command.key,command.input,ports))break;
   }else{
     if(!active(i))break;
     await collect(i,hostAction(i,step));
   }
 }
}
