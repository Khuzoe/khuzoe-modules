import {compile, ref, calc} from "./core.mjs";

// These helpers build plain JSON. A host needs no Foundry objects, formulas
// supplied by players or module-specific callbacks to interpret the programs.
const input = key => ref("input."+key);
const step = (op,args,as,when) => ({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard = test => step("guard",{test});
const result = value => step("return",{value});
const eq = (a,b) => calc("eq",a,b);
const yes = (...args) => calc("and",...args);
const present = key => calc("includes",input("items"),key);
const worn = key => calc("includes",input("worn"),key);
const pace = (mode,value,axes=["walk","fly","swim","climb","burrow"],priority=30) => ({mode,value,axes,priority});
const effect = (key,label,seconds,movement=null,when=null) =>
  step("effect.add",{key,label,seconds,movement},null,when);
const dc = ability => calc("add",8,calc("add",input("proficiency"),input(ability)));
const save = (ability,target) => step("save.roll",{ability,dc:target,magic:true},"save");
const saveResult = (success,failure) => [
  guard(calc("ne",ref("save"),null)),
  step("notice.show",{text:calc("if",ref("save"),success,failure)})
];
const weapon = eq(input("item"),"greatswordofdestruction");
const stepDown = (key,max,otherwise) => calc("if",present(key),max,otherwise);
const limit = stepDown("magicitemmaster",7,stepDown("magicitemsavant",6,stepDown("magicitemadept",5,4)));

export const availableMode=(active,spent,mode,current,previous)=>
  yes(active,calc("not",spent),calc("ne",mode,current),calc("ne",mode,previous));
export const rules = [
  {id:"gear.quickCandidate",on:"attunement.choices",steps:[
    guard(calc("not",input("locked"))),
    result(calc("if",input("attuned"),"remove",
      calc("if",calc("includes",["required","optional",1],input("attunement")),"add",null)))
  ]},
  {id:"gear.quickSwap",on:"attunement.confirm",steps:[
    guard(yes(input("add"),calc("not",input("spent")),calc("or",input("remove"),
      yes(input("allowed"),calc("not",input("requestedRemoval")))))),
    result({period:"lr",remove:input("remove")})
  ]},
  {id:"gear.restore",on:"slot.confirm",steps:[
    guard(yes(input("ownTurn"),calc("includes",[1,2,3],input("level")),
      eq(input("cost"),calc("mul",2,input("level"))))),
    step("resource.reserve",{amount:input("cost"),pool:"item"},"paid"),guard(ref("paid")),
    step("state.current",{},"current"),guard(ref("current")),
    step("slot.restore",{level:input("level"),amount:1},"updated"),result(ref("updated"))
  ]},
  {id:"gear.windChoices",on:"item.choices",steps:[
    guard(input("equipped")),
    result({dance:calc("not",input("danceUsed")),gust:calc("gt",input("charges"),0),
      restore:yes(calc("not",input("native")),calc("not",input("dawnUsed")),calc("lt",input("charges"),3)),
      next:calc("max",0,calc("sub",input("charges"),1)),dancePeriod:"lr",restorePeriod:"day"})
  ]},
  {id:"gear.barrierChoices",on:"item.choices",steps:[
    guard(input("equipped")),
    result({ward:calc("if",input("ward"),"challenge","create"),end:calc("lte",input("ready"),input("time")),
      next:calc("add",input("time"),calc("mul",7,86400))})
  ]},
  {id:"gear.bubble",on:"turn.extra",steps:[
    guard(yes(input("started"),input("ownTurn"),input("currentToken"),calc("not",input("extra")),calc("not",input("pending")))),
    step("resource.reserve",{pool:"item",amount:1},"paid",input("tracked")),
    guard(calc("or",calc("not",input("tracked")),ref("paid"))),
    step("turn.grant",{target:"self",count:1,after:"current"},"granted"),result(ref("granted"))
  ]},
  {id:"gear.turnReady",on:"turn.check",steps:[
    result(yes(input("ownTurn"),calc("not",input("spent")),
      calc("or",eq(input("item"),"switchrapido"),eq(input("item"),"trascendenzadelmythallar"),
        yes(eq(input("item"),"chronolometer"),input("equipped")),
        yes(eq(input("item"),"bolladeltempo"),input("currentToken")))))
  ]},
  {id:"gear.gravityMode",on:"item.choices",steps:[
    result(calc("if",input("active"),"boundary",calc("if",input("spent"),null,{mode:"activate",period:"sr"})))
  ]},
  {id:"gear.fractureChoices",on:"item.choices",steps:[
    result(["dispel-magic","counterspell"])
  ]},
  {id:"gear.fractureReady",on:"spell.activate",steps:[
    result(yes(calc("gt",input("targets"),0),calc("not",yes(input("reaction"),input("spent")))))
  ]},
  {id:"gear.flashTrigger",on:"roll.check",steps:[
    result(yes(calc("includes",["check","save","skill","tool"],input("kind")),
      calc("not",yes(calc("gt",input("dc"),0),calc("gte",input("total"),input("dc"))))))
  ]},
  {id:"gear.finalDefense",on:"damage.finalize",steps:[
    step("return",{value:"fate"},null,calc("gt",input("newHP"),0)),
    guard(yes(input("equipped"),calc("not",input("warded")),calc("not",input("spent")),
      calc("gt",input("oldHP"),0),eq(input("newHP"),0),calc("gt",input("loss"),0))),
    result("wings")
  ]},
  {id:"gear.damageEligible",on:"damage.check",steps:[
    result(yes(calc("not",calc("or",input("quiet"),input("unreducible"),input("transfer"))),calc("gt",input("damage"),0)))
  ]},
  {id:"gear.damageIncluded",on:"damage.check",steps:[
    result(yes(calc("includes",["lamadelvento","greatswordofdestruction"],input("item")),
      input("weapon"),input("attack"),input("includeBase"),input("radiantDie"),input("rolled")))
  ]},
  {id:"gear.reset",on:"rest.complete",steps:[
    result(calc("or",eq(input("period"),"sr"),yes(input("long"),eq(input("period"),"lr"))))
  ]},
  {id:"gear.traits",on:"actor.prepare",steps:[
    step("attunement.raiseTo",{minimum:limit},null,present("boondellasintoniarapida")),
    step("trait.add",{trait:"resistance",types:["necrotic","radiant","fire"]},null,worn("spallacciangelici")),
    step("trait.add",{trait:"immunity",types:["radiant"]},null,worn("astralaegis")),
    step("trait.add",{trait:"conditionImmunity",types:["diseased"]},null,worn("anellodellacostituzione")),
    step("trait.add",{trait:"resistance",types:["lightning"]},null,worn("lamadelvento"))
  ]},
  {id:"gear.save",on:"save.prepare",steps:[
    result(yes(input("magic"),present("boonofmagicresistance")))
  ]},
  {id:"gear.cover",on:"defense.prepare",steps:[
    guard(yes(eq(input("summon"),"cannon"),input("ally"),input("active"),
      calc("or",present("fortifiedposition"),present("posizionefortificata")),calc("not",input("covered")))),
    step("token.within",{feet:10},"near"),
    result(calc("if",ref("near"),2,0))
  ]},
  {id:"gear.attack",on:"attack.prepare",steps:[
    step("roll.advantage",{},null,calc("includes",input("effects"),"wings"))
  ]},
  {id:"gear.ranged",on:"attack.prepare",steps:[
    guard(yes(input("ranged"),input("hostile"),calc("includes",input("effects"),"gravity"))),
    step("token.within",{feet:15},"near"),
    step("roll.disadvantage",{},null,ref("near"))
  ]},
  {id:"gear.damage",on:"damage.prepare",steps:[
    guard(yes(weapon,input("worn"))),
    step("damage.addDice",{type:"force",count:3,sides:10,critical:true,magical:true,ifMissing:true}),
    step("damage.addFlat",{type:"slashing",value:17,critical:false,magical:true,ifMissing:true},null,input("critical"))
  ]},
  {id:"gear.critical",on:"attack.complete",steps:[
    guard(yes(weapon,input("worn"),input("critical"))),
    step("condition.apply",{status:"prone"})
  ]},
  {id:"gear.slotCost",on:"slot.restore",steps:[
    guard(yes(calc("includes",[1,2,3],input("level")),calc("lt",input("value"),input("max")))),
    step("set",{value:calc("mul",2,input("level"))},"cost"),
    guard(calc("gte",input("points"),ref("cost"))),
    result(ref("cost"))
  ]},
  {id:"gear.protect",on:"damage.reduce",steps:[
    guard(yes(calc("gt",input("damage"),0),calc("gt",calc("length",input("slots")),0))),
    step("reaction.offer",{label:"Egida del Mythallar",damage:input("damage"),slots:input("slots")},"choice"),
    guard(calc("ne",ref("choice"),null)),
    step("set",{value:calc("fold",input("slots"),null,
      calc("if",eq(ref("$row.slot"),ref("choice")),ref("$row.level"),ref("$memo")))},"slotLevel"),
    guard(calc("includes",[1,2,3,4,5,6,7,8,9],ref("slotLevel"))),
    step("state.current",{},"current"),guard(ref("current")),
    step("resource.reserve",{slot:ref("choice")},"paid"),guard(ref("paid")),
    step("state.current",{},"valid"),guard(ref("valid")),
    step("damage.prevent",{amount:calc("min",input("damage"),calc("mul",10,ref("slotLevel")))}),
    result(true)
  ]},
  {id:"gear.mitigation",on:"damage.reduce",steps:[
    guard(calc("includes",[1,2,3,4,5,6,7,8,9],input("level"))),
    result(calc("min",input("damage"),calc("mul",10,input("level"))))
  ]},
  {id:"gear.survive",on:"damage.finalize",steps:[
    guard(yes(calc("gt",input("oldHP"),0),eq(input("newHP"),0),calc("gte",input("maximum"),1))),
    result(calc("min",30,input("maximum")))
  ]},
  {id:"gear.flash",on:"roll.complete",steps:[
    guard(yes(calc("includes",["skill","tool","check","save"],input("kind")),
      calc("gt",input("modifier"),0),calc("gt",input("uses"),0))),
    step("token.within",{feet:30},"near"),guard(ref("near")),
    step("reaction.offer",{label:"Flash of Genius",bonus:input("modifier")},"accepted"),
    guard(ref("accepted")),
    step("token.within",{feet:30},"stillNear"),guard(ref("stillNear")),
    step("resource.reserve",{item:true,reaction:true},"paid"),guard(ref("paid")),
    step("roll.add",{value:input("modifier")},"added"),result(ref("added"))
  ]},
  {id:"gear.astral",on:"damage.before",steps:[
    guard(yes(input("hostile"),calc("gt",input("radiant"),0))),
    step("reaction.offer",{label:"Astral Defender",kind:"swap"},"accepted"),
    guard(ref("accepted")),
    step("target.consent",{label:"Astral Defender",kind:"swap"},"consent"),
    step("guard",{test:ref("consent"),otherwise:false}),
    step("area.contains",{target:"ally"},"remains",input("area")),
    step("guard",{test:calc("or",calc("not",input("area")),calc("ne",ref("remains"),null)),otherwise:false}),
    step("state.current",{},"current"),step("guard",{test:ref("current"),otherwise:false}),
    step("reaction.reserve",{},"reserved"),step("guard",{test:ref("reserved"),otherwise:false}),
    step("token.swap",{},"swapped"),step("guard",{test:ref("swapped"),otherwise:false}),
    step("damage.prevent",{amount:calc("min",input("amount"),calc("floor",input("radiant"))),
      type:"radiant"},null,calc("not",ref("remains"))),
    result(true)
  ]},
  {id:"gear.fateEligible",on:"reaction.check",steps:[
    guard(yes(input("ready"),input("visible"),calc("not",input("spent")))),
    step("token.within",{feet:30},"near"),result(ref("near"))
  ]},
  {id:"gear.attunement",on:"attunement.check",steps:[
    result(calc("lt",input("count"),calc("min",7,input("slots"))))
  ]},
  {id:"gear.switch",on:"summon.choices",steps:[
    result(availableMode(input("active"),input("spent"),input("mode"),input("current"),input("previous")))
  ]},
  {id:"gear.freeCast",on:"spell.check",steps:[
    guard(yes(present("fratturaarcana"),calc("not",input("spent")),
      calc("includes",["counterspell","dispel-magic"],input("spell")))),
    result({level:3,reaction:eq(input("spell"),"counterspell"),period:"day"})
  ]},
  {id:"gear.wings",on:"effect.activate",steps:[
    effect("wings","Ali del Martire",6,pace("upgrade",60,["fly"]))
  ]},
  {id:"gear.extraTurnEnd",on:"turn.end",steps:[
    step("dice.roll",{formula:"1d100",label:"Spallacci Angelici"},"roll",worn("spallacciangelici")),
    step("exhaustion.add",{levels:1,maximum:6},null,
      calc("not",yes(worn("spallacciangelici"),calc("lt",calc("coalesce",ref("roll"),100),input("level"))))),
    effect("slow","Bolla del Tempo · rallentamento",6,pace("multiply",.5),present("bolladeltempo"))
  ]},
  {id:"gear.bandit",on:"effect.activate",steps:[
    step("dice.roll",{formula:"1d6",label:"Time Bandit"},"roll"),
    effect("bandit","Time Bandit · azione aggiuntiva",1,pace("multiply",2),calc("lte",ref("roll"),3)),
    effect("reroll","Time Bandit · ripeti il prossimo fallimento e scegli il risultato",6,null,calc("gt",ref("roll"),3))
  ]},
  {id:"gear.dance",on:"effect.activate",steps:[
    effect("dance","Danza del Vento · +1 attacco con la Lama",60,pace("add",10,["walk"],20))
  ]},
  {id:"gear.dawn",on:"charges.recover",steps:[
    step("dice.roll",{formula:"1d3",label:"Lama del Vento · recupero"},"roll"),
    result(calc("min",3,calc("add",input("balance"),ref("roll"))))
  ]},
  {id:"gear.cone",on:"target.validate",steps:[
    guard(input("hostile")),step("token.within",{feet:15},"near"),result(ref("near"))
  ]},
  {id:"gear.gust",on:"target.resolve",steps:[
    save("str",15),guard(eq(ref("save"),false)),
    step("token.push",{feet:10}),step("condition.apply",{status:"prone"})
  ]},
  {id:"gear.gravity",on:"effect.activate",steps:[
    effect("gravity","Manipolazione Gravitazionale · 15 ft",60)
  ]},
  {id:"gear.boundary",on:"target.resolve",steps:[
    save("str",dc("charisma")),...saveResult(" può passare."," non può attraversare il confine in questo turno.")
  ]},
  {id:"gear.ward",on:"effect.activate",steps:[
    effect("ward","Barriera Astrale · raggio 50 ft",86400)
  ]},
  {id:"gear.barrier",on:"target.resolve",steps:[
    save("wis",17),...saveResult(" può entrare."," non può entrare.")
  ]},
  {id:"gear.dc",on:"save.configure",steps:[
    step("set",{value:dc("intelligence")},"dc"),
    guard(yes(input("attuned"),present("boondellasintoniarapida"),calc("gt",ref("dc"),input("base")))),
    step("choice.confirm",{previous:input("base"),value:ref("dc")},"approved"),
    guard(ref("approved")),result(ref("dc"))
  ]}
];
export const plans = compile(rules);

// Keys use the same normalized name as the Foundry adapter. These are
// event-specific entry points, not a sequence that should be run as one.
const related=(...keys)=>Object.freeze(keys.map(key=>"gear."+key));
const chrono=related("turnReady","bandit","damageEligible","finalDefense","fateEligible");
const cover=related("cover");
export const itemLinks=Object.freeze({
 boondellasintoniarapida:related("traits","attunement","quickCandidate","quickSwap","dc","reset"),
 spallacciangelici:related("traits","damageEligible","finalDefense","survive","wings","attack","extraTurnEnd","reset"),
 astralaegis:related("traits","barrierChoices","ward","barrier","damageEligible","astral"),
 anellodellacostituzione:related("traits"),
 lamadelvento:related("traits","damageIncluded","windChoices","dance","dawn","cone","gust","reset"),
 greatswordofdestruction:related("damageIncluded","damage","critical"),
 boonofmagicresistance:related("save"),
 fortifiedposition:cover,posizionefortificata:cover,
 trascendenzadelmythallar:related("turnReady","slotCost","restore"),
 egidadelmythallar:related("damageEligible","mitigation","protect"),
 flashofgenius:related("flashTrigger","flash"),
 switchrapido:related("turnReady","switch"),
 fratturaarcana:related("fractureChoices","freeCast","fractureReady"),
 bolladeltempo:related("turnReady","bubble","extraTurnEnd"),
 manipolazionegravitazionale:related("gravityMode","gravity","boundary","ranged","reset"),
 chronolometer:chrono,chronolometertb11fs11:chrono,chronolometertb01fs11:chrono,
 chronolometertb11fs01:chrono,chronolometertb01fs01:chrono
});
