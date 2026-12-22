// Composition helpers only produce JSON. The host owns token geometry, document
// and permission checks, transactions, native dice and presentation.
import {compile,ref,calc} from "./core.mjs";

const i=key=>ref("input."+key), eq=(a,b)=>calc("eq",a,b);
const all=(...xs)=>calc("and",...xs),any=(...xs)=>calc("or",...xs),not=x=>calc("not",x);
const choose=(test,a,b)=>calc("if",test,a,b),has=(xs,x)=>calc("includes",xs,x);
const alt=(v,fallback)=>calc("coalesce",v,fallback),positive=v=>calc("gt",v,0);
const add=(...xs)=>calc("add",...xs),minus=(a,b)=>calc("sub",a,b);
const min=(a,b)=>calc("min",a,b),max=(a,b)=>calc("max",a,b),floor=v=>calc("floor",v);
const clamp=v=>max(0,floor(v)),yes=value=>({op:"return",args:{value}});
const guard=(test,otherwise=null)=>({op:"guard",args:{test,otherwise}});
const rule=(name,on,...steps)=>({id:"form.event."+name,on:on+"."+name,steps});
const value=(name,on,out)=>rule(name,on,yes(out));
const eligibleSlot=all(positive(i("level")),eq(floor(i("level")),i("level")),positive(i("available")));
const healing={activation:"bonus",level:2,sides:8,target:"self"};
const hitsZero=k=>all(calc("ne",i(k),null),not(positive(i(k))));
const ended=any(hitsZero("hp"),all(i("mass"),hitsZero("temporary")));
const blocked=any(i("transformed"),i("active"));
const duration=max(1,floor(calc("div",i("level"),2)));
const parts=calc("fold",i("parts"),0,add(ref("$memo"),
  choose(has(["temphp","midi-none","vitality","maximum"],ref("$row.type")),0,ref("$row.value"))));
const delta=add(i("destination"),minus(i("current"),i("start")));
const retained=["spell","feat","class","subclass"];
const model={name:"Spirito Elementale Fatato",category:"fey",rating:5,size:"lg",squares:2,feet:30,
  initiative:"follows",dismissAtZero:false,
  stats:{str:10,dex:10,con:16,int:6,wis:10,cha:17},armor:13,hp:102,hitDice:"12d10 + 36",walk:30,
  immune:["charmed"],resist:["bludgeoning","piercing","slashing"],except:["mgc"],
  languages:"Comprende le lingue di Na'Niss ma non può parlare",
  features:["spiritAura","spiritExplosion","spiritProtector","spiritMultiattack","energeticStrike"],
  elegant:{name:"Combattente Elegante",edition:"2014",ability:"cha",includedArmor:true},
  weapon:{feature:"energeticStrike",equipped:true,proficient:true,quantity:1,abilityInBase:true}};
const spell=i("spell"),psionic=i("psionic"),kind=k=>eq(i("action"),k);
const eligible=(id,...checks)=>all(kind(id),...checks);
const out=(feet,visible=false)=>({feet,visible});
const swaps=[
  ["appealtothefervent",5,true,false],["astralaegis",30,true,false],["boondelcambiodiscena",60,false,true]
].map(([key,feet,ally,consent])=>({key,feet,ally,consent,maximum:1,self:false}));
const boon=swaps[2];
const combatElapsed=all(i("sameCombat"),i("inCombat"));
const damageAllowed=not(any(i("aborted"),i("transfer"),i("unreducible")));
const corresponding=all(i("active"),not(i("concentration")),i("origin"));
const needsParent=has(["lilasfeylink","lilasprovokingallure"],i("kind"));
const radiant=calc("fold",i("parts"),0,add(ref("$memo"),choose(eq(ref("$row.type"),"radiant"),max(0,ref("$row.value")),0)));
const allied=all(i("ally"),i("ready"));
const noCover=not(any(i("covered"),...["coverHalf","coverThreeQuarters","coverTotal"].map(k=>has(i("statuses"),k))));
export const rules=[
  value("wild.moon","form.prepare",any(i("circle"),i("combat"),i("elemental"))),
  value("wild.uses","resource.check",choose(any(i("free"),eq(i("maximum"),null)),null,
    max(0,minus(i("maximum"),i("spent"))))),
  value("wild.eligible","form.select",all(any(not(i("knownOnly")),i("known")),
    any(eq(i("remaining"),null),calc("gte",i("remaining"),i("cost"))))),
  value("wild.options","form.prepare",{remove:["hp","tempHP","languages","type"],retain:["spells"],
    minimumAC:"",tempFormula:"",spellLists:[],activation:choose(i("combat"),"bonus","action"),revert:"bonus"}),
  value("wild.prepare","form.transform",{
    hours:duration,seconds:calc("mul",duration,3600),expiry:"turnStart",
    grantHealing:all(i("combat"),not(i("healing"))),enhance:i("primal"),
    healing}),
  value("wild.enhance","item.inspect",all(i("primal"),not(i("retained")),not(i("temporary")),
    has(["feat","weapon"],i("type")),i("attack"))),
  value("wild.use","form.use",choose(not(i("transformed")),"transform",choose(i("active"),"revert","blocked"))),
  value("wild.slot","slot.select",eligibleSlot),
  rule("wild.heal","healing.prepare",
    guard(all(i("active"),eligibleSlot),false),
    {op:"resource.reserve",args:{kind:"slot",slot:choose(i("pact"),"pact",i("level")),amount:1},as:"paid"},
    guard(ref("paid"),false),
    {op:"healing.grant",args:{target:healing.target,count:i("level"),sides:healing.sides},as:"healed"},
    yes({healed:ref("healed")})),
  value("damage","form.damage",clamp(choose(eq(i("parts"),null),i("fallback"),parts))),
  value("wild.pending","form.damage",any(hitsZero("hp"),positive(i("overflow")))),
  value("wild.finish","form.restore",choose(hitsZero("hp"),"revert",choose(i("pending"),"clear","keep"))),
  value("wild.end","effect.end",all(i("transformed"),not(i("reverting")),any(i("expired"),i("disabled"),i("removed")))),
  value("shape.source","form.select",all(has(["character","npc"],i("type")),not(blocked),not(i("same")))),
  rule("shape.target","target.select",
    guard(calc("lte",i("count"),1),"multiple"),
    {op:"set",as:"self",args:{value:eq(i("count"),0)}},
    guard(choose(ref("self"),i("caster.present"),i("target.present")),"missing"),
    guard(not(choose(ref("self"),i("caster.transformed"),i("target.transformed"))),"transformed"),
    yes(choose(ref("self"),"caster","target"))),
  value("shape.start","form.transform",choose(blocked,"transformed",choose(i("concentration"),"ready","missing"))),
  value("shape.resources","form.prepare",{retain:not(i("polymorph")),types:retained,
    originalHP:choose(i("mass"),i("hp"),null),expiresAt:add(i("now"),i("seconds")),
    copyConcentration:all(i("polymorph"),i("self"))}),
  value("shape.slot","slot.restore",choose(eq(i("start"),i("current")),null,
    max(0,min(alt(i("maximum"),delta),delta)))),
  value("shape.finish","form.restore",{removeConcentration:not(all(i("polymorph"),i("shared"))),
    removeCopy:all(i("self"),not(all(i("polymorph"),i("shared"))))}),
  value("shape.end","form.check",any(ended,eq(i("concentration"),false),
    all(calc("ne",i("expiresAt"),null),calc("gte",i("now"),i("expiresAt"))))),
  value("shape.effect","effect.end",any(i("source"),all(i("own"),any(i("controller"),all(i("self"),i("copy")))))),
  value("shape.prevent","spell.prepare",all(i("transformed"),i("concentration"))),

  // The target constraints apply on the GM side too. Inputs here are facts
  // read from the current actor, never accepted as declarations from a packet.
  value("npc.psionic","actor.inspect",all(i("npc"),i("melee"),i("ranged"))),
  rule("npc.request","target.validate",
    ...[
      [eligible("spirit",i("summon"),i("aura")),out(model.feet)],
      [eligible("maximize",i("purifying"),i("aura")),out(null)],
      [eligible("brain",psionic,i("brain")),out(30)],
      [eligible("mending",spell,i("mending")),out(5,true)],
      [eligible("bend",psionic,i("bend")),out(30,true)]
    ].map(([when,profile])=>({...yes(profile),when})),yes(null)),
  rule("npc.use","activity.prepare",
    ...[
      [all(i("summon"),i("aura")),{mode:"spirit",feet:model.feet,exhausted:all(i("limited"),calc("gte",i("spent"),i("maximum")))}],
      [all(i("multiPurifying"),i("hasPurifying")),{mode:"attack",sequence:"purifying"}],
      [all(i("multiEnergy"),i("hasEnergy")),{mode:"attack",sequence:"energy"}],
      [all(psionic,i("multiPsychic")),{mode:"attack",sequence:"psychic"}],
      [all(psionic,i("crush")),{mode:"attack",sequence:"crush"}],
      [all(psionic,i("bend")),{mode:"bend",maximum:1}],
      [all(psionic,spell),{mode:"spell",telekinetic:i("telekinetic")}]
    ].map(([when,route])=>({...yes(route),when})),yes(null)),
  value("npc.bend-action","action.prepare",choose(eq(i("activation"),"bonus"),"bonus","action")),
  value("npc.repair","rest.complete",all(not(i("long")),i("bent"))),
  value("npc.after","activity.complete",{prone:i("telekinetic"),repair:all(spell,i("mending"))}),
  value("npc.attacks","attack.prepare",{maximum:1,normal:not(i("single")),special:i("available"),modes:["melee","ranged"]}),
  value("npc.turn","turn.check",any(not(i("started")),choose(i("hasToken"),i("token"),i("actor")))),
  value("npc.interval","turn.window",floor(calc("div",i("now"),30000))),
  value("npc.ego","save.prepare",choose(i("active"),i("charisma"),0)),
  value("npc.poison","effect.prepare",choose(has(i("immunities"),"poisoned"),null,
    {condition:"poisoned",seconds:60,expiry:"turnEnd",remaining:10,ability:"int",dc:16})),
  value("npc.maximize","effect.prepare",{seconds:60,expiry:"sourceStart"}),
  value("npc.item","item.prepare",{
    activation:choose(i("dance"),"special",null),
    attack:choose(any(i("melee"),i("ranged")),{type:choose(i("ranged"),"ranged","melee"),
      classification:"spell",feet:choose(i("ranged"),60,5)},null),
    clearExtras:i("brain")}),
  value("npc.sequence","attack.prepare",
    choose(all(i("native"),psionic),"psychic",choose(i("purifying"),"purifying",
      choose(i("energy"),"energy",choose(i("multi"),"psychic",null))))),
  value("npc.rider","attack.after",choose(i("crush"),"crush",
    choose(i("purifying"),"purifying",choose(i("energy"),"energy","psychic")))),
  value("spirit.model","summon.inspect",all(i("npc"),i("aura"),i("burst"),i("strike"),not(i("summoned")))),
  value("spirit.data","summon.prepare",model),
  value("spirit.refresh","summon.prepare",{
    max:choose(positive(i("maximum")),i("maximum"),model.hp),temp:0,tempMax:0,restore:true,
    grant: not(i("elegant"))}),
  value("spirit.inherit","effect.inspect",all(i("transfer"),not(i("statuses")),not(i("duration")),not(i("origin")))),
  value("spirit.select","summon.select",choose(i("known"),"known",
    choose(eq(i("count"),1),"single",choose(positive(i("count")),"pick","default")))),
  value("spirit.ending","effect.end",choose(all(i("dead"),not(i("disabled"))),
    choose(i("spirit"),"finish","dismiss"),null)),
  value("spirit.follower","initiative.prepare",all(i("npc"),not(i("dead")),positive(i("hp")),i("aura"),i("burst"))),
  value("spirit.leader","initiative.prepare",all(i("summon"),i("aura"))),
  value("spirit.order","initiative.prepare",calc("fold",i("scores"),null,
    choose(all(calc("lt",ref("$row"),i("leader")),any(eq(ref("$memo"),null),calc("gt",ref("$row"),ref("$memo")))),
      ref("$row"),ref("$memo")))),
  value("spirit.position","summon.request",{feet:model.feet}),

  rule("swap.profile","target.prepare",
    ...["name","identifier"].flatMap(k=>swaps.map(profile=>({...yes(profile),when:eq(i(k),profile.key)}))),yes(null)),
  value("swap.target","target.validate",all(any(i("profile.self"),not(i("self"))),
    any(not(i("profile.ally")),i("ally")),calc("lte",i("distance"),add(i("profile.feet"),0.000001)))),
  value("swap.mode","action.validate",choose(i("consent"),has(["yes","no"],i("mode")),not(i("mode")))),
  value("swap.prepare","action.prepare",{...boon,
    ready:all(i("bonus"),calc("lt",i("spent"),i("proficiency"))),
    dc:choose(i("dc"),i("dc"),add(8,i("proficiency"),i("intelligence")))}),
  value("swap.current","effect.check",choose(i("combat"),combatElapsed,calc("lt",i("now"),i("expires")))),
  value("swap.turn","turn.change",choose(all(i("entered"),i("previous")),"remove",
    choose(all(i("current"),not(i("sameTurn"))),"enter",null))),
  value("stride.ready","damage.prepare",all(i("attack"),i("melee"),i("hit"),not(i("thrown")),
    not(i("aborted")),not(i("done")),not(i("changed")),not(i("used")),not(i("skipped")))),
  value("cut.current","effect.check",all(i("sameTurn"),any(i("combat"),calc("gte",i("expires"),i("now"))))),
  value("gear.active","item.inspect",all(not(i("suppressed")),any(eq(i("type"),"feat"),
    all(eq(i("type"),"equipment"),i("attuned"),i("equipped"))))),
  value("bond.hostile","damage.prepare",all(not(i("self")),calc("lt",calc("mul",i("source"),i("target")),0))),
  value("defense.queue","damage.before",choose(damageAllowed,["bond","equipment","share","survival"],[])),
  value("defense.next","damage.check",all(not(i("aborted")),not(eq(i("remaining"),0)))),
  value("share.choose","damage.before",{
    enabled:all(damageAllowed,not(any(i("quiet"),i("bond"),i("spirit"))),positive(i("amount"))),
    offer:all(calc("gt",i("amount"),1),any(i("queen"),i("link")))
  }),
  value("share.next","damage.check",choose(i("paid"),"defer",
    choose(any(i("chosen"),not(i("current"))),"stop","generosity"))),
  value("share.reserve","turn.check",not(any(i("pending"),all(i("turn"),i("used"))))),
  value("lila.elf","actor.inspect",calc("startsWith",i("name"),"elathel")),
  value("lila.effect","effect.inspect",all(corresponding,not(i("existing")))),
  value("lila.copy","effect.prepare",any(not(i("required")),i("concentrating"))),
  value("lila.marker","effect.prepare",{concentration:needsParent,stack:alt(i("stack"),"origin"),
    seconds:choose(i("byDay"),calc("mul",alt(i("days"),0),86400),alt(i("seconds"),60))}),
  value("gear.flash","reaction.candidate",all(allied,i("visible"))),
  value("gear.cover","defense.check",all(noCover,any(eq(i("kind"),"ac"),all(eq(i("kind"),"save"),eq(i("ability"),"dex"))))),
  value("gear.cannon","defense.source",all(not(i("self")),i("ally"),eq(i("summon"),"cannon"),not(i("disabled")),positive(i("hp")))),
  value("gear.astral","damage.inspect",{hostile:calc("lt",calc("mul",i("source"),i("target")),0),
    area:any(i("area"),calc("gt",i("targets"),1)),radiant,
    mixed:calc("fold",i("parts"),false,any(ref("$memo"),all(not(eq(ref("$row.type"),"radiant")),positive(ref("$row.value")))))}),
  value("gear.defender","reaction.candidate",all(allied,not(i("self")),i("worn"))),
  value("gear.wings","reaction.validate",all(not(i("aborted")),eq(i("hp"),0)))
];

const ids=(...names)=>names.map(name=>"form.event."+name);
const group=prefix=>rules.map(r=>r.id).filter(id=>id.startsWith("form.event."+prefix+"."));
const hits=ids("npc.sequence","npc.rider","npc.interval","npc.item");
const psychic=[...ids("npc.psionic","npc.use","npc.attacks","npc.turn"),...hits];
const bend=ids("npc.psionic","npc.use","npc.request","npc.bend-action","npc.after","npc.repair");
const aura=["npc.aura.family","npc.aura.source"];
const spirit=[...group("spirit"),...ids("npc.use","npc.request"),...aura,"aura.reinvigorate",
  "npc.conscious","npc.burst.trigger","npc.burst.apply","npc.spirit.retire","npc.protect.listen","npc.protect","npc.transfer"];
const gear=ids("gear.active");
const shift=[...group("shape"),...ids("damage")];
const swap=ids("swap.profile","swap.mode","swap.target");
const defense=group("defense"),share=[...defense,...ids("share.choose","share.next")];
const purifying=[...hits,...ids("npc.request","npc.maximize"),...aura,"npc.counter","npc.purify","npc.purify.bonus",
  "npc.purify.heal","trait.maximize"];
const energy=[...hits,...aura,"npc.energy"];
const cover=ids("gear.cover","gear.cannon");
export const links={
  "feat.2014.wild-shape":[...group("wild"),...ids("damage","shape.slot")],
  ...Object.fromEntries(["shapechange","polymorph","mass-polymorph","true-polymorph","animal-shapes"].map(id=>["spell.2014."+id,shift])),
  "feat.2014.naniss-p-come-azione-bonus-na":spirit,
  "weapon.2014.colpo-purificante":purifying,
  "weapon.2014.colpo-energico":energy,
  "feat.2014.naniss-p-quando-una-creatura-a":ids("npc.item"),
  "feat.2014.impenetrable-ego":ids("npc.ego"),
  "feat.2014.brain-storm":ids("npc.request","npc.psionic","npc.poison","npc.item"),
  "weapon.2014.psychic-strike-melee":psychic,"weapon.2014.psychic-strike-ranged":psychic,
  "feat.2014.appeal-to-the-fervent":swap
};
export const campaignLinks={
  psychiccrush:psychic,multiattack:psychic,psychicstrikemelee:psychic,psychicstrikeranged:psychic,
  nanisspcomeazionebonusna:spirit,nanisspnanisseffettuatre:[...purifying,...ids("npc.use")],
  spiritoelementalefatatoplospiritoeffettuad:[...energy,...ids("npc.use")],
  bendthespoon:bend,mending:bend,telekineticcrush:ids("npc.use","npc.after","npc.psionic"),
  boondelcambiodiscena:[...gear,...group("swap")],astralaegis:[...swap,...defense,...ids("gear.astral","gear.defender")],
  anellidelvincolovitale:[...gear,...defense,...ids("bond.hostile")],anellodellacostituzione:gear,
  taglioattraversolospazio:[...gear,...ids("cut.current")],colpofulmineo:[...gear,...ids("stride.ready")],
  bladesongsuprema:gear,passoimpossibile:gear,
  perlaregina:[...share,...ids("share.reserve","lila.elf")],boondellimmensagenerosita:share,
  duplicita:ids("lila.elf","lila.copy","lila.effect"),
  lilasfeylink:[...share,...ids("lila.marker")],lilasprovokingallure:ids("lila.marker"),
  lilasdutyofloyalty:ids("lila.marker"),lilastidyingword:ids("lila.marker"),
  fortifiedposition:cover,posizionefortificata:cover,flashofgenius:ids("gear.flash"),
  spallacciangelici:[...defense,...ids("gear.wings")],egidadelmythallar:defense,
  chronolometer:defense,chronolometertb11fs11:defense,chronolometertb01fs11:defense,
  chronolometertb11fs01:defense,chronolometertb01fs01:defense
};
const engine=compile(rules);
export const decide=(id,input={})=>engine.runSync("form.event."+id,input);
export const perform=(id,input,ports)=>engine.run("form.event."+id,input,ports);
