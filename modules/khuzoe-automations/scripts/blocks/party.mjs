// Portable campaign rules. Only plain facts and outcomes cross this boundary.
// A host can preview them with mock ports. Currency, turn claims and pending
// damage are reservations until the host commits or rolls them back.
import {compile, ref, calc} from "./core.mjs";

const input=name=>ref("input."+name);
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const set=(name,value)=>step("set",{value},name);
const guard=(test,otherwise=false)=>step("guard",{test,otherwise});
const result=value=>step("return",{value});
const rule=(id,on,...steps)=>({id:"party."+id,on,steps});
const is=(a,b)=>calc("eq",a,b);
const all=(...terms)=>calc("and",...terms);
const any=(...terms)=>calc("or",...terms);
const not=term=>calc("not",term);
const when=(test,yes,no)=>calc("if",test,yes,no);
const positive=value=>calc("gt",value,0);
const amount=input("amount"),level=input("level"),spent=input("spent"),spring=input("spring");
const half=calc("floor",calc("div",amount,2));
const restored=calc("max",0,calc("floor",calc("add",input("extra"),input("reduction"))));
const nearby=(distance,feet)=>calc("lte",distance,calc("add",feet,0.001));
const cap=calc("add",input("proficiency"),input("intelligence"));
const stride=feet=>calc("max",0,calc("min",calc("floor",calc("div",feet,10)),cap));
const reaction=[step("reaction.reserve",{},"reserved"),guard(ref("reserved"))];
const protect=(prevent,cost)=>[
  step("damage.prevent",{amount:prevent}),
  step("damage.defer",{amount:cost,kind:"pure",target:"recipient"}),
  result(true)
];
const verify=[step("state.current",{},"valid"),guard(ref("valid"))];
const save=[
  step("save.roll",{ability:"wis",dc:input("dc"),disadvantage:input("unconscious"),magic:true},"passed"),
  guard(calc("ne",ref("passed"),null)),guard(not(ref("passed")),true)
];

// This table expands to normal conditional steps, so exported programs do
// not depend on a JS lookup, a localized name or the source document.
const charges=[
  [1,["entangle","thunderwave"]],[2,["spikegrowth","lesserrestoration"]],
  [3,["plantgrowth","lightningbolt"]],[5,["insectplague"]],[6,["heal"]]
];
const includes=(list,v)=>calc("includes",list,v);
const data=(id,on,value)=>rule(id,on,result(value));
const spell=input("kind"),link=is(spell,"lilasfeylink"),allure=is(spell,"lilasprovokingallure"),
 loyalty=is(spell,"lilasdutyofloyalty"),tidying=is(spell,"lilastidyingword");
const radius=calc("add",10,calc("mul",5,calc("max",0,calc("sub",level,3))));
const feyCandidate=all(input("other"),input("living"),any(input("fey"),input("linked")),not(input("occupied")));
const loyaltyCandidate=all(includes(["humanoid","umanoide"],input("type")),not(input("immune")));
const hostileHit=is(spell,"allurePenalty");
const repair=input("repair");
const innate=[["detectthoughts",0],["magehand",0],["thaumaturgy",0],["charmperson",3],["suggestion",3],["levitate",1],["telekinesis",1]];
const score=calc("add",input("charisma"),input("proficiency"));
const choice=(title,value)=>({title,value});
const tidyLabels=["Pulizia","Acconciatura","Profumo","Riordino istantaneo"];
const willing=not(any(...["incapacitated","restrained","unconscious"].map(s=>includes(input("statuses"),s))));
const allyRolls=["share-check","share","transfer","pure"];
const ids=(...names)=>names.map(name=>"party."+name);
const hitIds=["npc.strike","npc.counter"];
const psionIds=ids("innate");
// Keys match normalized embedded names and identifiers. Multiple programs
// describe distinct trigger points, never an unconditional execution order.
export const itemLinks=Object.freeze({
 perlaregina:ids("attune","companion","split",...allyRolls),
 muoverelepedine:ids("command-ready","companion","command"),
 duplicita:ids("transformation","duplicate","copy","dispel","pure"),
 boondellimmensagenerosita:ids("generosity","transfer","pure"),
 lilasfeylink:ids("spell-pick","spell-target","cast-valid","spell-consent","link-attack","link-hit","link-parts","link-yield","link-heal",...allyRolls),
 lilasprovokingallure:ids("spell-pick","spell-target","cast-valid","allure-range","allure","link-attack","hit-check","break"),
 lilasdutyofloyalty:ids("spell-pick","spell-target","cast-valid","spell-consent","loyalty-days","loyalty","hit-check","break"),
 lilastidyingword:ids("spell-pick","spell-target","cast-valid","tidy"),
 primula:ids("item-spell","item-cast","item-settle","season","dawn-check","dawn"),
 colpofulmineo:ids("stride","stride-hit"),
 passoimpossibile:ids("song"),
 bladesongsuprema:ids("song","supreme","replace","rest"),
 taglioattraversolospazio:ids("cut-select","cut","rest"),
 boondelcambiodiscena:ids("exchange","benefit","advantage","rest"),
 anellodellacostituzione:ids("constitution","dawn-check","ring-dawn"),
 anellidelvincolovitale:ids("vital-bond","vital-cost","rest"),
 psychiccrush:["sequence.crush","npc.counter","npc.crush",...ids("psychic","psychic-dc")],
 psychicstrikemelee:hitIds,psychicstrikeranged:hitIds,
 multiattack:["sequence.psychic","sequence.crush","npc.crush",...hitIds,...ids("psychic","psychic-dc")],
 telekineticcrush:ids("telekinetic","knockdown"),
 bendthespoon:ids("bendable","bend","bent"),mending:ids("bend"),
 spellcastingpsionics:psionIds,
 nanisspcomeazionebonusna:["summon.fey-spirit.preview","summon.fey-spirit.place","npc.follow"],
 nanisspnanisseffettuatre:["sequence.purifying"],
 spiritoelementalefatatoplospiritoeffettuad:["sequence.energy"]
});
export const rules=[
 data("share-check","damage.candidate",{
   link:all(input("living"),input("other"),not(input("hidden")),input("bound")),
   queen:all(input("living"),input("other"),not(input("hidden")),input("enabled"),any(not(input("turn")),not(input("used"))),input("companion"))
 }),
 data("dawn-check","resource.check",when(input("repeated"),"repeat",when(not(positive(spent)),"full",when(input("native"),"native","ready")))),
 rule("item-settle","item.complete",
   set("used",any(input("published"),input("countered"),not(input("aborted")))),
   step("resource.commit",{},null,ref("used")),
   step("resource.refund",{},null,not(ref("used")))),
 data("attune","target.check",all(input("living"),input("other"),not(input("hidden")),not(input("summoned")),any(input("fey"),input("elf")))),
 data("command-ready","turn.check",all(input("turn"),input("ownTurn"),not(input("bonusSpent")))),
 rule("duplicate","action.use",
   step("choice.offer",{entries:[choice(when(input("armed"),"Disattiva copia","Copia il prossimo effetto personale su El’Athel"),"copy"),
     choice("Proteggi l’esistenza di El’Athel da Dispel Magic","dispel")]},"mode"),
   guard(includes(["copy","dispel"],ref("mode"))),
   step("state.arm",{enabled:not(input("armed"))},null,is(ref("mode"),"copy")),
   step("return",{value:true},null,is(ref("mode"),"copy")),
   step("choice.offer",{heading:"Dispel Magic · livello dello slot",
     text:"Solo se la dissoluzione eliminerebbe El’Athel. Il DM annulla la dissoluzione al tavolo.",accept:"Paga i PF",
     entries:Array.from({length:7},(_,i)=>choice((i+3)+"° · "+(30+i*10)+" danni puri",i+3))},"level"),
   guard(ref("level")),step("program.run",{program:"party.dispel",input:{level:ref("level")}},"paid"),result(ref("paid"))),
 data("copy","effect.validate",all(input("spell"),input("elf"),input("other"),input("enabled"),input("armed"),positive(input("count")),calc("lte",input("count"),12))),
 data("spell-pick","spell.prepare",{
   self:allure,concentration:any(link,allure),seconds:60,bonus:allure,choices:when(tidying,tidyLabels,[]),
   instant:is(input("label"),tidyLabels[3]),valid:includes(tidyLabels,input("label")),limit:3,
   text:when(link,"Conferma una fata visibile e consenziente, in gittata.",when(loyalty,
      "Conferma un umanoide consenziente, incapacitato, trattenuto o privo di sensi entro 10 ft. Ametista da 1.000 mo da scalare al tavolo.","Entro 10 ft."))
 }),
 data("spell-target","target.check",all(not(input("hidden")),input("sameScene"),
   when(allure,all(input("other"),input("living"),nearby(input("feet"),radius)),
     all(any(input("visible"),not(input("other"))),when(link,feyCandidate,
       all(nearby(input("feet"),10),any(tidying,all(loyalty,loyaltyCandidate)))))))),
 data("spell-consent","target.confirm",any(link,all(loyalty,willing))),
 data("cast-valid","spell.check",all(is(level,calc("floor",level)),calc("gte",level,input("minimum")),calc("lte",level,9))),
 data("hit-check","damage.applied",all(any(hostileHit,loyalty),when(input("self"),loyalty,input("ally")))),
 rule("break","damage.after",
   step("save.roll",{ability:"wis",dc:input("dc")},"saved",loyalty),
   guard(any(not(loyalty),calc("ne",ref("saved"),null))),
   step("effect.remove",{},null,any(not(loyalty),ref("saved"))),result(true)),
 data("link-parts","damage.prepare",{
   extra:when(input("merged"),when(positive(input("total")),calc("mul",input("force"),calc("div",input("bonus"),input("total"))),0),input("base")),
   reduction:calc("fold",input("adjustments"),0,calc("add",ref("$memo"),calc("min",0,ref("$row"))))
 }),
 data("benefit","effect.prepare",when(all(includes(["yes","no"],input("mode")),not(all(is(input("side"),"source"),is(input("mode"),"no")))),
    {against:is(input("mode"),"no"),expires:calc("add",input("now"),60000)},null)),
 rule("cut-select","action.use",guard(input("song")),guard(not(input("used"))),
   step("target.choose",{maximum:calc("max",1,input("intelligence")),feet:60},"count"),guard(ref("count")),
   step("choice.confirm",{count:ref("count")},"confirmed"),guard(ref("confirmed")),
   step("turn.mark",{recovery:"longRest"}),step("effect.prepare",{milliseconds:90000}),result(true)),
 rule("supreme","action.use",guard(input("song")),
   step("choice.offer",{conditions:["grappled","restrained"],feet:10,spell:true},"mode"),guard(ref("mode")),
   set("casting",is(ref("mode"),"spell")),
   step("spell.choose",{maximum:2,prepared:true},"chosen",ref("casting")),
   step("state.current",{},"current",ref("casting")),
   step("spell.use",{replace:true},null,all(ref("casting"),ref("chosen"),ref("current"))),
   guard(not(ref("casting")),true),guard(includes(["grappled","restrained"],ref("mode"))),
   step("movement.confirm",{feet:10},"approved"),guard(ref("approved")),
   step("condition.remove",{id:ref("mode")}),result(true)),
 data("psychic","attack.prepare",{bonus:score,melee:input("melee"),range:60,damage:{count:4,sides:6,bonus:input("charisma"),type:"force"}}),
 data("psychic-dc","save.prepare",when(all(positive(input("dc")),is(input("dc"),calc("floor",input("dc"))),calc("lte",input("dc"),40)),input("dc"),calc("add",8,score))),
 data("telekinetic","spell.prepare",{range:120,shape:"cube",size:30,ability:"str",onSave:"half",damage:{count:5,sides:6,type:"force",scaling:1}}),
 rule("knockdown","save.failed",step("condition.apply",{status:"prone"})),
 data("bendable","item.check",all(input("weapon"),not(any(input("bent"),includes(["natural","unarmed"],input("type")),input("unarmed"),input("enchanted"),input("bonus"),input("magic"))))),
 rule("bend","item.use",
   set("feet",when(repair,5,30)),step("state.current",{feet:ref("feet")},"ready"),guard(ref("ready")),
   step("item.repair",{},null,repair),guard(not(repair),true),
   step("save.roll",{dc:16,ability:"wis"},"saved",not(input("unattended"))),
   guard(any(input("unattended"),calc("ne",ref("saved"),null))),
   step("state.current",{feet:ref("feet")},"current",not(input("unattended"))),
   guard(any(input("unattended"),ref("current"))),
   step("item.mark",{},null,not(ref("saved"))),result(true)),
 data("bent","attack.prepare",{disadvantage:true,multiplier:calc("mul",calc("coalesce",input("multiplier"),1),0.5)}),
 rule("innate","spell.prepare",guard(all(input("linked"),not(input("otherCost")))),
   ...innate.map(([id,daily])=>step("return",{value:{daily,dc:16,ability:"cha",slot:false}},null,
     all(any(is(input("name"),id),is(input("identifier"),id)),any(not(daily),is(input("maximum"),daily)))))),
  rule("split","damage.preview",set("taken",half),result({toFey:ref("taken"),toLila:calc("sub",amount,ref("taken"))})),
  // One choice across active links and eligible companions. The host resolves
  // a slot to a document and re-reads both the binding and the turn.
  rule("share","damage.before",
    guard(calc("gt",amount,1)),
    set("portion",half),
    step("reaction.offer",{amount,transfer:ref("portion"),entries:input("entries")},"selected"),
    guard(calc("ne",ref("selected"),null)),
    ...verify,
    step("turn.reserve",{duration:"turn",reward:"inspiration"},"claim",ref("selected.limited")),
    guard(any(not(ref("selected.limited")),ref("claim"))),
    ...protect(ref("portion"),ref("portion"))),
  rule("generosity","damage.before",
    set("range",60),
    guard(all(positive(amount),input("other"),input("ready"),input("visible"),nearby(input("feet"),ref("range")))),
    set("cost",calc("ceil",calc("div",amount,2))),
    step("reaction.offer",{amount,cost:ref("cost")},"accepted"),
    guard(ref("accepted")),step("state.current",{range:ref("range")},"valid"),guard(ref("valid")),...reaction,
    ...protect(amount,ref("cost"))),
  rule("transfer","damage.after",
    guard(all(input("applied"),input("present"),positive(amount))),
    step("damage.pure",{target:"recipient",amount},"paid"),
    guard(ref("paid")),
    step("resource.commit",{},null,input("reserved")),
    step("turn.commit",{},null,input("limited")),
    result(true)),
  rule("pure","damage.direct",
    set("absorbed",calc("min",amount,input("temporary"))),
    result({hp:calc("max",0,calc("add",calc("sub",input("hp"),amount),ref("absorbed"))),
      temporary:calc("sub",input("temporary"),ref("absorbed"))})),
  rule("dispel","effect.protect",
    guard(all(calc("gte",level,3),calc("lte",level,9))),
    set("cost",calc("mul",10,level)),
    step("damage.pure",{target:"self",amount:ref("cost")},"paid"),result(ref("paid"))),

  rule("command","turn.grant",
    guard(all(input("ownTurn"),input("ready"),positive(input("count")))),
    step("turn.add",{count:input("count")},"added"),guard(ref("added")),
    step("resource.mark",{permanent:"longRest",summoned:"summon"}),
    ...verify,step("action.spend",{type:"bonus"}),result(true)),
  rule("companion","target.check",
    guard(all(input("alive"),not(input("hidden")),input("sameScene"))),
    set("command",is(input("purpose"),"command")),
    guard(nearby(input("feet"),when(ref("command"),120,60))),
    set("family",any(calc("includes",["spirit","fey"],input("summon")),
      all(ref("command"),is(input("summon"),"woodland")))),
    result(any(all(input("linked"),not(all(ref("command"),input("permanentUsed")))),
      all(ref("family"),not(all(ref("command"),input("summonUsed"))))))),

  rule("link-attack","attack.before",
    step("roll.add",{value:3},null,input("linked")),
    step("roll.disadvantage",{},null,all(input("penalty"),input("other")))),
  rule("link-hit","damage.roll",
    guard(all(input("linked"),input("hit"),not(input("applied")))),
    step("roll.add",{value:3}),
    step("damage.addDice",{count:2,sides:12,type:"force",magical:true}),result(true)),
  rule("link-yield","damage.preview",result(restored)),
  rule("link-heal","damage.after",
    guard(input("applied")),
    set("restored",restored),
    guard(positive(ref("restored"))),
    step("healing.grant",{amount:ref("restored"),target:"attacker"},null,input("present")),
    step("hp.temporary",{amount:ref("restored"),target:"caster"},null,calc("lt",input("temporary"),ref("restored"))),
    result(ref("restored"))),

  rule("stride","movement.preview",result(stride(input("feet")))),
  rule("stride-hit","damage.roll",
    guard(all(input("hit"),input("melee"),not(input("thrown")),input("ready"))),
    step("movement.request",{step:10,maximum:cap,sides:6},"distance"),
    guard(calc("ne",ref("distance"),null)),
    step("turn.skip",{},null,ref("distance.skip")),
    set("dice",calc("coalesce",ref("distance.dice"),stride(ref("distance.feet")))),
    guard(all(positive(ref("dice")),calc("lte",ref("dice"),cap))),
    ...verify,
    step("damage.addDice",{count:ref("dice"),sides:6,type:input("type"),magical:false}),
    step("roll.execute",{},"rolled"),
    guard(ref("rolled")),
    step("turn.mark",{},null,input("inCombat")),result(true)),
  rule("vital-bond","damage.before",
    guard(all(input("hostile"),positive(amount))),
    step("resource.track",{metric:"hpLost"},null,calc("lt",spent,60)),
    guard(all(is(spent,60),any(input("attack"),input("spell")),input("ready"))),
    step("reaction.offer",{amount,restore:60},"accepted"),
    guard(ref("accepted")),...verify,...reaction,
    step("resource.restore",{amount:60},"restored"),guard(ref("restored")),
    step("damage.prevent",{amount}),step("resource.commit"),result(true)),
  rule("vital-cost","resource.update",
    guard(any(positive(amount),is(spent,60)),null),
    result(when(positive(amount),calc("min",60,calc("add",spent,amount)),0))),
  rule("constitution","save.before",
    guard(calc("lt",spent,3)),
    step("reaction.offer",{ability:"con",amount:1},"accepted"),guard(ref("accepted")),
    step("resource.reserve",{amount:1},"reserved"),guard(ref("reserved")),
    step("save.substitute",{ability:"con"}),step("roll.execute",{},"rolled"),
    guard(ref("rolled")),step("resource.commit"),result(true)),
  rule("exchange","action.use",
    guard(all(input("bonus"),calc("lt",spent,input("proficiency")))),
    step("target.consent",{ability:"cha"},"mode"),guard(calc("includes",["yes","no"],ref("mode"))),
    step("state.current",{},"current"),guard(ref("current")),
    step("resource.reserve",{amount:1},"reserved"),guard(ref("reserved")),
    step("save.roll",{ability:"cha",dc:input("dc"),magic:true},"saved",is(ref("mode"),"no")),
    guard(any(is(ref("mode"),"yes"),calc("ne",ref("saved"),null))),
    step("state.current",{},"stillCurrent",not(ref("saved"))),guard(any(ref("saved"),ref("stillCurrent"))),
    step("token.swap",{mode:ref("mode")},"swapped",not(ref("saved"))),
    guard(any(ref("saved"),ref("swapped"))),
    step("resource.commit"),
    step("action.spend",{type:"bonus"},null,input("inCombat")),result(true)),
  rule("advantage","attack.prepare",
    guard(any(input("self"),input("against"))),
    step("roll.advantage"),
    step("effect.consumeOnRoll",{target:"attacker"},null,input("self")),
    step("effect.consumeOnRoll",{target:"defender"},null,input("against"))),
  rule("cut","attack.prepare",
    guard(all(input("melee"),input("song"),input("current"),input("selected"))),
    step("token.within",{feet:5},"near"),
    step("notice.show",{text:"Taglio · posizionati adiacente al bersaglio prima di attaccare."},null,not(ref("near"))),
    guard(ref("near")),step("roll.advantage"),step("effect.consumeOnRoll",{target:"defender"})),
  rule("ring-dawn","resource.recover",
    guard(positive(spent)),
    step("dice.roll",{count:1,sides:3,bonus:0},"rolled"),
    set("restored",calc("min",spent,ref("rolled"))),
    step("resource.restore",{amount:ref("restored")}),result(ref("restored"))),
  rule("song","effect.prepare",
    step("speed.add",{type:"walk",feet:20},null,input("stride")),
    step("terrain.ignore",{type:"all"},null,input("supreme")),
    step("save.advantage",{ability:"dex"},null,input("supreme"))),
  rule("replace","attack.replace",
    result(all(input("song"),input("spell"),calc("lte",level,2),calc("lte",input("slot"),2)))),
  rule("rest","rest.complete",
    step("resource.restore",{item:"swap",amount:when(input("long"),input("swap"),1)},null,positive(input("swap"))),
    step("resource.restore",{item:"song",amount:1},null,all(not(input("long")),input("supreme"),positive(input("song")),input("empty"))),
    step("resource.restore",{item:"ring",amount:input("ring")},null,all(input("long"),positive(input("ring")))),
    step("turn.clear",{item:"cut"},null,all(input("long"),input("cut")))),

  rule("transformation","traits.prepare",
    step("speed.minimum",{type:"fly",value:input("walk")}),
    step("sense.minimum",{type:"darkvision",value:when(input("metric"),18,60)})),
  rule("allure-range","target.range",result(calc("add",10,calc("mul",5,calc("max",0,calc("sub",level,3)))))),
  rule("loyalty-days","effect.duration",result(when(calc("gte",level,9),null,when(is(level,8),366,when(is(level,7),30,10))))),
  rule("loyalty","spell.resolve",
    ...save,step("effect.apply",{condition:"charmed",days:input("days")},"created"),result(ref("created"))),
  rule("allure","spell.resolve",
    ...save,...verify,
    step("effect.remove",{previous:true}),
    step("effect.apply",{seconds:12,until:"end"},"created"),guard(ref("created")),
    step("reaction.available",{},"ready"),guard(ref("ready"),true),
    step("action.spend",{type:"reaction"}),step("message.send",{audience:"owners"}),result(true)),
  rule("tidy","spell.resolve",
    guard(not(input("instant")),true),guard(calc("lt",input("active"),3)),
    step("effect.apply",{seconds:3600,stack:"multi"},"created"),result(ref("created"))),

  rule("item-spell","item.cost",
    ...["name","identifier"].flatMap(field=>charges.map(([value,spells])=>step("return",{value:{amount:value,dc:19,maximum:14}},null,
      calc("includes",spells,input(field)))))),
  rule("item-cast","item.before",
    guard(all(input("equipped"),input("attuned"))),
    step("slot.suppress"),step("save.setDC",{dc:input("dc")}),
    guard(input("managed"),true),
    step("resource.initialize",{maximum:input("maximum")},"initialized"),guard(ref("initialized")),
    step("resource.reserve",{amount},"reserved"),result(ref("reserved"))),
  rule("season","damage.roll",step("damage.addDice",{type:"lightning",count:1,sides:when(spring,8,6),magical:true,replace:true})),
  rule("dawn","resource.recover",
    guard(positive(spent)),
    step("dice.roll",{count:2,sides:4,bonus:2},"rolled",not(spring)),
    step("resource.restore",{amount:when(spring,spent,calc("min",spent,ref("rolled")))}),result(true))
];
export const plans=compile(rules);
