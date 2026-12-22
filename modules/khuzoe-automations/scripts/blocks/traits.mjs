import {compile,calc,ref} from "./core.mjs";

const test=(key)=>ref("input."+key);
const eq=(a,b)=>calc("eq",a,b);
const all=(...xs)=>calc("and",...xs);
const either=(...xs)=>calc("or",...xs);
const present=id=>calc("includes",test("features"),id);
const pick=(ok,a,b)=>calc("if",ok,a,b);
const end=value=>({op:"return",args:{value}});
const rule=(id,on,...steps)=>({id:"trait."+id,on,steps});
const value=(id,on,v)=>rule(id,on,end(v));
const level=test("level");
const tier=calc("add",2,level);
const base=eq(test("model"),"infiltrator");
export const checks=["masters-flourish","great-stature","master-of-runes","runic-juggernaut","salvaculo-ragionato"];
export const rules=[
  ...checks.map(key=>value(key,"feature.check",present(key))),
  value("aura-of-protection","aura.prepare",{range:test("range"),bonus:calc("max",1,test("charisma"))}),
  value("aura-of-courage","aura.prepare",{range:test("range"),bonus:0}),
  value("powered-steps","movement.prepare",pick(all(base,calc("not",test("otherSteps"))),5,0)),
  value("dampening-field","check.prepare",base),
  value("improved-abjuration","check.prepare",pick(all(present("improved-abjuration"),calc("gt",test("proficiency"),0)),test("proficiency"),0)),
  value("confirm","damage.confirm",pick(either(test("sameActor"),test("aborted")),null,
    pick(all(calc("lt",test("loss"),0),test("magic"),test("healing"),calc("gt",level,0),present("blessed-healer")),"blessed",
    pick(all(calc("gt",test("old"),0),eq(test("after"),0),calc("gt",test("loss"),0),
      present("dark-ones-blessing"),test("enemy"),calc("gt",test("warlock"),0)),"dark",null)))),
  value("element-hit","attack.damage",pick(all(test("hit"),eq(test("activity"),"attack"),eq(test("mode"),"melee"),
    calc("not",test("internal")),calc("includes",["acid","cold","fire","lightning","thunder"],test("element")),
    calc("includes",[1,2,3,4,5,6,7,8,9],level),
    either(calc("not",test("combat")),all(test("ownTurn"),calc("not",test("sameTurn"))))),
    {count:level,sides:6,type:test("element"),properties:["mgc"]},null)),
  value("element-end","attack.complete",all(test("completed"),calc("not",test("aborted")),test("rolled"),test("live"))),
  rule("healing","healing.prepare",
    {op:"guard",args:{test:calc("not",either(eq(test("magic"),false),calc("lte",level,0))),otherwise:{}}},
    {op:"set",as:"zero",args:{value:present("circle-of-mortality")}},
    end({bonus:pick(present("disciple-of-life"),tier,0),
      max:either(present("supreme-healing"),all(ref("zero"),test("allAtZero"))),
      zero:ref("zero"),blessed:present("blessed-healer")})),
  value("blessed-healer","healing.confirmed",{type:"healing",value:tier}),
  value("dark-ones-blessing","enemy.defeated",{type:"temphp",value:calc("max",1,calc("add",level,test("charisma")))}),
  value("damage","damage.prepare",
    pick(all(present("empowered-evocation"),eq(test("school"),"evo"),eq(test("class"),"wizard")),test("int"),
      pick(all(present("potent-spellcasting"),eq(level,0),eq(test("class"),"cleric")),test("wis"),0))),
  value("sculpt-spells","save.exempt",all(either(test("modern"),calc("includes",test("subclassFeatures"),914),present("sculpt-spells")),
    eq(test("school"),"evo"),test("template"),calc("not",test("native")),test("selected"))),
  value("sculpt-target","save.target",all(calc("not",test("source")),test("selected"),test("affected"))),
  rule("maximize","healing.part",
    {op:"guard",args:{test:all(eq(test("type"),"healing"),test("dice"),test("enabled"))}},
    {op:"dice.maximize",args:{},as:"maximum"},
    {op:"guard",args:{test:calc("ne",ref("maximum"),null)}},
    end(calc("max",ref("maximum"),test("value"))))
];
export const plans=compile(rules);
