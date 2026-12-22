// Event decisions shared by the table adapter and external clients. Facts are
// plain snapshots. A client binds document identity, prompts and atomic writes.
import {compile,calc,ref} from "./core.mjs";
import {markSkills} from "./rolls.mjs";
import {talentData} from "../engine/talent-data.mjs";

export const rules=[],links={},legacyLinks={},itemLinks={};
const i=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b),all=(...v)=>calc("and",...v),
  any=(...v)=>calc("or",...v),not=a=>calc("not",a),positive=a=>calc("gt",a,0),
  yes=(test,a,b)=>calc("if",test,a,b),has=(values,key)=>calc("includes",values,key);
const op=(op,args,as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const result=value=>op("return",{value});
const guard=test=>op("guard",{test,otherwise:false});
function program(keys,name,on,...steps){
  const id="response."+name;
  // A single roll may need several independent decisions. Keep existing
  // public events unambiguous when linking additional synchronous policies.
  rules.push({id,on:on+"."+name,steps});
  for(const key of keys){
    if(typeof key==="string"&&key.startsWith("campaign.")){
      (itemLinks[key.slice(9)]??=[]).push(id);
      continue;
    }
    const talent=Number.isInteger(key),index=talent?links:legacyLinks;
    const profile=talent?"talent."+key:key.includes(".")?key:"feat.2014."+key;
    (index[profile]??=[]).push(id);
  }
}
const value=(keys,name,on,v)=>program(keys,name,on,result(v));

// The activity used for an innate grant need not spend a normal slot.
// Only the grant provider determines its level and remaining uses.
const reactions=["spell.2014.counterspell","spell.2014.absorb-elements"];
const runeReactions=["cloud-rune","runic-shield","stone-rune","storm-rune"];
// Select only an unambiguous owner of the reacting actor. Neither the roller
// nor the ordering of users is part of this decision.
const one=k=>yes(eq(calc("length",i(k)),1),i(k+".0"),null);
value([...reactions,...runeReactions,"campaign.flashofgenius"],"recipient","reaction.inspect",
  yes(i("assigned"),one("assignedOnline"),
    yes(i("explicit"),one("explicitOnline"),
      yes(i("playerOwned"),one("ownersOnline"),i("gm")))));
const counter=eq(i("id"),"counterspell"),absorb=eq(i("id"),"absorb-elements");
const inactive=["dead","incapacitated","paralyzed","stunned","unconscious"];
value([...reactions,...runeReactions,"stones-endurance"],"ready","reaction.inspect",all(
  not(i("spent")),not(any(...inactive.map(s=>has(i("statuses"),s)))),
  any(i("rune"),all(positive(i("hp")),not(has(i("statuses"),"petrified"))))
));
value(reactions,"source","reaction.inspect",
  yes(any(counter,absorb),{minimum:yes(counter,3,1),edition:2014,grant:counter},null));
value(reactions,"payment","reaction.inspect",all(
  eq(i("requested"),i("actual")),not(i("manual")),
  yes(i("grant"),all(i("granted"),eq(i("grantLevel"),i("level"))),
    all(eq(i("edition"),i("requiredEdition")),calc("gte",i("level"),i("minimum")),positive(i("available"))))
));
value([reactions[1]],"element","reaction.inspect",not(any(i("immune"),i("resistant"))));
value([reactions[0]],"cast","reaction.inspect",all(i("spell"),not(i("alreadyReacted")),
  has([0,1,2,3,4,5,6,7,8,9],i("castLevel")),calc("lte",i("base"),i("castLevel"))));

// The same predicates decide when an effect modifies a roll and when the
// attack consumes it. This keeps preview and effect expiration in agreement.
const modifiers=[14,26,84,104,139,213];
const weapon=i("weapon"),melee=i("melee"),type=i("type");
const allowed=tag=>all(weapon,any(
  all(eq(tag,"powerSwing"),melee,i("heavy")),
  all(eq(tag,"powerShot"),not(melee)),
  has(["offhand","rally","precise","radiant"],tag)
));
const active=tag=>all(has(i("tags"),tag),allowed(tag));
value(modifiers,"applies","roll.weapon",allowed(i("tag")));
const power=any(active("powerSwing"),active("powerShot"));
value([...modifiers,76],"weapon","roll.weapon",{
  attack:yes(power,-5,0),advantage:active("precise"),
  damage:yes(power,10,0),
  dice:["precise","rally"].map(tag=>yes(active(tag),"1d8",null)),
  ability:yes(all(active("offhand"),i("twoWeapon"),not(i("hasModifier"))),calc("max",0,i("modifier")),null),
  convert:yes(active("radiant"),"radiant",null),
  bonus:yes(all(weapon,i("infused"),i("element")),{formula:"1d4",type:i("element"),magic:true,critical:true},null)
});
value([25,74,218,223],"dice","roll.damage",{
  reroll:yes(all(i("spell"),eq(type,"fire"),i("flames")),1,0),
  minimum:yes(all(i("spell"),has(i("affinity"),type)),2,0),
  maximize:has(i("maximize"),type)
});
value([214,243],"damage","roll.damage",not(has(["healing","temphp"],type)));
program([214],"bloodshed","roll.damage",
  guard(all(i("enabled"),i("bloodied"),any(weapon,i("attack")))),
  op("turn.claim",{key:"bloodshed"},"used"),guard(ref("used")),result(i("proficiency")));
value([144],"trackHealing","health.prepare",all(i("enabled"),i("turn"),i("gain"),positive(i("constitution"))));
value([144],"confirmHealing","health.confirm",yes(all(i("sameActor"),i("sameTurn"),i("gain")),"fortitude",null));
value([211],"death","roll.death",has(i("talents"),211));
const onOne=[204,205,206,207,210,212],notices=[...onOne,61,135];
const natural=i("die"),kind=i("kind");
value(notices,"natural","roll.complete",notices.map(n=>
  yes(all(has(i("talents"),n),n===61?all(has([1,20],natural),has(["Attack","SavingThrow"],kind)):
    n===135?all(eq(natural,20),eq(kind,"Attack")):eq(natural,1)),n,null)));
const physical=has(["bludgeoning","piercing","slashing"],type);
const talent=n=>has(i("talents"),n);
value([25,91,135,211,262],"ignore","damage.preview",any(
  all(physical,talent(135)),all(eq(type,"poison"),talent(91)),all(eq(type,"radiant"),talent(262)),
  all(eq(type,"necrotic"),talent(211),eq(i("identifier"),"chilltouch")),
  all(i("spell"),has(i("affinity"),type))
));

// Range refers to the triggering token. The table allows the redirected
// attack to go to any other visible creature on the same scene.
const rune=(key,name,on,v)=>value([key],"rune."+name,on,v);
const skills={"cloud-rune":["dec","slt"],"frost-rune":["ani","itm"],"stone-rune":["ins"],"storm-rune":["arc"]};
value(Object.keys(skills),"rune.skill","roll.check",
  any(...Object.entries(skills).map(([id,list])=>all(eq(i("id"),id),has(list,i("skill"))))));
rune("hill-rune","save","roll.save",has(i("statuses"),"poisoned"));
rune("giants-might","sizes","form.configure",{baseSize:"lg",juggernautSize:"huge"});
const effects={
  "frost-rune":{seconds:600},"hill-rune":{seconds:60},"storm-rune":{seconds:60},"giants-might":{seconds:60},
  "fire-rune":{seconds:60,statuses:["restrained"],immunity:"restrained",save:{turn:"end",ability:"str",successes:1},
    damage:{turn:"start",formula:"2d6",type:"fire"}},
  "stone-rune":{seconds:60,statuses:["charmed","incapacitated"],immunity:"charmed",speed:0,save:{turn:"end",ability:"wis",successes:1}}
};
for(const [id,effect] of Object.entries(effects)){
  rune(id,id,"effect.prepare",{...effect,expiry:"turnStart"});
}
value(["fire-rune","stone-rune"],"rune.afflicted","save.resolve",all(i("failed"),not(i("immune"))));
const trigger={
  "cloud-rune":{feet:30,hits:1},"runic-shield":{feet:60,hits:1},
  "stone-rune":{feet:30},"storm-rune":{feet:60}
};
for(const [id,{feet,hits}] of Object.entries(trigger)){
  const valid=hits?all(i("attack"),eq(i("hits"),hits)):id==="stone-rune"?
    all(has(["character","npc"],i("type")),not(i("dead")),not(i("self"))):true;
  rune(id,"window."+id,"reaction.inspect",yes(valid,{feet,sight:true},null));
}
rune("cloud-rune","redirect","target.inspect",not(any(i("attacker"),i("original"))));
rune("runic-shield","reroll","attack.reroll",{faces:20,formula:"1d20",count:1});
rune("runic-shield","replace","attack.replace",calc("add",calc("sub",i("total"),i("previous")),i("fresh")));

// Identical transaction for all reactions that also spend a feature use.
// Receipts and selected documents are private to the client. A failed
// technical chat message is harmless except when it was the actual save.
for(const [key,mode] of [["stone-rune","save"],["cloud-rune","redirect"],["runic-shield","reroll"]]){
  program([key],"rune.invoke."+key,"reaction.resolve",
    op("choice.confirm",{},"accepted"),guard(ref("accepted")),
    op("resource.reserve",{reaction:true,amount:1},"debited"),guard(ref("debited")),
    op("activity.invoke",{required:mode==="save"},"completed"),
    ...(mode==="save"?[]:[op("attack."+mode,{reactions:false},"applied")]),
    op("resource.refund",{},null,not(ref(mode==="save"?"completed":"applied"))),
    result(ref(mode==="save"?"completed":"applied"))
  );
}
const campaign=["campaign.fratturaarcana"];
const chrono=["chronolometer","chronolometertb11fs11","chronolometertb01fs11","chronolometertb11fs01","chronolometertb01fs01"]
  .map(k=>"campaign."+k);
const gear=[...campaign,...chrono,"campaign.boondellasintoniarapida","campaign.spallacciangelici",
 "campaign.astralaegis","campaign.lamadelvento","campaign.bolladeltempo","campaign.anellodellacostituzione",
 "campaign.manipolazionegravitazionale","campaign.trascendenzadelmythallar","campaign.egidadelmythallar"];
value(gear,"day","time.inspect",calc("floor",calc("div",i("seconds"),86400)));
value([...chrono,...campaign,"campaign.bolladeltempo","campaign.spallacciangelici"],"period","resource.inspect",
  yes(eq(i("key"),"wings"),"lr","day"));
value(["campaign.spallacciangelici"],"wingsReady","reaction.inspect",all(i("equipped"),positive(i("previous")),eq(i("hp"),i("previous"))));
value(["campaign.boondellasintoniarapida"],"attune","attunement.inspect",{
  slots:calc("coalesce",i("maximum"),3),available:all(not(i("spent")),i("add"),any(i("remove"),i("allowed")))
});
value(["campaign.lamadelvento"],"wind","resource.inspect",{native:eq(i("maximum"),3),maximum:3});
value(["campaign.manipolazionegravitazionale"],"cross","target.inspect",all(i("hostile"),i("active")));
value(["campaign.trascendenzadelmythallar"],"slots","slot.inspect",[1,2,3]);
value(gear,"spent","resource.inspect",yes(eq(i("period"),"day"),eq(i("date"),i("today")),i("marked")));
value(gear,"worn","item.inspect",all(i("available"),i("equipped"),i("attuned")));
value(campaign,"grant","spell.inspect",{feature:"fratturaarcana"});
value(campaign,"grantItem","spell.inspect",all(i("available"),eq(type,"spell"),eq(i("identifier"),i("requested")),
  eq(i("level"),i("grantedLevel"))));
value(campaign,"grantOutcome","spell.finish",{
  commit:all(i("created"),any(not(i("aborted")),i("countered"))),
  completed:all(i("created"),not(i("aborted")))
});
// Class and subclass styles are filtered separately by progress.style.
export const styles=Object.freeze({114:"archery",115:"defense",116:"dueling",117:"great",118:"interception",
  119:"protection",120:"thrown",121:"unarmed",139:"two",148:"blind"});
const styleKeys=Object.keys(styles).map(Number);
value([73,...styleKeys],"styles","actor.prepare",[
  ...styleKeys.map(n=>yes(talent(n),styles[n],null)),yes(talent(73),i("selected"),null)
]);
value([25,140,73],"copies","actor.prepare",{multiple:[25,140],affinity:25,style:73});
value([214,217,228,259],"bloodied","health.inspect",all(positive(i("maximum")),calc("lte",i("hp"),calc("div",i("maximum"),2))));
value([94],"doubleBlade","weapon.inspect",any(...["doublebladedscimitar","scimitardoublebladed"].map(k=>has(i("names"),k))));
value([8],"paired","actor.prepare",calc("fold",i("weapons"),0,calc("add",ref("$memo"),
  yes(all(ref("$row.melee"),not(ref("$row.two"))),1,0))));
value([36],"armorCap","actor.prepare",calc("fold",i("equipment"),{matched:false,dex:null},
  yes(all(not(ref("$memo.matched")),eq(ref("$row.type"),"medium")),{matched:true,dex:ref("$row.dex")},ref("$memo"))));
// A portable mapping of the active talent rows to the existing talentRoll
// inputs. Reuse it for previews and resolutions, including the target.
const rows={
  armor:10,sharpshooter:14,crossbow:21,durable:24,elven:68,flames:74,gunner:80,poisonSave:81,
  finesse:94,modern:117,nimble:128,fortitude:144,antiScry:212,bloodshed:214,bountiful:215,
  tempest:228,healer:230,bomber:231,greaterHealing:243,desperate:259,alluring:264,sunEyes:267
};
value(Object.values(rows),"features","roll.prepare",Object.fromEntries(Object.entries(rows).map(([k,n])=>[k,talent(n)])));
const marks=markSkills.map((_,k)=>[192+k,240+k]);
value(marks.flat(),"marks","roll.check",marks.map(([base,greater])=>yes(talent(base),{base,greater:talent(greater)},null)));
value([136],"debit","slot.spent",all(i("spell"),i("slot"),i("consume"),not(i("free")),i("known"),
  has([1,2,3,4],i("rank")),positive(i("before")),eq(i("after"),calc("sub",i("before"),1))));
value([136],"receipt","slot.spent",eq(i("debits"),1));
value([...modifiers,218,223],"expire","activity.after",any(i("maximized"),all(i("attack"),i("applies"))));
value([52,53,54,55,89],"origin","spell.prepare",yes(has([52,53,54],i("row")),82,yes(has([55,89],i("row")),97,null)));
value([52,53,54,89],"spellSetup","spell.prepare",{
  choose:eq(i("ability"),"mental"),origin:yes(has([52,53,54],i("row")),82,yes(eq(i("row"),89),97,null)),
  third:3
});
// Ability selection preserves the catalogue's tie order. The client supplies
// the six modifiers and recorded choices, never a document or comparator.
const mental=["int","wis","cha"],abilities=["str","dex","con",...mental];
const score=abilities.reduce((fallback,k)=>yes(eq(ref("$row"),k),i("mods."+k),fallback),0);
program(talentData.filter(d=>d.recipe).map(d=>d.row),"ability","talent.prepare",
  op("return",{value:i("configured")},null,has(abilities,i("configured"))),
  op("return",{value:i("ability")},null,has(abilities,i("ability"))),
  op("return",{value:yes(calc("gte",i("mods.str"),i("mods.con")),"str","con")},null,eq(i("ability"),"strong")),
  op("return",{value:i("inherited")},null,i("inherited")),
  op("return",{value:i("score")},null,all(not(eq(i("ability"),"mental")),i("score"))),
  op("set",{value:yes(eq(i("ability"),"mental"),mental,calc("coalesce",i("from"),mental))},"eligible"),
  op("return",{value:i("casting")},null,has(ref("eligible"),i("casting"))),
  op("set",{value:calc("fold",ref("eligible"),{key:null,mod:0},
    yes(any(not(ref("$memo.key")),calc("gt",score,ref("$memo.mod"))),{key:ref("$row"),mod:score},ref("$memo")))},"best"),
  result(ref("best.key")));
// Common attack and reaction decisions. The adapter measures distances and
// projects scene vectors, the rules own range, status and angle thresholds.
const hitKeys=["spell.2014.shield","spell.2014.magic-missile"];
value([reactions[0]],"counterWindow","reaction.inspect",all(
  not(any(i("duplicate"),i("aborted"),i("done"))),
  any(i("delegated"),all(i("eligible"),i("available")))
));
const attackKeys=["spell.2014.booming-blade","spell.2014.green-flame-blade","runic-shield","cloud-rune"];
const activation=i("activation"),id=i("id");
const triggerKind=(name,types)=>all(eq(id,name),has(["","action","reaction","reactionmanual",...types],activation));
value([...hitKeys,...reactions],"reactionKind","reaction.inspect",
  yes(triggerKind("shield",["reactionhit","reactionattacked"]),"hit",
  yes(triggerKind("counterspell",["reactionspell"]),"counter",
  yes(triggerKind("absorb-elements",["reactiondamage"]),"absorb",
  yes(has(["reactionhit","reactionattacked"],activation),"hit",
  yes(calc("startsWith",activation,"reaction"),"manual",""))))));
value(hitKeys,"hitActivity","reaction.inspect",all(eq(i("kind"),"hit"),not(i("damage")),
  not(has(["attack","save","damage","heal"],type)),not(all(i("shield"),i("multiple"),not(i("explicit"))))));
value(hitKeys,"hitSlot","reaction.inspect",all(positive(i("available")),calc("gte",i("level"),i("base"))));
value(hitKeys,"missile","reaction.inspect",{
  missile:eq(i("trigger"),"magic-missile"),
  blocked:all(eq(i("trigger"),"magic-missile"),i("protected")),
  eligible:all(eq(i("spell"),"shield"),i("marked"))
});
value(hitKeys,"hitWindow","attack.hit",
  not(any(i("reaction"),i("fumble"),all(i("internal"),not(any(i("projectile"),i("blow")))))));
value([...hitKeys,...reactions],"expense","activity.after",yes(i("internal"),null,
  yes(any(i("reaction"),calc("startsWith",activation,"reaction")),"reaction",
  yes(all(i("combat"),has(["action","bonus"],activation)),activation,null))));
const near=all(calc("ne",i("feet"),null),calc("lte",i("feet"),5));
const present=(key,status)=>has(i(key),status);
const causes=(key,statuses)=>statuses.map(s=>yes(present(key,s),s,null));
value(attackKeys,"attacker","attack.prepare",{
  advantage:present("statuses","invisible"),disadvantage:causes("statuses",["prone","poisoned","blinded","restrained"])
});
value(attackKeys,"defender","attack.prepare",{
  disadvantage:present("statuses","invisible"),
  advantage:causes("statuses",["blinded","restrained","paralyzed","stunned","petrified","unconscious"])
});
value(attackKeys,"reach","attack.prepare",{
  prone:yes(i("prone"),yes(near,"advantage","disadvantage"),null),
  flank:all(near,i("melee"),i("hostile"))
});
program(attackKeys,"flank","attack.prepare",
  guard(all(i("ally"),not(i("incapacitated")),not(i("down")),calc("lt",i("dot"),0),calc("lte",i("sine"),0.01))),
  op("range.check",{feet:5},"near"),result(ref("near")));
const protectionSpell="spell.2014.protection-from-evil-and-good";
export const protectionTypes=["aberration","celestial","elemental","fey","fiend","undead"];
value([protectionSpell],"protected","effect.inspect",has(protectionTypes,i("type")));
const charms=["charm-person","charm-monster","dominate-person","dominate-beast","dominate-monster","hypnotic-pattern"];
const fears=["fear","cause-fear"];
value([protectionSpell,...[...charms,...fears,"ray-of-sickness"].map(id=>"spell.2014."+id)],"inferStatus","save.inspect",
  yes(has(charms,i("id")),"charmed",yes(has(fears,i("id")),"frightened",yes(eq(i("id"),"ray-of-sickness"),"poisoned",null))));
value([protectionSpell],"saveGuard","save.inspect",any(i("resistant"),all(i("protected"),has(["charmed","frightened","possessed"],i("status")))));
value(["spell.2014.darkness","spell.2014.fog-cloud"],"sense","attack.prepare",
  any(...["dark","blind","tremor","trueSight"].map(k=>all(k==="dark"?i("magical"):true,positive(i(k)),calc("gte",i(k),i("feet"))))));
value([protectionSpell],"spellResistance","save.inspect",all(i("spell"),i("resistant")));
value(["spell.2014.darkness","spell.2014.fog-cloud"],"obscurity","attack.prepare",
  {advantage:not(i("defenderSees")),disadvantage:not(i("sourceSees"))});
export const plans=compile(rules);
export const response=(name,input,ports)=>plans.runSync("response."+name,input,ports);
