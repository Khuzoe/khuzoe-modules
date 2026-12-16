import {toolkit} from "../runtime/provider.mjs";
// The form is selected after resolving the original cast. The native
// SummonActivity only places tokens. It is never invoked through use().
export const summonSpecs=Object.freeze({
 "summon-beast":[2,5],"summon-undead":[3,10],"summon-elemental":[4,10],
 "summon-aberration":[4,10],"summon-shadowspawn":[3,15],"summon-construct":[4,15],
 "summon-celestial":[5,10],"summon-fiend":[6,15],"summon-draconic-spirit":[5,10],
 "conjure-animals":[], "conjure-minor-elementals":[], "conjure-celestial":[],
 "flock-of-familiars":[], "danse-macabre":[], "find-familiar":[], "find-steed":[],
 "find-greater-steed":[]
});
import {expiryFlags} from "./effect-adapter.mjs";
import {library} from "./spell-library.mjs";
const additions=Object.fromEntries(Object.entries(library).filter(([,s])=>s.scene==="summon").map(([id])=>[id,({"spirit-of-death":[4,10],"summon-dragon":[5,10]})[id]??[]]));
const specs={...summonSpecs,...additions};
const permanent=new Set(["find-familiar","find-steed","find-greater-steed"]);
const profileId="KhzSummonModel01";
const sources=()=>Array.from(game.actors.values()).filter(a=>a.type==="npc"&&!a.prototypeToken?.actorLink&&a.isOwner&&!a.isPolymorphed&&
 !a.flags?.["khuzoe-automations"]?.shapechange&&!a.flags?.["khuzoe-automations"]?.campaignSummon);
const escape=s=>foundry.utils.escapeHTML(String(s));
async function prompt(input,forms){
 const options=forms.map(a=>'<option value="'+escape(a.uuid)+'">'+escape(a.name)+'</option>').join("");
 const def=specs[input.rule.id];
 const content='<p>Usa un PNG del mondo come modello. Il piazzamento non consuma altri slot.</p>'+
 '<label class="form-group">Modello<select name="model" required>'+options+'</select></label>'+
 '<label class="form-group">Numero di pedine<input type="number" step="1" min="1" name="count" value="1"></label>'+
 (def.length?'<label><input type="checkbox" name="scale">Il modello ha già le statistiche dello slot base '+def[0]+'. Applica la crescita dello slot e i valori del lanciatore.</label>':"");
 return foundry.applications.api.DialogV2.wait({window:{title:input.item.name},content,
  buttons:[{action:"place",label:"Piazza",callback:(_event,_button,dialog)=>{
   const form=new FormData(dialog.element.querySelector("form")??dialog.element);
   return {uuid:form.get("model"),count:Number(form.get("count")),scale:form.has("scale")};
  }},{action:"skip",label:"Salta",callback:()=>null}],rejectClose:false});
}
export function summonData(input,model,choice){
 const def=specs[input.rule.id];
 if(!def||!Number.isSafeInteger(choice.count)||choice.count<=0||!model?.uuid)throw Error("Modello o numero di pedine non valido");
 const scale=def.length&&choice.scale&&Number.isInteger(input.level)&&input.level>=def[0]&&input.level<=9;
 const diff=scale?input.level-def[0]:0;
 return {_id:input.instance.activity.id,type:"summon",name:input.item.name,
   summon:{mode:"",prompt:false},profiles:[{_id:profileId,name:model.name,uuid:model.uuid,count:String(choice.count),types:[]}],
   consumption:{targets:[],spellSlot:false,scaling:{allowed:false}},
   match:{attacks:!!scale,saves:!!scale,disposition:true,proficiency:!!scale},
   bonuses:diff?{ac:String(diff),hp:String(diff*def[1]),attackDamage:String(diff)}:{}};
}
export function summonActivity(input,model,choice){
 const cls=CONFIG.DND5E.activityTypes.summon.documentClass;
 const data=summonData(input,model,choice);
 const activity=new cls(data,{parent:input.item});
 activity.prepareData?.();
 return activity;
}
export async function resolveSummon(input,select=prompt,make=summonActivity){
 const scene=globalThis.canvas?.scene;
 const {item,instance,rule,cancelled}=input;
 if(cancelled()||!scene||!specs[rule.id])return;
 const token=instance.token?.document??instance.token;
 if(token?.parent&&token.parent!==scene)return;
 const options=sources().filter(a=>a.uuid!==item.actor.uuid);
 if(!options.length)throw Error("Aggiungi alla cartella degli attori un modello di PNG di tua proprietà con pedina non collegata.");
 const free=permanent.has(rule.id)||rule.spell&&!rule.spell.concentration;
 let controller=free?null:await toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item);
 if(!free&&!controller)throw Error("Concentrazione assente");
 const choice=await select(input,options);
 if(!choice||cancelled()||scene!==canvas.scene)return;
 const source=options.find(a=>a.uuid===choice.uuid);
 if(!source||source!==game.actors.get(source.id)||!source.isOwner||source.prototypeToken?.actorLink)throw Error("Modello non disponibile.");
 const valid=async()=>!controller||free||(!controller.disabled&&!controller.duration?.expired&&
    (await toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item))?.uuid===controller.uuid);
 if(!await valid())return;
 const activity=make(input,source,choice);
 if(!activity.canSummon)throw Error("Piazzamento non disponibile per questo utente.");
 const placed=await activity.placeSummons({profile:profileId});
 if(!placed?.length)return;
 const tokens=placed.map(t=>t.document??t).filter(t=>t.parent===scene&&scene.tokens.get(t.id)===t&&t.actorId===source.id&&!t.actorLink);
 if(tokens.length!==placed.length)throw Error("Verifica le pedine evocate sulla scena.");
 if(free&&rule.spell?.seconds){
   [controller]=await toolkit().utils.effectUtils.createEffects(item.actor,[{name:item.name,img:item.img,origin:item.uuid,
     type:"base",system:{changes:[]},transfer:false,duration:{units:"seconds",value:rule.spell.seconds,expiry:"turnStart",expired:false},
     flags:expiryFlags()}],{rules:String(rule.edition)});
   if(!controller)throw Error("Verifica la durata delle pedine.");
 }
 if(controller){
   // Each association reads and updates the same collection of dependents.
   // Preserve earlier writes when placing several tokens in one cast.
   for(const t of tokens){
     if(!await valid()){
       for(const placedToken of tokens){
         if(scene.tokens.get(placedToken.id)===placedToken&&!placedToken.actorLink&&placedToken.actorId===source.id&&
          placedToken.actor?.flags?.dnd5e?.summon?.origin===item.uuid)await placedToken.delete();
       }
       return;
     }
     await toolkit().utils.documentUtils.makeDependent(controller,[t]);
   }
 }
 return {count:tokens.length,errors:[]};
}
