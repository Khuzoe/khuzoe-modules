import {plans} from "../blocks/spells.mjs";
// This layer is independent of the VTT and its roll providers.
export function growth(input){
 const {level,rule:{spell:s},item}=input;
 if(!s)return 0;
 const caster=item?.actor?.system;
 const rank=s.level?0:caster?.cantripLevel?.(item)??caster?.details?.level??caster?.details?.cr??0;
 return plans.runSync("spell.growth",{level:Number(level||s.level)||0,base:s.level??0,rank:Number(rank)||0});
}
export function formula(input,text){
 const up=growth(input);
 return text.replace(/\{(\d+)\}/g,(_,n)=>String(Number(n)+up)).replaceAll("@up",String(up)).replaceAll("@mod",String(Number(input.abilityMod)||0)).replaceAll("+-","-");
}
export function planSheet(s,p){
 if(!s)return p;
 const cast=s.chooseType?{}:s.cast??{};
 const immediate=!!cast.save;
 return {...p,self:!!(s.personal||s.area?.mobile)&&!cast.attack&&!immediate,attack:cast.attack,immediate,
   save:cast.save,half:cast.half,d:cast.attack||immediate?cast.damage:undefined};
}
export function parts(input,cast,type){
 return (cast.damage??[]).map(([n,denomination,damage,step=0,bonus=""])=>{
   const diff=growth(input);
   const number=plans.runSync("spell.part",{count:n,growth:diff,step,stepped:input.rule.id==="spiritual-weapon"});
   return {number,denomination,bonus:formula(input,bonus),types:[type??damage],
     custom:{enabled:false,formula:""},scaling:{mode:"",number:null}};
 });
}
export function poolTargets(tokens,budget,asleep){
 const hp=t=>t.actor.system.attributes.hp.value;
 const picked=[];
 for(const token of [...tokens].sort((a,b)=>hp(a)-hp(b))){
   const actor=token.actor,n=hp(token);
   const traits=actor.system.traits;
   const immune=id=>!!traits?.ci?.value?.has(id);
   const selected=plans.runSync("spell.pool",{
     budget,hp:Number(n)||0,sleep:!!asleep,undead:actor.system.details?.type?.value==="undead",
     unconscious:!!actor.statuses?.has("unconscious"),blind:!!actor.statuses?.has("blinded"),
     immuneCharm:immune("charmed"),immuneSleep:immune("unconscious"),immuneBlind:immune("blinded")
   });
   if(!selected)continue;
   picked.push(token);budget=selected.remaining;
 }
 return picked;
}
export function shares(tokens,points){
 return tokens.map((_,index)=>plans.runSync("spell.share",{count:tokens.length,index,points}));
}
