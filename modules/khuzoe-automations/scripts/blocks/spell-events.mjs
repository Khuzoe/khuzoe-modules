import {ref,calc} from "./core.mjs";
import {pulseRepeated,pulseOutsideTurn} from "./availability.mjs";

const i=key=>ref("input."+key);
const op=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>op("guard",{test}),done=value=>op("return",{value});
const eq=(a,b)=>calc("eq",a,b),all=(...v)=>calc("and",...v),any=(...v)=>calc("or",...v);
const yes=(test,a,b)=>calc("if",test,a,b),not=test=>calc("not",test);
const sub=(a,b)=>calc("sub",a,b),gt=(a,b)=>calc("gt",a,b),floor=n=>calc("floor",n);
const fallback=(k,v)=>calc("coalesce",i(k),v);
export const spellEventLinks={},rules=[];
function event(id,on,...steps){
 const name="spell.proc."+id;
 (spellEventLinks["spell.2014."+id.split(".")[0]]??=[]).push(name);
 rules.push({id:name,on,steps});
}

// A remote application carries the bonus, not a cast level. Keep the same
// discrete bonuses as standard Aid for every slot and both editions.
const aidBase=2;
const aidAmounts=Array.from({length:9-aidBase+1},(_,rank)=>5*(rank+1));
event("aid.request","effect.validate",
 guard(calc("includes",aidAmounts,i("amount"))),done({level:aidBase}));
event("aid.upgrade","effect.prepare",
 op("return",{value:{action:"review"}},null,any(i("conflicting"),gt(i("live"),1),all(gt(i("live"),0),not(gt(i("current"),0))))),
 op("return",{value:{action:"retain"}},null,gt(i("current"),i("amount"))),
 done({action:"apply",increase:sub(i("amount"),i("current")),seconds:fallback("seconds",28800)}));
event("aid.expire","effect.remove",guard(gt(i("amount"),0)),
 op("set",{value:sub(i("raw"),i("amount"))},"rest"),
 done(calc("max",0,calc("min",calc("coalesce",i("maximum"),ref("rest")),ref("rest")))));
spellEventLinks["spell.2024.aid"]=[...spellEventLinks["spell.2014.aid"]];
event("shield.expiry","effect.prepare",
 done({expiry:"turnStart",units:yes(i("combat"),"turns","seconds"),value:yes(i("combat"),1,6),
   superseded:["turnStartSource","turnStart"]}));
event("guardian-of-faith.interval","turn.resolve",done(floor(calc("div",i("time"),6))));
event("booming-blade.mark","attack.hit",
 guard(i("hit")),done({seconds:12,end:["turnStartSource"],replace:true}));
event("protection-from-evil-and-good.block","effect.before",
 done(any(...["charmed","frightened","possessed"].map(s=>calc("includes",i("statuses"),s)))));
event("chaos-bolt.dice","damage.inspect",done({faces:8,count:2}));
event("vampiric-touch.contact","damage.after",done(all(eq(i("hits"),1),not(i("healed")))));
event("flame-blade","activity.prepare",
 done({count:calc("add",3,floor(calc("div",calc("max",0,sub(i("level"),2)),2))),sides:6}));
event("toll-the-dead","activity.prepare",guard(gt(i("maximum"),i("hp"))),done(12));
event("wither-and-bloom","target.before",guard(not(i("internal"))),
 op("target.choose",{prompt:"Scegli nell’area la creatura a cui offrire i Dadi Vita. Annulla per infliggere solo danni.",skipDeadAndUnconscious:false},"target"),
 guard(ref("target")),op("target.exclude",{uuid:ref("target")}));
event("destructive-wave","damage.bonus",
 op("choice.pick",{options:["radiant","necrotic"],labels:"damageTypes"},"type"),
 op("damage.addDice",{count:5,sides:6,type:calc("coalesce",ref("type"),"radiant")}));
event("ray-of-enfeeblement","damage.roll",guard(all(i("weapon"),eq(i("ability"),"str"))),
 done(floor(calc("div",i("total"),2))));
for(const id of ["hex","hunters-mark"]){
 const weapon=id==="hunters-mark";
 event(id,"attack.hit",guard(all(i("attack"),i("hit"),i("marked"),weapon?i("weapon"):true)),
   op("damage.bonus",{formula:fallback("formula","1d6"),type:weapon?i("type"):fallback("storedType","necrotic")}));
}
event("spirit-shroud","attack.hit",
 guard(all(i("attack"),i("creatures"))),
 op("token.within",{feet:10},"near"),guard(ref("near")),
 op("damage.bonus",{formula:fallback("formula","1d8"),type:fallback("storedType","necrotic")}),
 op("effect.apply",{identifier:"spirit-shroud-no-healing",kind:"no-healing",immunity:"healing",seconds:6,
   expiry:["turnStartSource"],replace:true}));
event("spirit-shroud.slow","area.enter",done({penalty:-10,seconds:6}));
for(const [id,feet,melee] of [["fire-shield",5,true],["shadow-of-moil",10,false]]){
 event(id,"attack.hit",guard(melee?i("melee"):i("attack")),
   op("token.within",{feet,wallsBlock:true},"near"),guard(ref("near")),
   op("damage.apply",{formula:fallback("formula","2d8"),type:fallback("storedType","fire")}));
}
event("beacon-of-hope","healing.before",guard(i("healing")),
 op("dice.maximum",{type:"healing"},"maximum"),
 op("set",{value:sub(ref("maximum"),calc("abs",i("rolled")))},"extra"),
 guard(gt(ref("extra"),0)),op("healing.increase",{amount:ref("extra")}));
event("warding-bond.part","damage.after",guard(gt(i("value"),0)),
 guard(not(calc("includes",["none","healing","temphp","maximum","vitality","midi-none"],i("type")))),done(true));
event("warding-bond.share","damage.after",guard(gt(i("total"),0)),
 done(yes(i("last"),sub(i("amount"),i("assigned")),floor(calc("div",calc("mul",i("amount"),i("value")),i("total"))))));
event("warding-bond.remaining","token.move",guard(eq(i("remaining"),0)),op("effect.remove"),done(true));
event("tashas-otherworldly-guise","attack.before",guard(i("weapon")),
 done({property:"mgc",ability:yes(all(i("ability"),gt(fallback("caster",-999),fallback("current",-999))),i("ability"),null)}));
event("chill-touch","attack.before",guard(all(i("undead"),i("targetsCaster"))),done({disadvantage:true}));
event("charm-person","damage.after",guard(gt(calc("add",i("hp"),i("temporary")),0)),guard(any(i("caster"),i("ally"))),op("effect.remove"));
event("shadow-blade","attack.before",
 op("choice.confirm",{prompt:"Il bersaglio si trova in luce fioca o oscurità?"},"dim"),guard(ref("dim")),
 op("roll.advantage",{source:"khuzoe-shadow-blade",label:"Shadow Blade: luce fioca/oscurità"}));
event("shadow-blade.throw","attack.after",guard(all(not(i("aborted")),i("thrown"))),
 op("item.update",{equipped:false,quantity:0}));
event("shadow-blade.recall","action.prepare",done({
  recall:any(not(i("equipped")),eq(i("quantity"),0)),
  unavailable:eq(i("quantity"),0)
}));
event("faerie-fire","attack.before",
 op("roll.remove",{type:"DIS",sources:yes(i("seesTarget"),["invisible foe","Defender not detected"],["invisible foe"])},null,i("target")),
 op("roll.advantage",{label:"Faerie Fire"},null,all(i("target"),i("faerie"),i("seesTarget"))),
 op("roll.remove",{type:"ADV",sources:yes(i("seesSource"),["Attacker invisible","Attacker not detected"],["Attacker invisible"])},null,i("source")));
spellEventLinks["spell.2014.branding-smite"]=["spell.proc.faerie-fire"];
event("shadow-of-moil.sight","attack.before",
 op("roll.advantage",{source:"khuzoe-moil",label:"Shadow of Moil"},null,all(i("source"),not(i("seesSource")))),
 op("roll.disadvantage",{source:"khuzoe-moil",label:"Shadow of Moil"},null,all(i("target"),not(i("seesTarget")))));

// Follow-ups inherit their original cast. Activation, damage and save are
// independent operations; only the initial cast may request a spell slot.
const bindings=new Map();
export const specialEvent=(event,key)=>bindings.get(event+"."+key);
function bind(id,on,key,...steps){
 event(id,on,...steps);
 bindings.set(on+"."+key,"spell.proc."+id);
}
const approve=(test,reason)=>op("guard",{test,otherwise:{reason}});
const count=i("count"),extra=calc("max",0,sub(i("level"),i("base")));
const free={spellSlot:false,resources:false};
for(const [id,key] of [["heat-metal","heatMetalPulse"],["holy-weapon","holyWeaponDismiss"],["vampiric-touch","vampiricTouchAttack"]]){
 bind(id+".follow","activity.use",key,
   approve(i("active"),"l'incantesimo non è attivo."),
   approve(i("concentration"),"la concentrazione è terminata."),
   ...(key==="heatMetalPulse"?[
     approve(not(pulseRepeated),"l'oggetto è già stato riscaldato in questo turno."),
     approve(not(pulseOutsideTurn),"l’impulso è disponibile nel tuo turno.")
   ]:[]),
   done({configure:false,consume:free,consumeUsage:false,scaling:extra,level:i("level")}));
}
bind("dragons-breath.follow","activity.use","dragonBreath",
 approve(i("granted"),"il soffio non è più attivo."),done({granted:true}));
for(const [id,keys] of [["heat-metal",["heatMetalDamage","heatMetalHeld"]],["holy-weapon",["holyWeaponBurst"]],["chaos-bolt",["chaosBoltBounce"]]]){
 for(const key of keys){
   const bounce=key==="chaosBoltBounce";
   bind(id+"."+key,"activity.rider",key,
     done({configure:false,consume:{...free,action:false},scaling:false,internal:!bounce,autoRoll:bounce?"onHit":null,
       slotGrowth:extra}));
 }
}
bind("heat-metal.prepare","spell.prepare","heatMetal",
 approve(gt(count,0),"seleziona chi è in contatto con l'oggetto metallico."),done({ready:true}));
bind("dragons-breath.prepare","spell.prepare","dragonsBreath",
 approve(eq(count,1),"seleziona una sola creatura."),
 op("choice.pick",{prompt:"Scegli il tipo di danno del soffio.",options:["acid","cold","fire","lightning","poison"],labels:"damageTypes"},"type"),
 guard(calc("includes",["acid","cold","fire","lightning","poison"],ref("type"))),done({damageType:ref("type")}));
bind("holy-weapon.prepare","spell.prepare","holyWeapon",
 approve(eq(count,1),"seleziona una sola creatura."),
 op("item.list",{type:"weapon",subject:"target"},"weapons"),
 approve(gt(calc("length",ref("weapons")),0),"il bersaglio non possiede armi."),
 op("item.choose",{prompt:"Scegli l'arma da potenziare.",single:true},"chosen"),
 guard(calc("includes",ref("weapons"),ref("chosen"))),done({weaponUuid:ref("chosen")}));
bind("heat-metal.cast","spell.cast","heatMetal",guard(gt(calc("length",i("targets")),0)),
 op("effect.start",{seconds:60,unhide:["heatMetalPulse"],contacts:i("targets"),level:i("level")},"created"),guard(ref("created")),
 op("program.run",{program:"ongoing.heat",input:{level:i("level"),turn:i("turn"),initial:true,targets:i("targets")}}));
bind("vampiric-touch.cast","spell.cast","vampiricTouch",
 op("effect.start",{seconds:60,unhide:["vampiricTouchAttack"],level:i("level")}),
 op("program.run",{program:"ongoing.touch",input:{level:i("level")}}));
event("mirror-image.cast","spell.cast",
 op("effect.remove",{kind:"mirror-image",all:true}),
 op("effect.apply",{kind:"mirror-image",duplicates:3,seconds:60}));
event("mirror-image.check","attack.before",
 guard(all(eq(i("activity"),"attack"),i("attack"),not(i("fumble")))),
 op("target.visible",{},"visible"),guard(ref("visible")),
 op("target.sense",{modes:["blindsight","seeAll"]},"sensed"),guard(not(ref("sensed"))),
 op("set",{value:calc("max",i("trueSight"),i("blindSight"))},"distance"),
 op("token.within",{feet:ref("distance")},"close",gt(ref("distance"),0)),
 done(not(ref("close"))));
event("holy-weapon.cast","spell.cast",
 guard(all(i("weapon"),i("bearer"))),
 op("effect.remove",{kind:"holy-weapon-target",sameWeapon:true}),
 op("effect.start",{seconds:3600,unhide:["holyWeaponDismiss"]},"active"),guard(ref("active")),
 op("item.enchant",{property:"mgc",seconds:3600,kind:"holy-weapon-enchantment"}),
 op("effect.apply",{kind:"holy-weapon-target",seconds:3600,bright:30,dim:60}));
event("holy-weapon.light","light.prepare",
 done({bright:calc("max",i("bright"),i("currentBright")),dim:calc("max",i("dim"),i("currentDim"))}));
