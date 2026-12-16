import {matching,resolveAction,describe} from "./book.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

export function hostFor(source,row){
  const requireSource=()=>{
    if(!source)throw Error("Controlla una pedina sulla scena");
    return source;
  };
  return {
    async roll(formula){
      const roll=await new Roll(String(formula)).evaluate();
      await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:source}),flavor:foundry.utils.escapeHTML(row.name)});
      return roll.total;
    },
    save:(token,a,dc)=>rollTargetSavingThrow(token,a,dc,{isMagicSave:row.category==="Incantesimi"}),
    apply:(actor,amount,type)=>actor.applyDamage([{value:amount,type}]),
    async effect(actor,op,name){
      const [kind,a,b]=op;
      if(kind==="condition"){
        if(actor.statuses?.has(a))return;
        if(!CONFIG.statusEffects.some(e=>e.id===a))throw Error("Stato non disponibile");
        return actor.toggleStatusEffect(a,{active:true});
      }
      const key=kind==="trait"?"system.traits."+a+".value":kind==="ability"?"system.abilities."+a+".value":"system.attributes.ac.bonus";
      const campaign="khuzoe-automations";
      const stamp=JSON.stringify([row.category,row.name,row.edition,row.group,op]);
      if(Array.from(actor.effects.values()).some(e=>!e.disabled&&e.flags?.[campaign]?.assisted===stamp))return;
      const data={name:name+" · "+describe(op),type:"base",transfer:false,
        system:{changes:[{key,value:String(kind==="ac"?a:b),type:kind==="ability"?"upgrade":"add",priority:20}]},
        flags:{[campaign]:{assisted:stamp}}};
      const created=await actor.createEmbeddedDocuments("ActiveEffect",[data]);
      if(!created?.length)throw Error("Effetto non creato");
    },
    async charge(item){
      if(!item||item.actor!==requireSource())throw Error("Seleziona l’oggetto con cariche sulla scheda");
      return withDocumentLock(item,"uses",async()=>{
        const uses=item.system.uses;
        if(!(Number(uses?.value)>0))throw Error("Cariche non disponibili sulla scheda");
        const spent=Number(uses.spent??0)+1;
        await item.update({"system.uses.spent":spent});
        if(item.system.uses.spent!==spent)throw Error("Controlla la spesa sulla scheda");
      });
    },
    test(actor,kind,id){
      requireSource();
      if(kind==="skill")return actor.rollSkill({skill:id});
      const ability=actor.system.attributes.spellcasting??actor.system.attributes.spell?.ability;
      if(!ability)throw Error("Caratteristica magica non disponibile");
      return actor.rollAbilityCheck({ability});
    },
    spell(name){
      const docs=matching(requireSource(),name,row.edition,"spell");
      if(docs.length!==1)throw Error("Apri l’incantesimo dalla scheda. Copie trovate "+docs.length);
      return docs[0].use();
    },
    error:err=>console.warn("Khuzoe | Risoluzione assistita",err)
  };
}

export async function execute(row,op,options){
  if(!globalThis.game?.user?.isGM)throw Error("Solo GM");
  if(!row.variants.some(([ops])=>ops.includes(op)))throw Error("Voce non disponibile");
  const {source}=options;
  return resolveAction(op,{...options,name:row.name,targets:[...game.user.targets]},hostFor(source,row));
}
