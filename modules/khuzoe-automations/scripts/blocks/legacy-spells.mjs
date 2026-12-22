import {compile, ref, calc} from "./core.mjs";

const i = key => ref("input." + key);
const step = (op, args = {}, as, when) => ({op,args,...(as ? {as} : {}),...(when ? {when} : {})});
const guard = (test, otherwise) => step("guard",{test,...(otherwise !== undefined ? {otherwise} : {})});
const set = (as,value) => step("set",{value},as);
const result = value => step("return",{value});
const eq = (a,b) => calc("eq",a,b);
const positive = n => calc("gt",n,0);
const valid = (value,options) => calc("includes",options,value);
const pick = (test,a,b) => calc("if",test,a,b);
const not = value => calc("not",value);
const and = (...values) => calc("and",...values);
const sub = (a,b) => calc("sub",a,b);
const floorZero = n => calc("max",0,n);
export const rules = [];
export const links = {};
function add(id,on,...steps) {
  const name = "legacy."+id;
  (links["spell.2014."+id.split(".")[0]] ??= []).push(name);
  rules.push({id:name,on,steps});
}

add("blight.target","save.prepare",
  set("plant",eq(i("kind"),"plant")),
  result({immune:valid(i("kind"),["undead","construct"]),maximize:ref("plant"),disadvantage:ref("plant"),seconds:6}));
add("charm-person","spell.prepare",
  set("extra",floorZero(sub(i("level"),i("base")))),
  result({maximum:calc("add",1,ref("extra")),advantage:and(i("combatant"),i("enemy")),seconds:6}));
const elements = ["acid","cold","fire","lightning","poison","thunder"];
add("chromatic-orb","damage.prepare",
  step("choice.pick",{options:elements,prompt:"Tipo di danno",labels:"damageTypes"},"type"),
  guard(valid(ref("type"),elements),null),
  result({type:ref("type"),autoRollDamage:"always"}));
add("blade-ward","damage.before",
  guard(and(i("weapon"),not(i("resisted")),valid(i("type"),["bludgeoning","piercing","slashing"])),0),
  result(calc("ceil",calc("div",floorZero(i("amount")),2))));
add("lightning-lure","damage.before",
  step("target.distance",{wallsBlock:true},"distance",i("failed")),
  set("pull",calc("min",10,floorZero(sub(calc("coalesce",ref("distance"),0),5)))),
  step("movement.slide",{feet:ref("pull"),toward:true},null,positive(ref("pull"))),
  step("target.distance",{wallsBlock:true},"after"),
  step("damage.negate",{},null,calc("gt",ref("after"),5)));
add("booming-blade","spell.scale",
  set("extra",calc("add",...[5,11,17].map(level=>pick(calc("gte",i("level"),level),1,0)))),
  result({initial:ref("extra"),movement:calc("add",ref("extra"),1),type:"thunder",sides:8}));
add("booming-blade.move","token.moved",
  guard(not(calc("or",i("forced"),i("teleport")))),
  step("choice.confirm",{voluntary:true,feet:5},"willing"), guard(ref("willing")),
  step("activity.roll",{sides:8,consume:false},"rolled"),
  guard(calc("ne",ref("rolled"),null)), guard(ref("rolled"),false),
  step("effect.remove"), result(true));
const attack = calc("or",eq(i("type"),"attack"),valid(i("action"),["mwak","rwak","msak","rsak"]));
add("sanctuary","target.before",
  guard(not(i("area")),"allow"),
  guard(calc("or",attack,and(i("spell"),valid(i("type"),["save","damage"]))),"allow"),
  step("save.roll",{ability:"wis",consume:false},"success"),
  guard(calc("ne",ref("success"),null),"abort"),
  result(pick(ref("success"),"allow","retarget")));
add("sanctuary.end","activity.after",
  guard(calc("or",attack,i("hostileSpell"),i("dealtDamage"))),
  step("effect.remove"));
add("aura-of-vitality","healing.prepare",
  guard(positive(i("targets")),"targets"),
  step("effect.active",{},"active"),
  guard(ref("active"),"source"),
  step("target.commit"),result("ok"));
add("aura-of-life","turn.start",
  guard(and(eq(i("hp"),0),not(i("dead")))),
  step("healing.grant",{amount:1}));
add("circle-of-power","damage.before",
  guard(and(i("magic"),i("saved"),eq(i("onSave"),"half")),0),
  result(floorZero(calc("add",i("damage"),i("temporary")))));
add("guardian-of-faith","damage.after",
  guard(and(not(i("duplicate")),calc("lt",i("spent"),60)),null),
  set("total",calc("min",60,calc("add",i("spent"),i("damage")))),
  result({total:ref("total"),dismiss:eq(ref("total"),60)}));
add("death-ward","damage.before",
  guard(and(positive(i("oldHP")),calc("lte",i("newHP"),0))),
  set("hpDamage",floorZero(sub(i("damage"),i("temporary")))),
  set("prevent",floorZero(sub(ref("hpDamage"),floorZero(sub(i("oldHP"),1))))),
  step("damage.prevent",{amount:ref("prevent")},null,positive(ref("prevent"))),
  step("effect.remove"));
for (const [id,label,action] of [
  ["gaseous-form","Termina Gaseous Form",false],
  ["death-ward","Death Ward: annulla morte istantanea senza danno",false],
  ["tashas-caustic-brew","Rimuovi l’acido",true],
  ["rimes-binding-ice","Rompi il ghiaccio",true],
  ["hypnotic-pattern","Scuoti la creatura",true]
]) {
  const eligible = and(i("active"),calc("or",action,i("self")));
  add(id+".release","effect.options",guard(eligible,null),result({label,action}));
  add(id+".end","effect.release",guard(eligible,false),
    ...(action ? [step("action.use",{type:"action",cost:1},"used"),guard(ref("used"),false)] : []),
    step("effect.remove"),result(true));
}
add("crown-of-stars","spell.cast",
  set("upcast",floorZero(sub(calc("min",9,i("level")),7))),
  result({motes:calc("add",7,calc("mul",2,ref("upcast"))),seconds:3600}));
add("crown-of-stars.light","resource.changed",
  set("strong",calc("gte",i("motes"),4)),
  result({bright:calc("mul",i("units"),pick(ref("strong"),30,0)),
    dim:calc("mul",i("units"),pick(ref("strong"),60,pick(positive(i("motes")),30,0)))}));
const wallHeights=[20,15,10,5];
add("wall-of-fire.geometry","area.configure",result({
  thickness:1,depth:10,baseLevel:4,defaultDc:10,
  lengths:[60,55,50,45,40,35,30,25,...wallHeights],diameters:wallHeights,heights:wallHeights
}));
add("wall-of-fire","region.trigger",
  guard(not(i("duplicate")),false),
  step("activity.roll",{level:calc("max",4,i("level")),autoDamage:true,fast:true},"rolled"),
  guard(ref("rolled"),false),
  step("turn.record",{},null,i("inTurn")), result(true));
add("create-bonfire","spell.cast",
  guard(i("cast"),false),
  step("region.resolve",{},"region"),guard(ref("region"),false),
  step("concentration.active",{},"active"),guard(ref("active"),false),
  step("concentration.link",{dependent:"region"},"linked"),result(ref("linked")));

for(const [id,seconds] of [["sanctuary",60],["death-ward",28800]]){
  add(id+".cast","spell.target",step("effect.remove",{previous:true},null,i("existing")),
    step("effect.apply",{seconds,stack:false}));
}
for(const [id,seconds,aura,unhide] of [
  ["aura-of-life",600,true,[]],["circle-of-power",600,true,[]],
  ["aura-of-vitality",60,false,["aura-of-vitality-healing"]]
]){
  add(id+".cast","spell.cast",step("effect.start",{seconds,aura,unhide,concentration:true}));
  if(aura)add(id+".enter","area.enter",result({
    seconds:calc("max",1,calc("coalesce",i("remaining"),seconds)),
    resistance:id==="aura-of-life"?"necrotic":null
  }));
}
add("aura-of-life.protect","effect.before",
  guard(and(i("maximum"),calc("lt",i("value"),0))),result({replace:0,restore:true}));
add("circle-of-power.save","save.prepare",
  guard(calc("or",i("spell"),i("magical"))),result({label:"Circle of Power: magia o effetto magico",type:"advantage"}));
add("guardian-of-faith.cast","spell.cast",
  step("summon.create",{seconds:28800,dismissAtZero:false,spent:0}),
  step("summon.place",{index:0},"placed"),step("summon.cleanup",{},null,not(ref("placed"))));
add("guardian-of-faith.trigger","token.move",
  guard(and(not(i("duplicate")),calc("lt",i("spent"),60))),
  step("activity.roll",{dc:i("dc"),consume:false},"rolled"),guard(ref("rolled"),false),
  step("damage.observe",{type:"radiant"}));
add("crown-of-stars.balance","resource.read",result(floorZero(sub(i("maximum"),i("spent")))));
add("crown-of-stars.end","resource.changed",
  result(calc("or",i("expired"),calc("lte",i("expires"),i("time")),and(i("rolled"),not(i("motes"))))));
add("crown-of-stars.use","activity.use",
  guard(i("available"),"non ci sono stelle disponibili. Lancia prima l'incantesimo."),
  guard(calc("or",eq(i("targets"),null),eq(i("targets"),1)),"seleziona una sola creatura o un oggetto."));
add("grease.move","area.trigger",
  set("end",and(eq(i("phase"),"end"),i("turn"))),
  guard(not(and(ref("end"),i("seen")))),
  step("save.roll",{ability:"dex",dc:i("dc")},"saved"),guard(calc("ne",ref("saved"),null),false),
  step("condition.apply",{status:"prone"},null,not(ref("saved"))),
  step("turn.record",{},null,ref("end")),result(true));
export const plans = compile(rules);
