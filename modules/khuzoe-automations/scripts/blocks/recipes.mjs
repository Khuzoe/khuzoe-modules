// The activation graph starts at recipeIndex.entry. A host with an existing
// menu may also start at .setup, or replay a previously prepared .id.
import {compile,calc,ref} from "./core.mjs";
import {branches,possibleTypes} from "./recipes-language.mjs";
import {subclassData} from "../engine/subclass-data.mjs";
import {additional} from "./recipes-special.mjs";
import {isMenu,concreteOptions} from "./recipes-menus.mjs";
import {talentData} from "../engine/talent-data.mjs";
export {recipeFormula} from "./recipes-language.mjs";

const operation=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>operation("guard",{test,otherwise:false});
const done=operation("return",{value:true});
const one=(op,args)=>[operation(op,args)];
const iff=(test,a,b)=>calc("if",test,a,b);
const eq=(a,b)=>calc("eq",a,b);
const rolled=(formula,as,label="")=>operation("dice.roll",{formula,label},as);
const parts=raw=>raw.split(",").map(token=>token.split(":"));
const effect=(duration,tags,self=false)=>one("effect.grant",{duration,tags,self});
const save=(ability,by=null,dc=null)=>one("save.filter",{ability,by,dc});
const strike=(formula,type,stat=null,mode=null,attack=false,weapon=false)=>one("damage.deal",{formula,type,stat,mode,attack,weapon});
const hp=(formula,type,self=false)=>one("hp.grant",{formula,type,self});
const not=test=>calc("not",test);
const has=r=>calc("ne",r,null);
const both=(...a)=>calc("and",...a);
const flags=(key,value,when)=>operation("choice.save",{key,value},null,when);
const pick=(table,key=table)=>(x,y,z,w,n)=>[
 operation("choice.pick",{table,key,group:x},"choice"+n),
 flags(key,ref("choice"+n),has(ref("choice"+n)))
];
const importSpells=(kind)=>(x,y,z,w,n)=>{
 const talent=kind==="grant"||kind==="markList",expanded=kind==="markList",key=expanded?"expanded":"spells";
 const rows=ref("rows"+n),selection=ref("selected"+n),ability=ref("ability"+n),ready=calc("gt",calc("length",selection),0);
 return [
   operation("spell.catalogue",{expanded,program:"recipe.spellCandidate"},"rows"+n),
   operation("spell.select",{count:rows,expanded,prepare:kind==="spells",key},"selected"+n),
   ...(talent?[flags(key,[],both(has(selection),not(ready))),
     operation("ability.choose",{},"ability"+n,ready)]:[]),
   operation("spell.import",{selection,key,ability:talent?ability:null,prepare:kind==="spells",expanded,...talent?{program:"recipe.grantPolicy"}:{}},null,
     talent?both(ready,ability):ready)
 ];
};
const activityKinds=["sp","spcheck","form","castschool","attack","multi","command","psionic"];
const castKinds=["freecast","markSlot","ritual","playCard","reactspell","genie"];
const useActivity=kind=>(x,y,z,w,n)=>{
 const talent=castKinds.includes(kind),free=talent?kind!=="reactspell":["sp","psionic","form","castschool"].includes(kind);
 const prepared="activity"+n,get=key=>ref(prepared+"."+key),ok=ref("ok"+n);
 return [
   operation("activity.current",{kind,filter:x,upcast:y,...talent?{program:"recipe.counter"}:{}},prepared),
   operation("activity.use",{configure:!free,consumeSlot:!free,consumeResources:!free,
     scaling:free?calc("max",0,calc("sub",get("level"),get("base"))):0},"ok"+n,get("valid")),
   ...(talent?[
     operation("resource.pay",{},null,both(ok,get("stock"))),
     ...(kind==="playCard"?[flags("card",null,ok)]:[]),
     ...(kind==="freecast"?[flags("protected",get("id"),both(ok,get("protect")))]:[])
   ]:[]),
   operation("target.clear",{},null,not(ok)),
   ...(kind==="attack"?[operation("target.filter",{outcome:"hit"},null,ok)]:[])
 ];
};
const adjust=(kind)=>(x,y,z,w,n)=>{
 const ward=ref("ward"+n),max=ref("max"+n);
 return [
   ...(kind==="ward"?[
     operation("resource.info",{pool:"ward"},"ward"+n),
     operation("message.send",{text:iff(ward,"Protezione Arcana da creare.","Controlla la riserva della Protezione Arcana."),private:true},
       null,not(ref("ward"+n+".active")))
   ]:[]),
   ...(kind==="reduce"?[rolled(x,"roll"+n)]:[]),
   operation("set",{value:kind==="reduce"?calc("max",0,ref("roll"+n)):kind==="ward"?ref("ward"+n+".amount"):null},"max"+n),
   operation("message.send",{text:"Nessun danno da assorbire.",private:true},null,eq(max,0)),
   operation("target.each",{program:"recipe.adjust",input:{maximum:max,half:kind==="half",ward:kind==="ward",transfer:kind==="transfer"}},
     null,kind==="ward"?both(ref("ward"+n+".active"),not(eq(max,0))):not(eq(max,0)))
 ];
};
const paid=ref("input.ward"),transfer=ref("input.transfer"),refund=ref("refund");
const adjustment={id:"recipe.adjust",on:"recipe.recipient",steps:[
 operation("damage.request",{maximum:ref("input.maximum")},"lost"),guard(ref("lost")),
 operation("set",{value:calc("min",iff(ref("input.half"),calc("ceil",calc("div",ref("lost"),2)),ref("lost")),
   calc("coalesce",ref("input.maximum"),ref("lost")))},"refund"),guard(refund),
 operation("hp.confirm",{amount:refund},"choice"),guard(ref("choice")),
 operation("resource.debit",{pool:"ward",amount:refund},"debited",paid),
 operation("message.send",{text:"Protezione Arcana cambiata. Verifica il saldo.",private:true},null,both(paid,not(ref("debited")))),
 guard(calc("or",not(paid),ref("debited"))),
 operation("set",{value:eq(ref("choice"),"restore")},"restore"),
 guard(not(both(ref("restore"),transfer,ref("input.self")))),
 operation("damage.pickType",{},"type",both(ref("restore"),transfer)),
 guard(calc("or",not(transfer),not(ref("restore")),ref("type"))),
 operation("damage.deal",{target:"self",type:ref("type"),amount:refund},"applied",both(ref("restore"),transfer)),
 guard(calc("or",not(transfer),not(ref("restore")),ref("applied"))),
 operation("hp.restore",{type:"healing",amount:refund},null,ref("restore")),
 operation("damage.report",{amount:refund}),done
]};
const gear=["weapon","equipment","loot","tool","consumable"];
const associate=(store)=>(x,y,z,w,n)=>{
 const field="item"+n,item=ref(field),id=ref(field+".id"),spell=ref("spell"+n);
 return [
   operation("item.select",{types:gear,clear:true},field),
   ...(store?[
     operation("item.select",{types:["spell"],clear:false},"spell"+n,id),
     flags("spell",ref("spell"+n+".id"),spell),
     operation("item.report",{item:ref(field+".name"),spell:ref("spell"+n+".name")},null,spell)
   ]:[]),
   flags("item",id,store?both(item,calc("or",not(id),spell)):item)
 ];
};
const extra=(op,name,n)=>operation(op,{},name+n);
const add=(...args)=>calc("add",...args);
const sub=(a,b)=>calc("sub",a,b);
const mul=(a,b)=>calc("mul",a,b);
const includes=(list,item)=>calc("includes",list,item);
const any=(...args)=>calc("or",...args);
const more=additional({operation,guard,done,eq,has,not,both,any,iff,add,sub,mul,rolled,flags});
const generic={
 ...more.commands,
 hd:(mode,y,z,w,n)=>{
   const get=k=>ref("hitDice"+n+"."+k),total=ref("total"+n),aberrant=eq(mode,"aberrant");
   const even=eq(mul(2,calc("floor",calc("div",total,2))),total);
   const heal=includes(["healing","sun"],mode);
   return [
     extra("hitDice.info","hitDice",n),
     operation("hitDice.spend",{},null,not(get("prepaid"))),
     operation("flow.active",{},"current"+n),guard(ref("current"+n)),
     rolled(get("formula"),"total"+n,"Dadi vita"),
     operation("save.report",{bonus:total},null,eq(mode,"save")),
     operation("hp.give",{self:true,type:"temphp",amount:add(total,get("constitution"))},null,eq(mode,"greater")),
     operation("hp.give",{self:true,type:"temphp",amount:total},null,both(aberrant,even)),
     operation("target.random",{count:1},null,both(aberrant,not(even))),
     operation("hp.give",{self:false,type:"healing",amount:calc("max",
       iff(get("minimum"),calc("max",2,mul(2,get("constitution"))),0),
       add(total,iff(eq(mode,"sun"),0,get("constitution"))))},null,heal),
     operation("damage.deal",{formula:total,type:calc("coalesce",get("type"),iff(eq(mode,"radiant"),"radiant","force"))},
       null,not(any(heal,eq(mode,"save"),both(aberrant,even))))
   ];
 },
 swap:(x,y,z,w,n)=>[
   extra("token.unchanged","unchanged",n),
   operation("message.send",{text:"Le posizioni sono cambiate.",private:true},null,not(ref("unchanged"+n))),
   operation("token.rotate",{offset:1},null,ref("unchanged"+n))
 ],
 balance:(x,y,z,w,n)=>[
   operation("prepared.read",{key:"die"},"die"+n),
   operation("roll.replace",{value:10,delta:sub(10,ref("die"+n))})
 ],
 fluid:(x,y,z,w,n)=>[
   operation("prepared.read",{key:"maximum"},"maximum"+n),
   ...hp(add(20,ref("maximum"+n)),"temphp")
 ],
 mistEscape:(x,y,z,w,n)=>[
   operation("hp.ensure",{value:1,confirm:true},"escaped"+n),guard(ref("escaped"+n)),...useActivity("freecast")(x,y,z,w,n)
 ],
 weaponDie:(x,y,z,w,n)=>[
   operation("prepared.read",{key:"sides"},"sides"+n),
   operation("prepared.read",{key:"type"},"type"+n),
   operation("damage.deal",{count:1,sides:ref("sides"+n),type:ref("type"+n)})
 ],
 cantrip:(x,y,z,w,n)=>[
   operation("prepared.read",{key:"element"},"element"+n),
   operation("prepared.read",{key:"number"},"raw"+n),
   operation("damage.deal",{formula:calc("floor",calc("div",ref("raw"+n),2)),type:ref("element"+n)})
 ],
 affinity:pick("affinity"),
 asi:(x,y,z,w,n)=>[
   operation("choice.pick",{table:"ability",label:"Primo punto"},"one"+n),
   operation("choice.pick",{table:"ability",label:"Secondo punto"},"two"+n,ref("one"+n)),
   flags("asi",[ref("one"+n),ref("two"+n)],ref("two"+n))
 ],
 retry:(x,y,z,w,n)=>[
   operation("choice.pick",{table:"ability",label:"Tiro salvezza"},"ability"+n),
   operation("save.roll",{ability:ref("ability"+n)},null,ref("ability"+n))
 ],
 redie:(mode,y,z,w,n)=>{
   const d=ref("d"+n),pool=eq(mode,"pool"),count=iff(pool,ref("count"+n),1),old=ref("old"+n),value=ref("new"+n);
   return [
     operation("dice.choose",{sides:[4,6,8,10,12,20],label:"Tipo di dado"},"d"+n),
     operation("number.request",{label:"Quanti dadi",minimum:1},"count"+n,both(d,pool)),
     operation("number.request",{label:"Totale precedente dei dadi (0 per il solo tiro)",minimum:0},"old"+n,
       both(d,count,calc("lte",count,100))),
     operation("dice.roll",{count,sides:d},"new"+n,has(old)),
     operation("roll.compare",{old,value,delta:sub(value,old)},null,old)
   ];
 },
 drain:(x,y,z,w,n)=>[
   operation("damage.total",{hp:true,temporary:true},"dealt"+n),
   operation("hp.give",{self:true,type:"healing",amount:ref("dealt"+n)},null,ref("dealt"+n)),
   operation("message.send",{text:"Verifica l’ammontare dei PF assorbiti.",private:true},null,not(ref("dealt"+n)))
 ],
 weapon:associate(false),gear:associate(false),store:associate(true),
 copy:(x,y,z,w,n)=>[
   operation("stat.read",{key:"row"},"row"+n),
   operation("item.copy",{types:iff(eq(ref("row"+n),280),["consumable"],gear),removeOwned:true})
 ],
 reduce:adjust("reduce"),half:adjust("half"),ward:adjust("ward"),transfer:adjust("transfer"),
 inspect:()=>one("actor.report",{fields:["di","dr","dv"],private:true}),
 sense:x=>one("actor.report",{fields:iff(eq(x,"undead"),["type"],["effects"]),private:true}),
 die:(x,y,z,w,n)=>[
   operation("dice.choose",{sides:[4,6,8,10,12,20]},"side"+n),
   operation("dice.roll",{count:1,sides:ref("side"+n)},null,ref("side"+n))
 ],
 psiresult:(x,y,z,w,n)=>[
   rolled("1dQ","roll"+n),operation("roll.confirm",{label:"Il dado ha trasformato il tiro in un successo?"},"accept"+n),
   operation("resource.pay",{pool:"psi",amount:1},null,ref("accept"+n))
 ],
 ...Object.fromEntries([...activityKinds,...castKinds].map(key=>[key,useActivity(key)])),
 spells:importSpells("spells"),list:importSpells("list"),anyspell:importSpells("anyspell"),
 grant:importSpells("grant"),markList:importSpells("markList"),
 skillpick:pick("skill"),expertise:pick("expertise"),language:pick("language"),toolpick:pick("tool"),weapons:pick("weapons"),
 chooseelement:pick("element"),style:pick("style"),
 skilltemp:(x,y,z,w,n)=>[operation("choice.pick",{table:"skilltemp"},"skill"+n),
   operation("effect.grant",{duration:600,tags:[["proficiency",ref("skill"+n)]],self:false},null,has(ref("skill"+n)))],
 f:(x,y)=>save(x,y),
 d:(x,y,z,w)=>strike(x,y,z,w),
 a:(x,y,z,w)=>strike(x,y,z,w,true),
 h:x=>hp(x,"healing"),
 t:x=>hp(x,"temphp"),
 selftemp:x=>hp(x,"temphp",true),
 b:(x,y)=>effect(x,y),
 selfbuff:(x,y)=>effect(x,y,true),
 clean:x=>one("condition.remove",{allowed:x,all:true}),
 cleanone:x=>one("condition.remove",{allowed:x,all:false}),
 prone:()=>one("condition.apply",{condition:"prone"}),
 split:(x,y)=>one("hp.distribute",{type:iff(eq(y,"temp"),"temphp","healing")}),
 summon:x=>one("summon.place",{seconds:x}),
 dismiss:x=>one("effect.remove",{tag:x,self:true}),
 dismissTalent:x=>one("effect.remove",{tag:x,self:false}),
 selfmove:()=>one("token.relocate",{self:true}),
 go:()=>one("token.relocate",{self:false}),
 recover:x=>one("slot.recover",{formula:calc("coalesce",x,"lowest")}),
 lowest:()=>one("slot.recover",{formula:"lowest"}),
 refill:(x,y,z,w,n)=>[
   operation("resource.find",{pool:x},"found"+n),
   operation("message.send",{text:"Riserva non trovata. Verifica la scheda.",private:true},null,calc("not",ref("found"+n))),
   operation("dice.roll",{formula:y},"roll"+n,ref("found"+n)),
   operation("resource.restore",{pool:x,amount:ref("roll"+n)},null,ref("found"+n))
 ],
 r:x=>one("dice.roll",{formula:x}),
 reroll:x=>one("dice.roll",{formula:iff(eq(x,"advantage"),"2d20kh","1d20"),label:"Sostituzione facoltativa · applica i modificatori"}),
 boost:(x,y,z,w,n)=>[rolled(y,"roll"+n),operation("roll.report",{stat:x,bonus:ref("roll"+n)})],
 check:(x,y)=>one("skill.roll",{skill:x,advantage:eq(y,"advantage"),hint:y}),
 skill:(x,y)=>one("skill.roll",{skill:x,advantage:eq(y,"advantage"),hint:y}),
 sethp:x=>one("hp.set",{mode:iff(eq(x,"half"),"half","one"),confirm:true}),
 notice:x=>one("message.send",{text:x,private:false}),
 reaction:()=>one("message.send",{text:"Reazione supplementare disponibile per l’attacco di opportunità. Mantieni la reazione ordinaria.",private:false}),
 duration:(x,y,z,w,n)=>[rolled("1dQ","hours"+n),...effect(calc("mul",3600,ref("hours"+n)),[["telepathy"]])],
 agenda:(x,y,z,w,n)=>[rolled("1d12","hours"+n,"Ore"),...effect(calc("mul",3600,ref("hours"+n)),[["charmed"],["repeatDamage","cha"]])],
 guard:(x,y,z,w,n)=>[rolled(x,"roll"+n),...effect(6,[["ac",ref("roll"+n)]])],
 selfpinned:()=>effect(60,[["restrained"]],true),
 pole:()=>strike("1d4+S","bludgeoning","melee",null,true,true),
 unarmed:(x,y,z,w,n)=>[operation("equipment.check",{itemType:"weapon",subtype:"shield"},"armed"+n),
   ...strike(iff(ref("armed"+n),"1d6+S","1d8+S"),"bludgeoning","melee",null,true,true)],
 mishap:(x,y,z,w,n)=>[operation("stat.read",{key:"B"},"bonus"+n),...save(x,null,calc("add",13,ref("bonus"+n)))],
 heroic:()=>one("attribute.set",{key:"inspiration",value:true}),
 stabilize:()=>one("hp.restore",{type:"healing",amount:1,at:0}),
 discount:(x,y,z,w,n)=>[
   operation("number.request",{label:"Prezzo in monete di rame",minimum:0},"price"+n),
   operation("price.report",{value:calc("div",calc("mul",ref("price"+n),8),10),currency:"mr"},null,calc("ne",ref("price"+n),null))
 ]
};
export const commands=Object.freeze(Object.keys(generic));
// Convert source syntax to JSON. Never serialize host closures, e.g. a
// previously prepared native action embedded in a mixed command sequence.
export function recipeCommand([key,x=null,y=null,z=null,w=null],talent=false){
 if(!Object.hasOwn(generic,key))return;
 if(key==="dismiss"&&talent)key="dismissTalent";
 if(key==="b"||key==="selfbuff")y=parts(y);
 if(key==="clean"||key==="cleanone")x=x.split(",");
 if(key==="notice")x=x.replaceAll("_"," ");
 return {key,input:{x,y,z,w}};
}
function sequence(commands,offset=0){
 return [...commands.flatMap(({key,input:{x,y,z,w}},index)=>{
   const n=index+offset;
   return [operation("flow.active",{},"ready"+n),guard(ref("ready"+n)),...generic[key](x,y,z,w,n)];
 }),done];
}
const fromInput={x:ref("input.x"),y:ref("input.y"),z:ref("input.z"),w:ref("input.w")};
export const rules=commands.map(key=>({id:"recipe.op."+key,on:"recipe.command",steps:sequence([{key,input:fromInput}])}));
rules.push(adjustment,...more.subrules);
const index=[],staticPlans=new Map();
const keyFor=d=>d.row?"talent."+d.row:"subclass."+d.n;
const signature=commands=>JSON.stringify(commands);
const prepared=new Set(["use","slot","input","number","element"]);
// Resolve all finite choices into independently executable programs. Foundry
// still rolls the table or asks the player before paying the selected cost.
export function menuVariants(d,path){
 const step=path.steps.find(([key])=>isMenu(key));
 if(!step)return;
 const [key]=step,levels=menuLevels(key);
 const variants=new Map();
 function expand(steps,level,label="",element=null){
   const nested=steps.find(([code])=>isMenu(code));
   if(nested){
     for(const option of concreteOptions(nested[0],nested[1],d,level)){
       expand(steps.flatMap(s=>s===nested?option.steps:[s]),level,label?label+" · "+option.label:option.label);
     }
     return;
   }
   const choice=steps.find(([code,,type])=>["d","a"].includes(code)&&(possibleTypes[type]||type==="element"));
   if(choice){
     const types=possibleTypes[choice[2]]??possibleTypes[steps.find(([code])=>code==="element")?.[1]]??possibleTypes.all;
     for(const type of types)expand(steps.map(s=>s===choice?[s[0],s[1],type,...s.slice(3)]:s),level,label,type);
     return;
   }
   const raw=steps.filter(([code])=>!prepared.has(code));
   const seq=raw.map(s=>recipeCommand(s,!!d.row));
   if(!seq.every(Boolean))throw Error("Comando menù non disponibile · "+label);
   const sig=signature(seq);
   if(!variants.has(sig))variants.set(sig,{steps:raw,seq,label,level,element});
 }
 for(const level of levels)expand(path.steps,level);
 return [...variants.values()];
}
const variantRules=new Map();
function selectProgram(id,indices,programs){
 const option=ref("input.option");
 const steps=[guard(calc("includes",indices,option))];
 if(indices.length>120){
   for(let i=0;i<indices.length;i+=120){
     const subset=indices.slice(i,i+120);
     const program=id+".part"+i;
     selectProgram(program,subset,programs);
     steps.push(operation("program.run",{program,input:{option}},"selected"+i,calc("includes",subset,option)));
     steps.push(operation("return",{value:ref("selected"+i)},null,calc("includes",subset,option)));
   }
 }else{
   for(const n of indices)steps.push(operation("program.run",{program:programs[n],input:{}},"selected"+n,eq(option,n)));
   const values=indices.map(n=>ref("selected"+n));
   const coalesce=parts=>calc("coalesce",...parts);
   const result=values.length<=64?coalesce(values):coalesce([coalesce(values.slice(0,64)),coalesce(values.slice(64))]);
   steps.push(operation("return",{value:result}));
 }
 rules.push({id,on:id.includes(".part")?"recipe.variant":"recipe.resolve",steps});
}
function menuPlan(id,variants){
 const options=variants.map(v=>signature(v.seq));
 const programs=variants.map(({seq},n)=>{
   if(!variantRules.has(options[n])){
     const program=id+".option"+n;
     rules.push({id:program,on:"recipe.variant",steps:sequence(seq)});
     variantRules.set(options[n],program);
   }
   return variantRules.get(options[n]);
 });
 selectProgram(id,variants.map((_,n)=>n),programs);
 staticPlans.set(id,{options});
 return true;
}
for(const d of [...subclassData,...talentData]){
 if(!d.recipe)continue;
 for(const [branch,path] of branches(d.recipe).entries()){
   const source=keyFor(d),pending=[],requires=d.cost?["cost"]:[],commands=[],choices=[];
   for(const step of path.steps){
     const [key,,type]=step;
     if(prepared.has(key)){requires.push(key);continue;}
     if(key==="split")requires.push("distribute");
     if(["hd","swap","mistEscape","fluid","balance","weaponDie","cantrip"].includes(key))requires.push(key);
     if(activityKinds.includes(key)||castKinds.includes(key))requires.push("activity");
     if((key==="d"||key==="a")&&(possibleTypes[type]||type==="element")){
       const allowed=possibleTypes[type]??possibleTypes[path.steps.find(s=>s[0]==="element")?.[1]]??possibleTypes.all;
       choices.push({name:"type"+commands.length,n:commands.length,allowed});
       requires.push("damageType");
     }
     const command=recipeCommand(step,!!d.row);
     if(command)commands.push(command);else pending.push(key);
   }
   let id=null;
   const candidate="recipe."+source+"."+(branch+1);
   const variants=menuVariants(d,path);
   if(variants&&menuPlan(candidate,variants)){
     id=candidate;
     requires.push("menu");
     pending.length=0;
   }else if(commands.length&&!pending.length){
     id=candidate;
     const selected=commands.slice(),guards=[];
     for(const {name,n,allowed} of choices){
       const type=ref("input."+name);
       guards.push(guard(calc("includes",allowed,type)));
       selected[n]={...commands[n],input:{...commands[n].input,y:type}};
     }
     rules.push({id,on:"recipe.resolve",steps:[...guards,...sequence(selected)]});
     staticPlans.set(id,{signature:signature(selected),choices});
   }
   const options=variants&&id?variants.map(({label,level,element})=>({label,level,element})):null;
   index.push({source,edition:d.edition,identifier:d.id,branch:branch+1,label:path.label,id,requires,pending,options});
 }
}
import {buildSetup,menuLevels} from "./recipes-setup.mjs";
buildSetup({data:[...subclassData,...talentData],rules,index,keyFor,recipeCommand,sequence,preparedRecipe,activityKinds,castKinds});
export const recipeIndex=Object.freeze(index);
export function preparedRecipe(d,commands,branch){
 const id="recipe."+keyFor(d)+"."+branch;
 const rule=staticPlans.get(id);
 if(!rule)return;
 if(rule.options){
   const option=rule.options.indexOf(signature(commands));
   return option<0?null:{id,input:{option}};
 }
 const input={},selected=commands.slice();
 for(const {name,n,allowed} of rule.choices){
   const value=selected[n]?.input?.y;
   if(!allowed.includes(value))return;
   input[name]=value;
   selected[n]={...selected[n],input:{...selected[n].input,y:ref("input."+name)}};
 }
 return rule.signature===signature(selected)?{id,input}:null;
}
export const plans=compile(rules);
