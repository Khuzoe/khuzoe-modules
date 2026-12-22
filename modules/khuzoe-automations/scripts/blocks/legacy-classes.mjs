import {compile,ref,calc} from "./core.mjs";
import {toggleState} from "./availability.mjs";
import {handCost} from "./companions.mjs";

// A link identifies only the event or calculation handled below. Document
// ownership, locks, cost receipts and rollback stay with the invoking host.
export const links={};
const list=[];
function rule(ids,name,on,...steps){
 const id="legacy."+name;
 list.push({id,on,steps});
 for(const key of ids.split(" "))(links[key.includes(".")?key:"feat.2014."+key]??=[]).push(id);
}
const input=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b);
const guard=(test,otherwise=false)=>({op:"guard",args:{test,otherwise}});
const end=value=>({op:"return",args:{value}});
const value=(ids,key,on,result)=>rule(ids,key,on,end(result));
const add=(...a)=>calc("add",...a),mul=(a,b)=>calc("mul",a,b),sub=(a,b)=>calc("sub",a,b);
const max=(a,b)=>calc("max",a,b),min=(a,b)=>calc("min",a,b);
const all=(...a)=>calc("and",...a),any=(...a)=>calc("or",...a),not=a=>calc("not",a);
const pick=(test,yes,no)=>calc("if",test,yes,no),has=(k,options)=>calc("includes",options,input(k));
const ge=(a,b)=>calc("gte",a,b),gt=(a,b)=>calc("gt",a,b);
const floor=x=>calc("floor",x),rank=input("level"),at=n=>ge(rank,n),kind=k=>eq(input("kind"),k);
const intBonus=max(1,input("intelligence"));
const physical=["bludgeoning","piercing","slashing"];
const keeper="keeper-of-giants-strength";
value("rage "+keeper,"strengthAttack","attack.check",all(eq(input("action"),"mwak"),eq(input("ability"),"str")));
value("rage","rage.damage","damage.bonus",pick(gt(input("scale"),0),floor(input("scale")),pick(at(16),4,pick(at(9),3,2))));
value("rage","rage.maintain","turn.end",any(input("persistent"),input("maintained")));
value(keeper,"sizeDamage","critical.hit",mul(max(0,input("difference")),max(0,input("strength"))));
value(keeper,"powerAttack","attack.prepare",any(gt(input("difference"),0),input("grappled")));
rule(keeper,"powerDamage","attack.hit",
 guard(input("selectedHit")),
 {op:"damage.add",args:{amount:10,ignoreCrit:true}},end(true));
value("wild-shape","form.limits","form.prepare",{
 level:rank,moon:input("moon"),combatWildShape:input("combat"),
 maxCr:pick(input("moon"),max(1,floor(calc("div",rank,3))),pick(at(8),1,pick(at(4),0.5,0.25))),
 forbidSwim:not(at(4)),forbidFly:not(at(8)),
 primalStrike:all(at(6),input("primal")),elementalWildShape:all(at(10),input("elemental")),
 beastSpells:all(at(18),input("spells")),archdruid:all(at(20),input("archdruid"))
});
value("wild-shape","form.cost","form.select",pick(input("free"),0,pick(input("elemental"),2,1)));
const rest=max(0,sub(floor(input("damage")),max(0,input("temp"))));
value("wild-shape","form.overflow","form.damage",{
 temp:max(0,sub(input("temp"),max(0,floor(input("damage"))))),
 hp:max(0,sub(input("hp"),rest)),overflow:max(0,sub(rest,max(0,input("hp"))))
});
value("arcane-recovery","slot.budget","rest.prepare",calc("ceil",calc("div",rank,2)));
value("arcane-recovery","slot.missing","rest.select",
 pick(all(at(1),not(gt(rank,5)),not(input("pact"))),max(0,sub(input("maximum"),input("current"))),0));
value("bladesong","song.bonus","effect.prepare",{ac:intBonus,concentration:intBonus,speed:10,seconds:60,skills:["acr"]});
value("song-of-defense","song.reduction","damage.prevent",min(input("damage"),mul(rank,5)));
rule("song-of-victory","song.damage","attack.hit",
 guard(all(input("active"),input("melee"))),
 {op:"damage.add",args:{amount:intBonus}},end(true));
value("arcane-ward","ward.maximum","resource.maximum",max(0,add(mul(2,rank),input("intelligence"))));
rule("arcane-ward","ward.refresh","spell.cast",
 guard(all(at(1),not(gt(rank,9)),any(input("created"),input("create"))),null),
 end(pick(input("created"),max(0,sub(input("spent"),mul(2,rank))),0)));
const absorbed=min(input("available"),input("incoming"));
const wardSuper=all(input("superSaver"),not(input("skipSuper")));
const defaultSave=calc("coalesce",input("defaultSave"),0.5);
const wardFactor=pick(input("ignore"),1,
  pick(all(input("saved"),not(input("skipSaved"))),
    pick(wardSuper,0,pick(input("superSaver"),defaultSave,calc("coalesce",input("saveMultiplier"),1))),
    pick(wardSuper,defaultSave,1)));
// null bypasses the ward, zero is a resolved damage die after a successful save.
rule("arcane-ward","ward.incoming","damage.beforeWard",
  guard(all(gt(input("amount"),0),not(input("healing")),
    not(has("type",["healing","temphp","maximum","vitality","midi-none"]))),null),
  end(max(0,floor(mul(mul(input("amount"),wardFactor),calc("coalesce",input("multiplier"),1))))));
const wardLoss=pick(gt(input("amount"),0),floor(input("amount")),calc("ceil",input("amount")));
const tempSpent=pick(gt(wardLoss,0),min(input("temporary"),wardLoss),0);
value("arcane-ward","ward.health","damage.afterWard",{
  hp:max(0,min(sub(input("maximum"),input("lostMaximum")),sub(input("hp"),sub(wardLoss,tempSpent)))),
  temporary:max(0,max(sub(input("temporary"),tempSpent),input("granted")))
});
value("arcane-ward","ward.absorb","damage.beforeResistance",{
 absorbed,available:sub(input("available"),absorbed),remaining:sub(input("incoming"),absorbed)
});

const gauntlets="thunder-gauntlets weapon.2014.thunder-gauntlets";
const launcher="lightning-launcher weapon.2014.lightning-launcher";
value("arcane-armor armor-model","armor.active","armor.prepare",
 pick(all(input("feature"),not(input("dead")),has("model",["guardian","infiltrator"])),input("model"),null));
value(gauntlets+" "+launcher,"armor.ability","attack.prepare",
 pick(input("ordinary"),pick(input("gauntlets"),"str","dex"),"int"));
value("defensive-field","field","resource.check",{
 ready:gt(input("prof"),input("spent")),next:add(input("spent"),1),replacement:ge(input("temp"),rank),temp:rank
});
value(gauntlets,"mark.disadvantage","attack.prepare",
 all(gt(calc("length",input("targets")),0),not(calc("includes",input("targets"),input("source")))));
rule(launcher,"launcher","attack.hit",
 guard(all(input("turn"),not(input("used")))),
 {op:"choice.confirm",as:"confirmed",args:{formula:"1d6",type:"lightning"}},
 guard(ref("confirmed")),
 {op:"turn.reserve",as:"reserved",args:{once:true}},guard(ref("reserved")),
 {op:"damage.addDice",args:{formula:"1d6",type:"lightning"}},end(true));

const runes="cloud-rune fire-rune frost-rune hill-rune stone-rune storm-rune";
value(runes+" master-of-runes","rune.uses","resource.maximum",pick(input("master"),2,1));
value("fire-rune stone-rune","rune.dc","save.prepare",
 pick(gt(input("prepared"),0),input("prepared"),add(8,input("prof"),input("constitution"))));
value("fire-rune","rune.fire","attack.hit",
 pick(all(input("weapon"),not(input("unarmed")),input("hit"),gt(input("uses"),0)),{formula:"2d6",type:"fire"},null));
// A confirmed damage bonus commits the use regardless of the following save.
// The receipt and the selected token remain in the host for the whole call.
rule("fire-rune","rune.invokeFire","attack.rider",
 {op:"program.run",args:{program:"legacy.rune.fire",input:{weapon:input("weapon"),unarmed:input("unarmed"),hit:input("hit"),uses:input("uses")}},as:"bonus"},
 guard(ref("bonus")),
 {op:"choice.confirm",args:{formula:ref("bonus.formula"),type:ref("bonus.type")},as:"accepted"},guard(ref("accepted")),
 {op:"target.choose",args:{among:"hits",count:1},as:"selected"},guard(ref("selected")),
 {op:"resource.reserve",args:{amount:1},as:"paid"},guard(ref("paid")),
 {op:"damage.addDice",args:{formula:ref("bonus.formula"),type:ref("bonus.type")},as:"applied"},
 {op:"resource.refund",args:{},when:not(ref("applied"))},guard(ref("applied")),
 {op:"program.run",args:{program:"response.rune.fire-rune",input:{}},as:"effect"},
 {op:"save.roll",args:{ability:ref("effect.save.ability")},as:"save"},
 {op:"trait.immune",args:{condition:ref("effect.immunity")},as:"immune",when:ref("save.failed")},
 {op:"program.run",args:{program:"response.rune.afflicted",input:{failed:ref("save.failed"),immune:ref("immune")}},as:"restrain"},
 {op:"effect.apply",args:{policy:ref("effect")},when:ref("restrain")},end(true));
value("frost-rune","rune.frost","effect.prepare",{abilities:["str","con"],rolls:["check","save"],bonus:2});
value("hill-rune","rune.hill","effect.prepare",{resist:physical});
value("cloud-rune runic-shield","redirect","attack.hit",
 all(input("ready"),gt(input("uses"),0),pick(input("cloud"),input("friendly"),not(any(input("enemy"),input("self"))))));
value("stone-rune","rune.stone","turn.end",
 all(input("enemy"),input("ready"),gt(input("uses"),0),not(input("immune"))));
rule("storm-rune","rune.influence","roll.before",
 {op:"choice.pick",args:{options:["advantage","disadvantage"]},as:"mode"},
 guard(calc("includes",["advantage","disadvantage"],ref("mode"))),
 {op:"reaction.reserve",args:{},as:"spent"},guard(ref("spent")),end(ref("mode")));
value("giants-might great-stature runic-juggernaut","giant.dice","damage.bonus",
 pick(input("juggernaut"),"1d10",pick(input("stature"),"1d8","1d6")));

const cannon="create-eldritch-cannon",nythera="feat.2024.nythera-torna",hand="feat.2024.mano-tonante";
const woodland="spell.2014.conjure-woodland-beings",fey="spell.2014.conjure-fey",spirit="spell.2014.summon-fey";
const concentration=[woodland,fey,spirit].join(" ");
const summons=[cannon,hand,nythera,concentration].join(" ");
value(woodland,"summon.count","summon.prepare",pick(has("base",[1,2,4,8]),mul(input("base"),pick(at(8),3,pick(at(6),2,1))),0));
value(cannon,"turret.stats","summon.prepare",{
 ac:pick(input("armored"),20,18),hp:add(mul(5,rank),pick(input("armored"),input("total"),0)),
 dice:pick(input("accelerator"),input("prof"),pick(input("explosive"),3,2)),speed:pick(input("fast"),30,15)
});
value(nythera,"return.allowed","summon.return",any(input("dead"),ge(input("failures"),3)));
value(nythera,"return.hp","summon.return",min(input("remaining"),input("maximum")));
rule(cannon,"ballista","attack.hit",
 guard(all(input("hit"),not(input("object")),not(input("vehicle")))),
 {op:"movement.push",args:{feet:5,range:120},as:"pushed"},end(ref("pushed")));
value(summons,"summon.health","hp.changed",
 pick(gt(input("hp"),0),pick(input("disabled"),"restore","keep"),
   pick(all(kind("cannon"),input("repairable")),pick(input("disabled"),"keep","disable"),"dismiss")));
value(concentration,"summon.end","concentration.end",pick(input("hostile"),"keep",pick(kind("fey"),"hostile","dismiss")));
// Profiles define the cost, never the untrusted player's request. The GM
// supplies the eligible slot list and keeps all opaque receipts outside JSON.
const pool=pick(kind("hand"),"charges",pick(kind("nythera"),"item",
 pick(all(kind("cannon"),eq(input("payment"),"free")),"free","slot")));
rule(summons,"summon.cost","summon.reserve",
 guard(has("kind",["hand","nythera","cannon","woodland","fey","spirit"])),
 {op:"set",as:"pool",args:{value:pool}},
 guard(any(not(eq(ref("pool"),"slot")),calc("includes",input("slots"),input("payment"))),"missing"),
 {op:"resource.reserve",as:"paid",args:{pool:ref("pool"),amount:pick(kind("hand"),handCost,1)}},
 end(ref("paid")));

// Compare facts at both boundaries. An effect activated while an
// impairment already existed expires only if that impairment recurs.
const present=(...ids)=>any(...ids.map(id=>calc("includes",input("statuses"),id)));
const unconscious=any(present("dead","unconscious"),not(gt(input("hp"),0)));
const incapacitated=any(unconscious,present("incapacitated","paralyzed","petrified","stunned"));
const gained=(now,initial)=>all(input(now),not(input(initial)));
const cleared=(now,initial)=>all(not(input(now)),input(initial));
value("rage bladesong","toggle","activity.before",toggleState);
value("rage","rage.defense","effect.prepare",
 pick(input("bear"),{resist:["acid","bludgeoning","cold","fire","force","lightning","necrotic","piercing","poison","radiant","slashing","thunder"],includeConfigured:true,exclude:["psychic"]},
 {resist:physical,includeConfigured:false,exclude:[]}));
value("rage","rage.unconscious","actor.updated",unconscious);
value("rage","rage.status","effect.check",{
 end:gained("unconscious","started"),reset:cleared("unconscious","started")
});
value("rage giants-might","strengthAdvantage","roll.before",eq(input("ability"),"str"));
value("rage","rage.attacked","attack.after",
 all(any(input("rolled"),input("attack")),any(not(input("knownRelation")),input("enemy"))));
rule("rage","rage.start","activity.after",
 {op:"effect.remove",args:{scope:"source"},when:input("active")},
 {op:"effect.remove",args:{status:"concentrating"}},
 {op:"effect.apply",args:{scope:"source"}},end(true));

value("bladesong","song.incapacitated","actor.updated",incapacitated);
value("bladesong","song.armored","equipment.check",
 any(...["medium","heavy","shield"].map(x=>calc("includes",input("equipped"),x))));
value("bladesong","song.status","effect.check",{
 end:any(gained("incapacitated","startedIncapacitated"),gained("armored","startedArmored")),
 resetArmor:cleared("armored","startedArmored"),
 resetIncapacitated:cleared("incapacitated","startedIncapacitated")
});
value("bladesong","song.attack","attack.after",all(input("weapon"),input("attack"),
 any(input("two"),eq(input("mode"),"twoHanded"),eq(input("rollMode"),"twoHanded"))));
rule("bladesong","song.start","activity.after",
 guard(all(not(input("active")),input("available"))),
 {op:"resource.reserve",args:{pool:"item",amount:1},as:"paid"},guard(ref("paid")),
 {op:"effect.apply",args:{scope:"source"},as:"created"},end(ref("created")));
value("uncanny-dodge","reactionReady","reaction.check",not(any(input("spent"),incapacitated)));
value("sneak-attack","sneak.weapon","attack.check",any(input("ranged"),all(input("melee"),input("finesse"))));
value("sneak-attack","sneak.dice","damage.bonus",{
 count:max(1,calc("ceil",calc("div",pick(input("npc"),input("challenge"),rank),2))),faces:6
});

rule(keeper,"penalty","attack.before",
 guard(all(input("power"),not(input("applied")))),
 {op:"roll.add",args:{amount:-5}},end(true));
rule(keeper,"critical","attack.hit",
 guard(all(input("critical"),eq(input("hits"),1),gt(input("amount"),0),input("ownTurn"),not(input("used")))),
 {op:"damage.add",args:{amount:input("amount"),ignoreCrit:true}},
 {op:"turn.mark",args:{},when:input("combat")},end(true));
value("fire-rune","rune.tool","roll.before",pick(eq(input("proficiency"),1),"@prof",null));
const giantRank=pick(input("juggernaut"),input("advanced"),input("normal"));
const giantSize=pick(input("juggernaut"),input("advancedSize"),input("normalSize"));
const canGrow=all(not(eq(input("current"),null)),not(eq(giantRank,null)),gt(giantRank,input("current")));
value("giants-might runic-juggernaut","giant.grow","effect.prepare",{
 size:pick(canGrow,giantSize,null),
 reach:pick(all(input("juggernaut"),ge(pick(canGrow,giantRank,calc("coalesce",input("current"),-1)),input("huge"))),5,0)
});
rule("giants-might","giant.strike","attack.hit",
 guard(all(input("weapon"),gt(input("hits"),0),any(not(input("combat")),input("ownTurn")),not(input("used")))),
 {op:"choice.confirm",as:"answer",args:{formula:input("formula")}},guard(ref("answer")),
 {op:"damage.addDice",args:{formula:input("formula")}},
 {op:"turn.mark",args:{},when:input("combat")},end(true));

export const rules=list;
export const plans=compile(rules);
export const legacy=(id,input={})=>plans.runSync("legacy."+id,input);
