import {toolkit} from "../runtime/provider.mjs";
// The form is selected after resolving the original cast. The native
// SummonActivity only places tokens. It is never invoked through use().
import {expiryFlags} from "./effect-adapter.mjs";
import {plans,summonSpecs,summonModels as specs} from "../blocks/scenes.mjs";
export {summonSpecs};
const profile=(input,scale=false)=>plans.runSync("scene.summon."+input.rule.id,{
  level:Number.isInteger(input.level)?input.level:0,scale:!!scale,seconds:input.rule.spell?.seconds??null
});
const profileId="KhzSummonModel01";
const eligible=(a,caster)=>plans.runSync("scene.summon.model",{
  type:a.type??null,self:a.uuid===caster.uuid,owner:!!a.isOwner,linked:!!a.prototypeToken?.actorLink,
  transformed:!!(a.isPolymorphed||a.flags?.["khuzoe-automations"]?.shapechange),
  summoned:!!a.flags?.["khuzoe-automations"]?.campaignSummon
});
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
 const {scale,hp,ac,damage}=profile(input,choice.scale);
 return {_id:input.instance.activity.id,type:"summon",name:input.item.name,
   summon:{mode:"",prompt:false},profiles:[{_id:profileId,name:model.name,uuid:model.uuid,count:String(choice.count),types:[]}],
   consumption:{targets:[],spellSlot:false,scaling:{allowed:false}},
   match:{attacks:!!scale,saves:!!scale,disposition:true,proficiency:!!scale},
   bonuses:ac?{ac:String(ac),hp:String(hp),attackDamage:String(damage)}:{}};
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
 const options=Array.from(game.actors.values()).filter(a=>eligible(a,item.actor));
 if(!options.length)throw Error("Aggiungi alla cartella degli attori un modello di PNG di tua proprietà con pedina non collegata.");
 const {focus,duration}=profile(input),free=!focus;
 let controller=free?null:await toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item);
 if(!free&&!controller)throw Error("Concentrazione assente");
 const choice=await plans.run("scene.summon.select",{options:options.map(a=>a.uuid)},{
   "choice.pick":async()=>{
     const v=await select(input,options);
     return v?{uuid:v.uuid??null,count:v.count??null,scale:!!v.scale}:null;
   }
 });
 if(!choice||cancelled()||scene!==canvas.scene)return;
 const source=options.find(a=>a.uuid===choice.uuid);
 if(!source||source!==game.actors.get(source.id)||!eligible(source,item.actor))throw Error("Modello non disponibile.");
 const valid=async()=>!controller||free||(!controller.disabled&&!controller.duration?.expired&&
    (await toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item))?.uuid===controller.uuid);
 if(!await valid())return;
 let tokens;
 return plans.run("scene.summon.place",{focus,duration},{
   "summon.place":async()=>{
     const activity=make(input,source,choice);
     if(!activity.canSummon)throw Error("Piazzamento non disponibile per questo utente.");
     const placed=await activity.placeSummons({profile:profileId});
     if(!placed?.length)return 0;
     tokens=placed.map(t=>t.document??t).filter(t=>t.parent===scene&&scene.tokens.get(t.id)===t&&t.actorId===source.id&&!t.actorLink);
     if(tokens.length!==placed.length)throw Error("Verifica le pedine evocate sulla scena.");
     return tokens.length;
   },
   "effect.create":async({seconds})=>{
     [controller]=await toolkit().utils.effectUtils.createEffects(item.actor,[{name:item.name,img:item.img,origin:item.uuid,
       type:"base",system:{changes:[]},transfer:false,duration:{units:"seconds",value:seconds,expiry:"turnStart",expired:false},
       flags:expiryFlags()}],{rules:String(rule.edition)});
     if(!controller)throw Error("Verifica la durata delle pedine.");
   },
   "dependent.link":async()=>{
     // Each association reads and updates the same collection of dependents.
     for(const t of tokens){
       if(!await valid())return false;
       await toolkit().utils.documentUtils.makeDependent(controller,[t]);
     }
     return true;
   },
   "summon.cleanup":async()=>{
     for(const t of tokens){
       if(scene.tokens.get(t.id)===t&&!t.actorLink&&t.actorId===source.id&&
         t.actor?.flags?.dnd5e?.summon?.origin===item.uuid)await t.delete();
     }
   }
 });
}
