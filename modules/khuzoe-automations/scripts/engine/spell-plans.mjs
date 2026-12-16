// This layer is independent of the VTT and its roll providers.
export function growth(input){
 const {level,rule:{spell:s},item}=input;
 if(!s)return 0;
 if(s.level)return Math.max(0,Number(level||s.level)-s.level);
 const caster=item.actor.system;
 const rank=caster?.cantripLevel?.(item)??caster?.details?.level??caster?.details?.cr??0;
 return [5,11,17].filter(n=>rank>=n).length;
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
   const more=input.rule.id==="spiritual-weapon"?Math.floor(diff/2):step*diff;
   return {number:n+more,denomination,bonus:formula(input,bonus),types:[type??damage],
     custom:{enabled:false,formula:""},scaling:{mode:"",number:null}};
 });
}
export function poolTargets(tokens,budget,asleep){
 const hp=t=>t.actor.system.attributes.hp.value;
 const picked=[];
 for(const token of [...tokens].sort((a,b)=>hp(a)-hp(b))){
   const actor=token.actor,n=hp(token);
   const traits=actor.system.traits;
   if(!(n>0)||n>budget||actor.statuses?.has("unconscious"))continue;
   if(asleep&&(actor.system.details?.type?.value==="undead"||traits?.ci?.value?.has("charmed")||traits?.ci?.value?.has("unconscious")))continue;
   if(!asleep&&(actor.statuses?.has("blinded")||traits?.ci?.value?.has("blinded")))continue;
   picked.push(token);budget-=n;
 }
 return picked;
}
export function word(hp){
 if(hp<=20)return {kill:true};
 if(hp<=30)return {statuses:["deafened","blinded","stunned"],seconds:3600};
 if(hp<=40)return {statuses:["deafened","blinded"],seconds:600};
 if(hp<=50)return {statuses:["deafened"],seconds:60};
}
export function shares(tokens,points){
 const extra=points%tokens.length;
 return tokens.map((_,i)=>Math.floor(points/tokens.length)+(i<extra?1:0));
}
export function charges(input,s){
 if(s.uses==="spirit")return Math.max(2,input.abilityMod+1);
 if(s.uses==="modifier")return Math.max(1,input.abilityMod);
 if(Number.isInteger(s.uses))return s.uses+(s.perSlot||0)*growth(input);
}
