// Build complete, portable activation graphs from the catalogue. Menu expansion
// happens once. In play only the selected branch is evaluated; none of the
// unselected options can select an activity, reserve a slot or pay a cost.
import {ref as r,calc as c} from "./core.mjs";
import {branches,possibleTypes} from "./recipes-language.mjs";
import {isMenu,menus,concreteOptions} from "./recipes-menus.mjs";
const op=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>op("guard",{test,otherwise:false});
const done=(value=true,when)=>op("return",{value},null,when);
const invoke=(program,input,as,when)=>op("program.run",{program,input},as,when);
const yes=(a,b)=>c("eq",a,b),not=a=>c("not",a),and=(...x)=>c("and",...x);
const exists=a=>c("ne",a,null),has=(a,b)=>c("includes",a,b);
const iff=(...x)=>c("if",...x);
const num=(path,fallback=0)=>c("coalesce",r("input."+path),fallback);
const level=num("stats.L",1);
export const menuLevels=key=>({stelle:[1,10],shot:[1,18],maneuver:[1,10,18],storm:[1,5,10,15,20]})[key]??[1];
const state=(values,when)=>op("context.set",values,null,when);
const notice=(text,when)=>op("message.send",{text,private:true},null,when);
const inRange=(v,a,b)=>and(exists(v),yes(v,c("floor",v)),c("gte",v,a),c("lte",v,b));
const number=(as,label,minimum,when)=>[
 op("number.request",{label,minimum,start:Math.max(minimum,1)},as,when),
 guard(when?c("or",not(when),inRange(r(as),minimum,100000)):inRange(r(as),minimum,100000))
];
const pick=(as,label,choices)=>[op("choice.one",{label,choices},as),guard(has(choices,r(as)))];
const active=name=>[op("flow.active",{},name),guard(r(name))];
const targetNeeded=([key,,tags])=>["f","a","d","cantrip","palm","fearSplit","pole","unarmed","weaponDie"].includes(key)||key==="b"&&/\b(charmed|stunned|blinded|poisoned|frightened|incapacitated|restrained|vulnerable)\b/.test(tags);
const styles={interception:"Riduzione>reduce 1d10+B",protection:"Protezione>b 6 defence",unarmed:"Colpo>unarmed|Lotta>d 1d4 bludgeoning",two:"Seconda arma>b 6 offhand"};
const abilityChoices=d=>d.select&&(!d.ability||d.ability==="score")&&/\b(f|a|M|V|fearSplit|mythal|genie|mistEscape|grant)\b/.test(d.recipe);
const dice=[4,6,8,10,12,20];

function payment(code,X,previous){
 if(!code||code==="free")return previous;
 const [pool,amount="1"]=code.split(".");
 return {pool,amount:amount==="X"?X:Number(amount)};
}
function selectPrograms(labels,ids,selected){
 const steps=[guard(has(ids.map((_,k)=>k),selected))];
 for(const [k,id] of ids.entries())steps.push(invoke(id,r("input"),"option"+k,yes(selected,k)));
 const results=labels.map((_,k)=>r("option"+k));
 steps.push(done(results.length<=64?c("coalesce",...results):c("coalesce",c("coalesce",...results.slice(0,64)),c("coalesce",...results.slice(64)))));
 return steps;
}
function menuSelection(d,key,param,labels){
 const k=r("index"),steps=[];
 if(key==="chaos"||key==="mythal"){
   const mythal=key==="mythal",v=r("roll");
   steps.push(op("dice.roll",{count:1,sides:mythal?20:4,label:mythal?"Mythal":"Fiammata"},"roll"),guard(inRange(v,1,mythal?20:4)));
   if(mythal)steps.push(...number("magic","Livello della magia che ha provocato la reazione",0,c("lt",v,3)),state({number:r("magic")},exists(r("magic"))));
   return [steps,mythal?c("add",...[3,8,11,14,18,20].map(t=>iff(c("gte",v,t),1,0))):c("sub",v,1)];
 }
 if(key==="storm"||Object.hasOwn(menus,key)||param==="choose"){
   const label=key==="storm"?"Ambiente":param==="choose"?"Manifestazione":"Scegli l’effetto";
   return [[op("choice.index",{label,labels},"index")],k];
 }
 if(key==="elixir"){
   steps.push(op("choice.index",{label:"Elisir",labels:["Casuale",...labels]},"elixir"),guard(inRange(r("elixir"),0,labels.length)));
 }
 const random=key==="elixir"?yes(r("elixir"),0):undefined;
 const sides=key.startsWith("tale")?num("stats.J",6):key==="surge"&&!param?.includes("barbarian")?100:labels.length;
 const rolled=[];
 for(let n=0;n<(key==="tale2"||param?.includes("double")?2:1);n++){
   const name="die"+n,v=r(name);
   steps.push(op("dice.roll",{count:1,sides},name,random));
   const valid=inRange(v,1,sides);
   steps.push(guard(random?c("or",not(random),valid):valid));
   const offset=c("sub",v,1);
   rolled.push(sides===100?c("floor",c("div",offset,100/labels.length)):offset);
 }
 const indices=rolled.length===1?rolled:iff(yes(...rolled),labels.map((_,n)=>n),rolled);
 steps.push(op("choice.index",{labels,indices,label:"Applica il risultato sui destinatari scelti"},"index",random));
 const valid=has(indices,k);
 steps.push(guard(random?c("or",not(random),valid):valid));
 return [steps,random?iff(random,k,c("sub",r("elixir"),1)):k];
}
function slotSetup(){
 const paid=r("input.prepaid"),unknown=and(paid,not(num("level")));
 return [...number("spent","Livello dello slot già speso",1,unknown),
   op("slot.select",{},"slot",not(paid)),
   notice("Nessuno slot disponibile.",and(not(paid),r("slot.empty"))),
   op("set",{value:iff(paid,iff(unknown,r("spent"),num("level")),r("slot.rank"))},"rank"),
   guard(inRange(r("rank"),1,100000)),state({number:r("rank")})];
}
function hdSetup(mode){
 const channel=mode==="channel";
 return [op("hitDice.select",{sides:dice,minimum:1,maximum:100,program:"recipe.hitDie",healing:["healing","sun"].includes(mode)},"count"),
   notice("Nessun dado vita di classe trovato.",yes(r("count"),0)),guard(r("count")),
   ...channel?[...pick("channel","Tipo del danno aggiuntivo",possibleTypes.all),state({prepared:{type:r("channel")}})]:[]];
}
function setupSteps(d,path,ctx,id,parameters){
 const {activityKinds,castKinds}=ctx;
 const steps=[...active("ready")],choices=[],commands=[];
 let X=0,element=null,stock=payment(d.cost,X,null),slot=false,rune=null;
 if(path.label)steps.push(state({caption:path.label}));
 for(const [n,step] of path.steps.entries()){
   const [key,x,y]=step,name="answer"+n,v=r(name);
   if(key==="caption"){
     steps.push(state({caption:x}));
     if(y==="stelle"&&["Dardo","Cura"].includes(x))stock=null;
     if(y==="rune")rune=x;
     continue;
   }
   if(key==="use"){stock=payment(x,X,stock);continue;}
   if(key==="slot"){
     slot=true;steps.push(...slotSetup());X=r("rank");continue;
   }
   if(key==="input"||key==="number"){
     const minimum=key==="number"&&d.n!==700?1:0;
     steps.push(...number(name,d.hint??(key==="input"?"Importo di riferimento":"Punti o dadi da spendere"),minimum),state({number:v}));
     X=v;continue;
   }
   if(key==="alreadyAsked"){X=r("input.number");continue;}
   if(key==="element"||key==="cantrip"){
     steps.push(...pick(name,"Tipo di danno",possibleTypes[x]??possibleTypes.all),state({element:v}));
     element=v;
     if(key==="element")continue;
     steps.push(...number("cantrip","Danno totale del trucchetto",0));
     X=r("cantrip");
     steps.push(state({number:X,prepared:{element,number:X}}));
   }
   if(key==="split")steps.push(invoke("recipe.distribute",{formula:x,mode:y??null},name),guard(v));
   if(key==="balance")steps.push(...number(name,"Risultato naturale del d20",1),state({prepared:{die:v}}));
   if(key==="weaponDie")steps.push(...pick("sides","Dado di danno",dice),...pick("weaponType","Tipo di danno",possibleTypes.physical),state({prepared:{sides:r("sides"),type:r("weaponType")}}));
   if(key==="fluid")steps.push(op("actor.choose",{label:"Forma per i PF temporanei",visible:true,field:"hp"},name),guard(exists(v)),state({prepared:{maximum:v}}));
   if(key==="swap"){
     steps.push(op("token.snapshot",{},"group"),op("set",{value:and(r("group.sameScene"),r("group.owned"),c("gte",r("group.count"),2))},"valid"),
       notice("Per lo scambio servono token modificabili sulla stessa scena. Il GM può spostarli.",not(r("valid"))),guard(r("valid")),
       op("choice.confirm",{label:"Conferma scambio o rotazione delle posizioni",text:r("group.names")},"swap"),guard(r("swap")));
   }
   if(key==="hd")steps.push(...hdSetup(x));
   if(activityKinds.includes(key)){
     const weapon=["attack","multi","command"].includes(key);
     const names=key==="spcheck"?["counterspell","dispelmagic"]:key==="sp"?x?.split(",")??d.spells??[]:[];
     const filter={companion:key==="command",weapon,form:key==="form",school:key==="castschool"&&x!=="any"?x:null,names,upcast:y??null,program:"recipe.activityEligible"};
     steps.push(op("activity.select",filter,name),guard(exists(v)));
     if(key==="form")stock=null;
     if(key==="psionic")stock=iff(c("gt",v,0),{pool:"sorcery",amount:v},stock);
   }
   if(castKinds.includes(key)||key==="mistEscape"){
     steps.push(op("spell.prepare",{kind:key==="mistEscape"?"freecast":key,row:d.row,stock,program:"recipe.spellEligible"},name),guard(v));
     stock=null;
   }
   if((key==="d"||key==="a")&&(possibleTypes[y]||y==="element")){
     if(possibleTypes[y])steps.push(...pick(name,"Tipo di danno",possibleTypes[y]));
     const value=possibleTypes[y]?v:element;
     if(!value)throw Error("Tipo di danno non disponibile · "+id);
     choices.push({at:commands.length,value,types:possibleTypes[y]??possibleTypes[path.steps.find(s=>s[0]==="element")?.[1]]??possibleTypes.all});
   }
   commands.push(step);
 }
 if(commands.some(targetNeeded))steps.push(op("choice.confirm",{label:"Nessun bersaglio esplicito",text:r("input.selfLabel")},"self",not(r("input.explicit"))),guard(c("or",r("input.explicit"),r("self"))));
 steps.push(...active("confirmed"));
 if(stock){
   steps.push(op("set",{value:stock},"cost"),
     {...op("resource.pay",{pool:r("cost.pool"),amount:r("cost.amount")},"paid",r("cost.amount")),rollback:"resource.refund"},
     guard(c("or",not(r("cost.amount")),r("paid"))));
 }
 if(slot)steps.push(op("slot.exchange",{delta:-1},"exchanged",not(r("input.prepaid"))),notice("Lo slot è cambiato. Controlla la scheda.",and(not(r("input.prepaid")),not(r("exchanged")))),guard(c("or",r("input.prepaid"),r("exchanged"))));
 if(rune){
   steps.push(op("choice.read",{key:"runes"},"used"),op("set",{value:has(r("used"),rune)},"known"),
    notice("Runa già segnata in questo riposo · "+rune,r("known")),op("choice.append",{key:"runes",value:rune},null,not(r("known"))));
 }
 if(d.hint)steps.push(notice(d.hint));
 steps.push(...active("committed"),{...op("flow.commit",{},"acceptedCommit"),...(stock?{commit:true}:{})},
   guard(c("ne",r("acceptedCommit"),false)));
 steps.push(invoke(id,parameters(commands,choices),"resolved"),done(r("resolved")));
 return steps;
}

function nestedInput(commands,choices,resolve){
 if(!choices.length)return resolve(commands);
 const [{at,value,types},...rest]=choices;
 return types.reduceRight((fallback,type)=>{
   const next=commands.map((step,n)=>n===at?[step[0],step[1],type,...step.slice(3)]:step);
   return iff(yes(value,type),nestedInput(next,rest,resolve),fallback);
 },null);
}
function prepare(ctx,d,path,id,record){
 const menu=path.steps.find(([key])=>isMenu(key));
 if(!menu){
   const parameters=(commands,choices)=>{
     if(!record.options)return Object.fromEntries(choices.map(({at,value})=>["type"+at,value]));
     return nestedInput(commands,choices,raw=>{
       const plan=ctx.preparedRecipe(d,raw.map(step=>ctx.recipeCommand(step,!!d.row)),record.branch);
       if(!plan)throw Error("Variante non disponibile · "+id+" · "+JSON.stringify(raw));
       return plan.input;
     });
   };
   ctx.add(id,setupSteps(d,path,ctx,record.id,parameters));
   return;
 }
 const [key,param]=menu,levels=menuLevels(key),steps=[];
 let input=r("input");
 const early=path.steps.slice(0,path.steps.indexOf(menu)).find(s=>s[0]==="number");
 if(early){
   steps.push(...number("count",d.hint??"Punti o dadi da spendere",1),state({number:r("count")}));
   // Pass only the scalar context to the expanded child, never a document.
   input={number:r("count"),explicit:r("input.explicit"),selfLabel:r("input.selfLabel"),stats:r("input.stats"),prepaid:r("input.prepaid"),level:r("input.level")};
 }
 if(key==="maneuver"||key==="rune")steps.push(state({dc:c("add",8,num("stats.B"),key==="rune"?num("stats.C"):c("max",num("stats.D"),num("stats.S")))}));
 for(const [k,L] of levels.entries()){
   const menuId=id+".level"+L;
   const options=concreteOptions(key,param,d,L);
   const ids=options.map(({label,steps},n)=>{
     const leaf=menuId+".pick"+n;
     prepare(ctx,d,{label:path.label,steps:path.steps.flatMap(s=>s===menu?[["caption",label,key],...steps]:s===early?[["alreadyAsked"]]:[s])},leaf,record);
     return leaf;
   });
   const labels=options.map(o=>o.label);
   const [prompt,selected]=menuSelection(d,key,param,labels);
   ctx.add(menuId,[...prompt,...selectPrograms(labels,ids,selected)]);
   const match=k===levels.length-1?undefined:c("lt",level,levels[k+1]);
   steps.push(invoke(menuId,input,"choice"+L,match),done(r("choice"+L),match));
 }
 ctx.add(id,steps);
}
function selector(d,labels,ids){
 if(labels.length===1)return [invoke(ids[0],r("input"),"result"),done(r("result"))];
 return [op("choice.index",{label:d.hint??"Scegli l’effetto",labels},"branch"),...selectPrograms(labels,ids,r("branch"))];
}
function entry(ctx,d,id,records){
 const steps=[...active("available")];
 if(d.row){
   const asks=abilityChoices(d);
   if(asks){
     const label="Caratteristica di riferimento · il punteggio resta invariato";
     steps.push(op("ability.select",{label,allowed:d.select.from,preferred:r("input.stat")},"ability",not(r("input.score"))),guard(c("or",r("input.score"),has(d.select.from,r("ability")))));
   }
   steps.push(op("ability.apply",{stat:asks?c("coalesce",r("ability"),r("input.stat")):r("input.stat"),fixed:d.ability==="fixed14"?14:null,weapon:[49,64].includes(d.row)}));
 }
 if([776,1124].includes(d.n)){
   steps.push(op("effect.count",{tag:"bastion"},"wards"),
    op("choice.index",{label:"Bastione della Legge",labels:["Usa i dadi esistenti","Crea una nuova protezione"]},"mode",r("wards")),
    guard(c("or",not(r("wards")),has([0,1],r("mode")))),
    op("effect.each",{tag:"bastion",program:"recipe.ward"},"used",yes(r("mode"),0)),done(false,yes(r("mode"),0)));
 }
 if(d.row===73){
   for(const [style,recipe] of Object.entries(styles)){
     const paths=branches(recipe),labels=["Scegli stile"],ids=[records[0].setup];
     for(const [n,path] of paths.entries()){
       const action=id+"."+style+n,setup=action+".setup";
       ctx.add(action,ctx.sequence(path.steps.map(s=>ctx.recipeCommand(s,true))));
       prepare(ctx,d,path,setup,{id:action});
       labels.push(path.label);ids.push(setup);
     }
     ctx.add(id+"."+style,selector(d,labels,ids));
     const test=yes(r("input.style"),style);
     steps.push(invoke(id+"."+style,r("input"),style,test),done(r(style),test));
   }
 }
 ctx.add(id,[...steps,...selector(d,records.map(m=>m.label),records.map(m=>m.setup))],"recipe.use");
}
function primitives(add){
 add("recipe.ward",[
   ...number("dice",r("input.label"),1),guard(c("lte",r("dice"),r("input.pool"))),
   op("effect.discard",{},null,yes(r("dice"),r("input.pool"))),
   op("effect.set",{dice:c("sub",r("input.pool"),r("dice"))},null,c("lt",r("dice"),r("input.pool"))),
   op("dice.roll",{count:r("dice"),sides:8},"reduction"),
   notice("Nessun danno da assorbire.",not(r("reduction"))),
   op("target.each",{program:"recipe.adjust",input:{maximum:r("reduction"),half:false,ward:false,transfer:false}},null,r("reduction")),done()
 ]);
 const n=r("input.n"),sides=r("input.sides"),heal=r("input.healing");
 add("recipe.hitDie",[guard(inRange(n,num("minimum",1),num("maximum",100))),guard(has(dice,sides)),
   done({count:n,sides,fixed:iff(and(heal,r("input.maximize")),c("mul",n,sides),null),floor:iff(and(heal,r("input.minimumThree")),3,null)})]);
 const name=r("input.name"),id=r("input.id"),names=r("input.names"),weapon=r("input.weapon");
 add("recipe.activityEligible",[done(and(not(r("input.same")),not(r("input.origin")),iff(r("input.form"),yes(id,"wildshape"),iff(weapon,r("input.attack"),and(
   yes(r("input.type"),"spell"),c("or",not(c("length",names)),has(names,id),has(names,name)),
   c("or",not(r("input.school")),yes(r("input.school"),r("input.itemSchool"))))))))]);
 const kind=r("input.kind"),known=has(names,id);
 const row=r("input.row"),base=num("base"),spell=(n,k)=>and(yes(row,n),yes(id,k)),greater=(n,k,mark)=>and(spell(n,k),has(r("input.owned"),mark)),is=k=>yes(kind,k);
 const fixed=r("input.fixed"),open=r("input.open"),gate=r("input.gate");
 add("recipe.spellCandidate",[
   guard(c("or",fixed,and(exists(open),c("or",not(c("length",open)),has(open,base))))),
   done({future:and(fixed,exists(gate),c("gt",gate,level))})
 ]);
 add("recipe.grantPolicy",[done({
   prepare:iff(r("input.expanded"),yes(row,258),not(has([43,93],row))),
   source:iff(yes(row,149),"paladin",iff(yes(row,150),"ranger",null)),
   remember:has(["mental","score"],r("input.ability"))
 })]);
 const free=and(is("freecast"),base,not(c("or",spell(65,"detectmagic"),spell(108,"nondetection"),yes(row,275))));
 const marked=c("or",greater(197,"magicweapon",245),greater(201,"invisibility",249));
 const abilityLevel=iff(is("markSlot"),c("max",base,c("min",5,c("ceil",c("div",level,2)))),
   iff(is("genie"),iff(c("gte",level,17),3,iff(c("gte",level,11),2,1)),iff(marked,3,base)));
 const explicit=r("input.explicit");
 add("recipe.spellEligible",[
   guard(iff(is("genie"),yes(base,1),iff(is("playCard"),r("input.card"),iff(is("ritual"),iff(c("length",names),known,r("input.ritual")),c("or",is("reactspell"),known,has(names,name)))))),
   done({level:abilityLevel,protect:yes(row,267),noConcentration:has([209,236],row),
     limit:iff(free,{max:iff(greater(195,"curewounds",243),num("proficiency",1),1),period:iff(has([6,71,225],row),"sr","lr")},null),
     after:iff(and(explicit,greater(192,"seeinvisibility",240)),{seconds:3600,tags:"seeInvisible"},
       iff(and(explicit,greater(193,"huntersmark",241)),{seconds:3600,tags:"revealed",link:true},
       iff(greater(202,"gustofwind",250),{seconds:60,tags:"fly:60",self:true,link:true},
       iff(yes(row,222),{seconds:3600,tags:"fly:20,regen:10,mistForm",link:true},null))))})
 ]);
 const available=c("lt",r("before"),num("maximum"));
 add("recipe.counter",[
   op("counter.read",{},"before"),op("message.warn",{text:iff(r("input.native"),"Lancio già speso. Risoluzione libera.","Uso già speso. Risoluzione libera, nessun debito aggiuntivo.")},null,not(available)),
   op("action.perform",{},"success"),guard(r("success")),
   op("counter.write",{expected:r("before"),next:c("add",r("before"),1)},null,available),done()
 ]);
 const total=r("input.total"),mode=r("input.mode"),max=r("input.maximum"),hp=r("input.hp");
 add("recipe.distribution.part",[done(c("min",r("input.remaining"),c("max",0,iff(yes(mode,"temp"),
   c("floor",c("div",total,r("input.count"))),c("sub",c("floor",c("div",max,iff(yes(mode,"half"),2,1))),hp)))))]);
 const parts=r("amounts"),value=r("$row");
 add("recipe.distribute",[
   op("dice.roll",{formula:r("input.formula"),label:"Riserva"},"total"),
   op("distribution.choose",{total:r("total"),mode,program:"recipe.distribution.part"},"amounts"),guard(parts),
   op("set",{value:c("fold",parts,{valid:true,total:0},{valid:and(r("$memo.valid"),inRange(value,0,Number.MAX_SAFE_INTEGER)),total:c("add",r("$memo.total"),value)})},"chosen"),
   guard(and(r("chosen.valid"),r("chosen.total"))),op("set",{value:c("gt",r("chosen.total"),r("total"))},"over"),
   op("distribution.confirm",{label:"Conferma la distribuzione oltre la riserva",amount:r("chosen.total"),total:r("total")},"accept",r("over")),
   guard(c("or",not(r("over")),r("accept"))),done()
 ]);
}
export function buildSetup(ctx){
 const add=(id,steps,on="recipe.prepare")=>ctx.rules.push({id,on,steps});
 ctx={...ctx,add};
 primitives(add);
 const bySource=new Map();
 for(const m of ctx.index){
   if(!bySource.has(m.source))bySource.set(m.source,[]);
   bySource.get(m.source).push(m);
 }
 for(const d of ctx.data){
   if(!d.recipe)continue;
   const source=ctx.keyFor(d),records=bySource.get(source),use="recipe.use."+source;
   // The consuming app gets the same static lists, spell gates, score choices,
   // resource definition and hints as the native sheet without parsing text.
   const spec=Object.fromEntries(Object.entries(d).filter(([field])=>!["recipe","pass","event"].includes(field)));
   for(const [k,path] of branches(d.recipe).entries()){
     const record=records[k];
     record.entry=use;
     record.setup="recipe.prepare."+source+"."+record.branch;
     record.cost=d.cost??null;
     record.spec=spec;
     prepare(ctx,d,path,record.setup,record);
   }
   entry(ctx,d,use,records);
 }
}
