import {compile, ref, calc} from "./core.mjs";
import {crushReach} from "./motion.mjs";

// Only JSON values cross the boundary. The host supplies a single actor,
// target and damage record per run. It owns live documents and reservations.
const input = key => ref("input." + key);
const not = value => calc("not", value);
const and = (...tests) => calc("and", ...tests);
const pick = (test,yes,no) => calc("if",test,yes,no);
const guard = (test,otherwise=null) => ({op:"guard",args:{test,otherwise}});
const end = value => ({op:"return",args:{value}});
const set = (as,value) => ({op:"set",as,args:{value}});
const save = (ability,dc) => ({op:"save.roll",as:"save",args:{ability,dc}});
const failed = () => guard(calc("eq",ref("save"),false));
const counter = family => ({op:"counter.advance",as:"reached",args:{family,threshold:2}});
const ally = () => ({op:"target.choose",as:"selected",args:{group:"alliedAuras"}});
const check = (op,as,args={}) => [{op,as,args},guard(ref(as),false)];

const eq=(a,b)=>calc("eq",a,b);
const or=(...x)=>calc("or",...x);
const has=(list,v)=>calc("includes",list,v);
const data=(id,on,value)=>({id,on,steps:[end(value)]});
const alive=and(calc("gt",calc("coalesce",input("hp"),0),0),...["dead","incapacitated","paralyzed","stunned","unconscious"].map(s=>not(has(input("statuses"),s))));
const reaction=and(alive,not(input("spent")),not(and(input("started"),eq(input("combat"),input("spentIn")))));
const permitted=and(calc("gt",input("amount"),0),not(input("transfer")),not(input("unreducible")));
const playing=and(not(input("aborted")),not(input("same")),input("ally"),eq(input("amount"),input("current")));
const connected=or(not(input("native")),and(input("live"),not(input("transferred"))));
const aura=or(input("inside"),and(input("owner"),input("insideOwner")));
const group="alliedAuras";
const applied=pick(input("native"),and(input("applied"),input("included")),input("applied"));
const projected=and(calc("ne",input("hp"),null),calc("ne",input("hpMax"),null),calc("lt",input("hp"),input("hpMax")));
const wounded=pick(input("native"),projected,input("wounded"));
const maximize=pick(input("native"),or(has([true,1,"1"],input("maximumFlag")),
  has(input("effects"),"khuzoe-naniss-maximized-healing"),has(input("expanded"),"beacon-of-hope")),input("maximized"));
const defeated=or(calc("lte",input("hp"),0),input("dead"));
const protect="feat.2014.spirito-elementale-fatato-p-quando-una-creatura-n";
const burst="feat.2014.spirito-elementale-fatato-p-quando-lo-spirito-muo";
const sources=["npc.aura.family","npc.aura.source"];
export const links={
 [protect]:["npc.protect.listen","npc.protect","npc.transfer","npc.conscious"],
 [burst]:["npc.burst.trigger","npc.burst.apply","npc.spirit.retire",...sources],
 "feat.2014.naniss-p-quando-una-creatura-a":["npc.reaction.ready",...sources],
 "weapon.2014.colpo-purificante":sources,
 "weapon.2014.colpo-energico":sources,
 "feat.2014.appeal-to-the-fervent":["npc.reaction.ready","npc.ally"],
 "feat.2014.impenetrable-ego":["npc.ego"]
};

export const rules = [
  data("npc.conscious","actor.inspect",alive),
  data("npc.reaction.ready","reaction.check",reaction),
  data("npc.ally","reaction.candidate",and(not(input("self")),not(input("attacker")),input("ally"),input("conscious"),input("near"))),
  data("npc.ego","defense.adjust",pick(and(input("feature"),input("custom"),calc("ne",input("embedded"),null)),
    calc("sub",pick(input("active"),input("charisma"),0),input("embedded")),0)),
  data("npc.aura.family","aura.group",calc("coalesce",input("explicit"),input("owner"),
    pick(and(input("spirit"),eq(input("leaders"),1)),input("soleLeader"),input("actor")))),
  data("npc.aura.source","aura.coverage",{
    include:or(not(input("source")),eq(input("family"),input("sourceFamily"))),
    allowInactive:and(input("includeInactive"),eq(input("actor"),input("source")))
  }),
  data("npc.protect.listen","damage.inspect",and(permitted,not(input("aborted")),not(input("manual")),input("enabled"))),
  data("npc.protect.target","damage.validate",and(playing,connected,aura)),
  data("npc.burst.trigger","actor.health",{
    explode:and(input("hasExplosion"),calc("lte",input("hp"),0)),
    reset:and(input("hasExplosion"),calc("gt",input("hp"),0),input("saved")),
    dismiss:and(not(input("hasExplosion")),calc("lte",input("hp"),0),or(not(input("native")),input("dead"))),
    cleared:{triggered:false,total:null,completed:[]}
  }),
  data("npc.spirit.retire","summon.retire",{
    ready:and(input("unchanged"),defeated),
    retire:and(input("unchanged"),defeated,input("triggered"))
  }),
  {id:"npc.burst.apply",on:"effect.resolve",steps:[
    {op:"program.run",as:"burst",args:{program:"npc.burst",input:{triggered:input("triggered"),total:input("total")}}},
    guard(ref("burst")),
    {op:"target.each",as:"reported",args:{program:"npc.burst.target",group:ref("burst.group"),includeInactiveSource:ref("burst.includeInactiveSource"),
      input:{total:ref("burst.total"),maximum:ref("burst.maximum"),formula:ref("burst.formula")}}},
    {op:"checkpoint.finish",args:{triggered:true}},
    {op:"healing.summary",when:and(input("native"),ref("reported")),args:{formula:ref("burst.formula"),total:ref("burst.total")}},
    end(true)
  ]},
  {id:"npc.protect",on:"damage.before",steps:[
    guard(permitted,false),
    ...check("reaction.ready","available",{program:"npc.reaction.ready"}),
    ...check("target.valid","eligible",{group,excludeSelf:true,program:"npc.protect.target"}),
    ...check("event.claim","first"),
    ...check("reaction.offer","accepted",{amount:input("amount")}),
    ...check("reaction.ready","stillAvailable",{program:"npc.reaction.ready"}),
    ...check("target.valid","stillEligible",{group,excludeSelf:true,program:"npc.protect.target"}),
    ...check("reaction.reserve","reserved",{kind:"reaction"}),
    // The host releases an uncommitted reservation in finally, even if a
    // participant disconnects or a target moves while the GM is replying.
    ...check("damage.prevent","changed",{amount:input("amount")}),
    {op:"damage.defer",args:{amount:input("amount"),recipient:"source"}},
    end(true)
  ]},
  {id:"npc.transfer",on:"damage.resolved",steps:[
    set("applied",applied),
    {op:"damage.pure",when:and(ref("applied"),input("conscious")),as:"delivered",
      args:{recipient:"source",amount:input("amount"),resolved:true}},
    {op:"damage.pure",when:and(ref("applied"),not(ref("delivered"))),as:"restored",
      args:{recipient:"target",amount:input("amount"),resolved:true}},
    {op:"resource.commit",when:ref("delivered"),args:{kind:"reaction"}},
    {op:"resource.refund",when:not(ref("delivered")),args:{kind:"reaction"}},
    end(pick(not(ref("applied")),"cancelled",pick(ref("delivered"),"applied",pick(ref("restored"),"restored","failed"))))
  ]},

  // One roll for the whole area. The host saves it before processing any
  // recipients, then runs the second rule for each actor under the same lock.
  {id:"npc.burst",on:"actor.defeated",steps:[
    guard(not(input("triggered"))),
    {op:"dice.roll",as:"rolled",when:calc("eq",input("total"),null),args:{formula:"4d6"}},
    set("total",calc("coalesce",input("total"),ref("rolled"))),
    {op:"checkpoint.write",args:{total:ref("total")}},
    end({total:ref("total"),maximum:24,formula:"4d6",group:"alliedAuras",includeInactiveSource:true})
  ]},
  {id:"npc.burst.target",on:"area.target",steps:[
    guard(and(not(input("sameActor")),not(input("completed")))),
    {op:"healing.grant",when:wounded,as:"gained",
      args:{amount:pick(maximize,input("maximum"),input("total")),formula:input("formula")}},
    {op:"checkpoint.complete",args:{}},
    end(calc("coalesce",ref("gained"),0))
  ]},

  // This transition is independent of the hit source. The host persists it
  // under the key (family, attacker, target, turn) and de-duplicates roll IDs.
  {id:"npc.counter",on:"counter.advance",steps:[
    set("hits",calc("add",input("hits"),1)),
    set("reached",and(not(input("fired")),calc("gte",ref("hits"),input("threshold")))),
    end({hits:ref("hits"),reached:ref("reached"),fired:calc("or",input("fired"),ref("reached"))})
  ]},
  {id:"npc.strike",on:"attack.hit",steps:[
    counter("elathel-psychic"),guard(ref("reached")),
    save("int",16),failed(),
    {op:"condition.apply",args:{status:"stunned",seconds:6,expiry:"turnEnd"}}
  ]},
  {id:"npc.crush",on:"attack.hit",steps:[
    guard(input("ownTurn")),counter("elathel-crush"),
    guard(and(ref("reached"),calc("includes",["tiny","sm","med","lg","huge"],input("size")))),
    save("str",input("dc")),failed(),
    {op:"condition.apply",when:not(input("immune")),args:{status:"restrained",seconds:6,expiry:"sourceStart"}},
    {op:"movement.offer",args:{feet:crushReach}}
  ]},
  {id:"npc.purify",on:"attack.hit",steps:[
    counter("naniss-purifying"),end(ref("reached"))
  ]},
  {id:"npc.purify.bonus",on:"counter.reached",steps:[
    save("con",16),
    {op:"save.report",as:"margin",args:{ability:"con",dc:16,success:ref("save")}},
    failed(),ally(),guard(ref("selected")),
    set("maximize",calc("gte",calc("coalesce",ref("margin"),0),5)),
    {op:"healing.maximize",when:ref("maximize"),args:{expiry:"sourceStart",seconds:60}},
    {op:"healing.grant",args:{amount:pick(ref("maximize"),16,"2d8"),maximized:ref("maximize")}}
  ]},
  {id:"npc.purify.heal",on:"damage.applied",steps:[
    guard(calc("gt",input("damage"),0)),ally(),guard(ref("selected")),
    {op:"healing.grant",args:{amount:input("damage")}}
  ]},
  {id:"npc.energy",on:"damage.applied",steps:[
    guard(calc("gt",input("damage"),0)),ally(),guard(ref("selected")),
    {op:"hp.temporary",args:{amount:input("damage")}}
  ]},
  {id:"npc.poison.repeat",on:"turn.end",steps:[
    save("int",16),guard(calc("ne",ref("save"),null),false),
    set("left",calc("max",0,calc("sub",input("remaining"),1))),
    set("done",calc("or",ref("save"),calc("eq",ref("left"),0))),
    {op:"effect.remove",when:ref("done"),args:{}},
    {op:"effect.update",when:not(ref("done")),args:{remaining:ref("left")}}
  ]},
  {id:"npc.follow",on:"initiative.order",steps:[
    guard(calc("ne",input("leader"),null)),
    set("lower",calc("coalesce",input("lower"),calc("sub",input("leader"),1))),
    set("slot",calc("sub",input("leader"),0.01)),
    set("next",pick(calc("gt",ref("slot"),ref("lower")),ref("slot"),
      calc("div",calc("add",input("leader"),ref("lower")),2))),
    guard(and(calc("gt",ref("next"),ref("lower")),calc("lt",ref("next"),input("leader")))),
    end(ref("next"))
  ]}
];

export const plans = compile(rules);
