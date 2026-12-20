import {compile,ref,calc} from "./core.mjs";
import {rules as lifecycle} from "./spell-lifecycle.mjs";
import {rules as events} from "./spell-events.mjs";
export {spellEventLinks,specialEvent} from "./spell-events.mjs";
export {spellLifecycleIds,tickId} from "./spell-lifecycle.mjs";
import {commandIds} from "./follow.mjs";
import {library} from "../engine/spell-library.mjs";

// A spell is expanded once on load. The resulting programs, including each
// option and each target rule, can be serialized without this module.
export const spellId = id => "spell."+id;
const input = key => ref("input."+key);
const eq = (a,b) => calc("eq",a,b);
const gte = (a,b) => calc("gte",a,b);
const lte = (a,b) => calc("lte",a,b);
const not = a => calc("not",a);
const yes = (...args) => calc("and",...args);
const pick = (a,b,c) => calc("if",a,b,c);
const step = (op,args={},as,when) => ({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard = (test,when) => step("guard",{test},null,when);
const done = (value=true) => step("return",{value});
const die = (formula,label,as,when) => step("dice.roll",{formula,label},as,when);
const apply = (spec,when) => step("effect.apply",spec,null,when);
const clear = statuses => step("condition.clear",{statuses,all:true});
const choose = (options,prompt,as,when) => [
  step("choice.pick",{options,prompt},as,when),
  guard(calc("includes",options,ref(as)),when)
];
const passive = ["statuses","changes","label","seconds","concentration","tick","retaliate","onSpell","tempBound",
  "next","brief","repeat","damageSave","expiry","prone","durations"];
const effect = s => Object.fromEntries(passive.filter(key=>s[key]!==undefined).map(key=>[key,s[key]]));
const fallback = new Set(["move","bookmark","contract","identify","unlock","barbs","backlash","contact","time","lift"]);
const noRepeat = new Set(["harm","flood","prism","divide","hitDice","pool","burst","divine"]);
const level = input("level"),up=input("growth"),hp=input("hp");
const tier = (a,b,c) => pick(gte(level,6),c,pick(gte(level,4),b,a));
const ruleset = [];
function target(id,steps,options={}) {
  ruleset.push({id,on:"spell.target",steps});
  return step("target.each",{program:id,...options});
}

function prism(){
  const steps=[die("1d8",null,"first")];
  const split=eq(ref("first"),8);
  for(const name of ["rayA","rayB"])steps.push(die("1d8rr8",null,name,split));
  for(const name of ["first","rayA","rayB"]){
    const value=ref(name),active=name==="first"?not(split):split;
    ["fire","acid","lightning","poison","cold"].forEach((type,index)=>{
      steps.push(step("roll.resolve",{save:"dex",half:true,damage:[[10,6,type]]},null,yes(active,eq(value,index+1))));
    });
    const check=yes(active,gte(value,6)),saved="saved"+name;
    steps.push(step("save.roll",{ability:"dex",magic:true,dc:input("dc")},saved,check),
      apply({statuses:["restrained"],tick:"stone",seconds:60},yes(eq(ref(saved),false),eq(value,6))),
      apply({statuses:["blinded"],repeat:"wis",seconds:60},yes(eq(ref(saved),false),eq(value,7))));
  }
  return steps;
}

function extra(key,s,id,tag){
  const op=s.mechanic,fx=effect(s);
  const local=(steps,options)=>target(key+".target",steps,options);
  const change=(...values)=>({...fx,changes:[...fx.changes??[],...values]});
  const type=ref("type"+tag);
  switch(op){
  case "identify":return [step("item.identify")];
  case "unlock":return [step("door.unlock")];
  case "move":case "pull":case "lift":return [
    ...(s.scatter?[die("1d100","Esito del teletrasporto")]:[]),
    step("movement.offer",{self:!!s.selfMove,allowEmpty:op==="lift"}),
    ...(op==="lift"?[apply(fx)]:[])
  ];
  case "ice":return [step("roll.resolve",{save:"dex",damage:[[2,6,"cold",1]],group:"originalAndSelected"})];
  case "divine":return [local([step("roll.resolve",{
    damage:[[pick(calc("includes",["undead","fiend"],input("kind")),3,2),8,"radiant",1]]
  })])];
  case "prism":return [local(prism(),{serial:true})];
  case "contact":return [local([
    step("save.roll",{ability:"int",dc:15,magic:true},"saved"),guard(eq(ref("saved"),false)),
    step("roll.resolve",{damage:[[6,6,"psychic"]]}),
    apply({seconds:28800,label:"Follia · fino al riposo lungo",expiry:["longRest"]})
  ],{serial:true})];
  case "burst":return [step("damage.explode",{number:calc("add",1,up),faces:8,type,limit:calc("max",1,input("modifier"))})];
  case "backlash":return [die("{4}d6+@mod","Riduzione del danno")];
  case "drain":return [step("damage.leech",{fraction:0.5})];
  case "barbs":return [die("1d20","Conserva il risultato più basso"),
    step("target.choose",{prompt:"Scegli a chi dare vantaggio.",group:"visible"},"chosen"),guard(ref("chosen")),
    apply({seconds:60,changes:[["attackAdvantage"],["saveAdvantage","all"],["checkAdvantage","all"]],expiry:["1Attack","1Check","1Save"]})];
  case "time":return [die("1d4+1","Turni supplementari","turns"),
    apply({label:["turns",ref("turns")],seconds:calc("mul",6,ref("turns"))})];
  case "suppress":return [step("effect.suspend",{...fx,match:["frightened","charmed"]})];
  case "tether":return [step("effect.pair",fx)];
  case "contract":return [...choose(["Minuti","Ore","Giorni"],"Durata","unit"),
    apply({...fx,seconds:pick(eq(ref("unit"),"Minuti"),600,pick(eq(ref("unit"),"Ore"),3600,86400))})];
  case "jump":return [local([apply({...fx,label:["jump",calc("mul",3,input("strength")),
    calc("max",0,calc("mul",3,calc("add",3,input("strengthMod"))))]})])];
  case "weapon":return [apply(change(["weaponHit",tier(1,2,3)],["weaponDamage",tier(1,2,3)]))];
  case "stride":return [apply(change(["speed",calc("add",20,calc("mul",5,up))]))];
  case "resist":return [apply(change(["trait","dr",type]))];
  case "bane":return [apply({...fx,label:[s.label,type]})];
  case "alias":return [step("choice.text",{prompt:s.label},"text"+tag),apply({...fx,label:[s.label,ref("text"+tag)]})];
  case "observe":return [step("target.locate"),apply(fx)];
  case "anchor":return [apply({...fx,seconds:tier(3600,86400,0),label:[s.label,"CD",calc("add",input("dc"),tier(0,5,10))]})];
  case "bookmark":return [apply({...fx,label:[s.label,ref("linked")]})];
  case "mischief":return mischief();
  case "kill":return [local([guard(lte(hp,100)),step("hp.kill")],{serial:true})];
  case "word":return [local([
    step("hp.kill",{},null,lte(hp,20)),guard(calc("gt",hp,20)),guard(lte(hp,50)),
    apply({statuses:pick(lte(hp,30),["deafened","blinded","stunned"],pick(lte(hp,40),["deafened","blinded"],["deafened"])),
      seconds:pick(lte(hp,30),3600,pick(lte(hp,40),600,60))})
  ],{serial:true})];
  case "threshold":return [local([guard(lte(hp,s.limit)),apply(fx)],{serial:true})];
  case "stable":return [local([guard(yes(eq(hp,0),not(input("dead")),input("deathSaves"))),step("death.set",{failure:0,success:3})],{serial:true})];
  case "divide":return [step("hp.distribute",{points:s.points,type:s.points===120?"temphp":"healing",clear:s.points===120?[]:["blinded","deafened","diseased"]})];
  case "pool":{
    const sleep=id==="sleep";
    return [step("dice.roll",{number:calc("add",sleep?5:6,calc("mul",2,up)),faces:sleep?8:10,label:"Riserva PF"},"budget"),
      step("target.pool",{budget:ref("budget"),sleep}),apply(fx)];
  }
  case "flood":return [step("roll.resolve",{save:"con",half:true,damage:[[5,12,"necrotic"]],exclude:"undead"}),
    local([guard(eq(input("kind"),"undead")),die("5d12","PF temporanei","total"),
      step("hp.temporary",{amount:calc("floor",calc("div",ref("total"),2))})])];
  case "feast":return [die("2d10","PF massimi","bonus"),local([
    clear(["poisoned","diseased"]),apply(change(["maximum",input("amount")])),
    step("health.maximum",{},"after"),step("healing.grant",{amount:calc("min",input("amount"),calc("max",0,calc("sub",ref("after"),input("maximum"))))})
  ],{amount:ref("bonus")})];
  case "harm":return [die("14d6","Necrotico · minimo 1 PF","amount"),
    step("damage.capped",{type:"necrotic",amount:ref("amount"),minimum:1,reduceMaximum:3600})];
  case "hitDice":return [local([step("hitDice.spend",{maximum:calc("max",2,level)})],{serial:true})];
  case "revive":{
    const full=["resurrection","true-resurrection"].includes(id);
    return [local([guard(calc("or",lte(hp,0),input("dead"))),
      step("target.confirm",{prompt:"Riporta in vita"},"accepted"),guard(ref("accepted")),
      clear(["dead","unconscious","dying","poisoned",...(full?["diseased"]:[])]),
      step("hp.reset",{full,amount:1,death:true}),
      ...(["raise-dead","resurrection"].includes(id)?[apply({seconds:345600,label:"Recupero · riduci la penalità dopo un riposo lungo",
        changes:[["allChecks",-4],["allSaves",-4],["attacks",-4]],recovery:4})]:[])
    ],{serial:true})];
  }
  case "greater":case "curse":return [local([step("effect.restore",{curseOnly:op==="curse"})],{serial:true})];
  case "wish":return [local([step("healing.grant",{amount:input("maximum")}),step("condition.restore",{method:"wish"}),
    clear(["blinded","deafened","poisoned","paralyzed","stunned","petrified","charmed","diseased"])],{serial:true})];
  case undefined:return (s.statuses?.length||s.changes?.length||s.tick||s.next||s.label&&!s.area)&&s.tick!=="charge"?[apply(fx)]:[];
  default:throw Error("Meccanica sconosciuta: "+op);
  }
}

function mischief(){
 const n=ref("n");
 return [die("1d4","Scherzo","n"),step("notice.show",{text:"Melassa · terreno difficile fino al turno successivo"},null,eq(n,4)),
   guard(not(eq(n,4))),step("roll.resolve",{save:pick(eq(n,2),"dex","wis"),filter:true}),
   apply({statuses:[pick(eq(n,1),"charmed",pick(eq(n,2),"blinded","incapacitated"))],seconds:6,expiry:["turnStartSource"]})];
}

function stepsFor(id,s,tag){
  const steps=[],add=(...ops)=>steps.push(...ops),type="type"+tag,save="save"+tag;
  if(s.optionalSave)add(...choose(["Consenzienti","Tiro salvezza"],"Bersagli",save,not(input("nativeSave"))));
  const selectSave=s.optionalSave?calc("or",input("nativeSave"),eq(ref(save),"Tiro salvezza")):false;
  if(s.types)add(...choose(s.types,"Tipo di danno",type,s.cast?not(input("nativeParts")):null));
  // These choices happen before collecting targets. A caster fallback on a
  // movement spell must not replace the target of an optional hostile save.
  const self=s.personal||s.caster||s.selfMove?true:fallback.has(s.mechanic)&&!s.cast?not(selectSave):false;
  add(step("target.resolve",{fallback:pick(self,"caster",null),option:tag===""?null:Number(tag),
    type:s.types?ref(type):null},"count"+tag));
  if(s.mechanic==="bookmark")add(step("item.link",{label:s.label,spellOnly:["contingency","linked-glyphs","glyph-of-warding"].includes(id)},"linked"),
    guard(ref("linked")));
  const area=a=>step("area.create",{...a,seconds:s.seconds,level:s.level,focus:!!s.concentration});
  if(s.area)add(area(s.area));
  if(s.lamp)add({...area({radius:2.5,lamp:s.lamp,label:s.label}),when:eq(ref("count"+tag),0)});
  if(s.cast)add(step("roll.cast",{...s.cast,alwaysDamage:!!s.alwaysDamage}));
  if(s.optionalSave)add(step("roll.cast",{save:s.optionalSave},null,selectSave));
  if(s.stepped)add(step("roll.resolve",{damage:[[calc("floor",calc("div",up,2)),8,"force"]],supplement:true},null,
    yes(input("indexedAttack"),gte(up,2))));
  if(s.heal)add(step("roll.health",{formula:s.heal,type:s.healType??"healing"},null,not(calc("or",input("rolled"),input("nativeHeal")))));
  if(s.commands){
    const uses=s.uses==="spirit"?calc("max",2,calc("add",input("modifier"),1)):
      s.uses==="modifier"?calc("max",1,input("modifier")):Number.isInteger(s.uses)?calc("add",s.uses,calc("mul",s.perSlot??0,up)):null;
    const duration=s.mechanic==="anchor"?tier(3600,86400,0):s.seconds;
    const permanent=["glyph-of-warding","symbol","linked-glyphs","drawmijs-instant-summons"].includes(id);
    const seconds=pick(duration,duration,permanent?0:60);
    add(step("action.publish",{commands:s.commands,programs:[...commandIds(s.commands),"follow.settle"],seconds,
      concentration:!!s.concentration,remaining:uses,tick:s.tick==="charge"?"charge":null}));
    if(s.activate)add(step("action.choose",{commands:s.commands,prompt:"Attivazione"},null,calc("gt",ref("count"+tag),0)));
  }
  if(noRepeat.has(s.mechanic))add(guard(not(input("rolled"))));
  add(...extra(spellId(id)+tag,s,id,tag));
  return steps;
}

for(const [id,s] of Object.entries(library)){
  // Scene forms and summons are dispatched by the scene engine before spells.
  if(s.scene)continue;
  const steps=[];
  if(s.options){
    steps.push(...choose(s.options.map(o=>o.label),"Effetto","choice"));
    s.options.forEach((variant,j)=>{
      const active=eq(ref("choice"),variant.label);
      for(const row of stepsFor(id,{...s,...variant},String(j)))
        steps.push({...row,when:row.when?yes(active,row.when):active});
    });
  }else steps.push(...stepsFor(id,s,""));
  steps.push(done());
  ruleset.push({id:spellId(id),on:"spell.resolve",steps});
}
ruleset.push({id:"spell.action.mischief",on:"action.use",steps:mischief()});

export const rules=[...ruleset,...lifecycle,...events];
export const plans=compile(rules);
