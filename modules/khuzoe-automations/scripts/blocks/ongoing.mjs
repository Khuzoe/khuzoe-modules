import {compile,ref,calc} from "./core.mjs";

const input=k=>ref("input."+k);
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=(test,otherwise)=>step("guard",{test,...(otherwise!==undefined?{otherwise}:{})});
const set=(as,value)=>step("set",{value},as);
const result=value=>step("return",{value});
const eq=(a,b)=>calc("eq",a,b);
const present=v=>calc("ne",v,null);
const pick=(test,a,b)=>calc("if",test,a,b);
const not=v=>calc("not",v);
const yes=(...args)=>calc("and",...args);
const any=(...args)=>calc("or",...args);
const gte=(a,b)=>calc("gte",a,b);
const positive=a=>calc("gt",a,0);
const valid=(v,options)=>calc("includes",options,v);
const rule=(id,on,...steps)=>({id,on,steps});
const choice=ref("choice"),contacts=ref("contacts"),duplicates=input("duplicates");
const options=["drop","hold","unable"];
const elements=["acid","cold","fire","force","lightning","poison","psychic","thunder"];
const damageType=die=>elements.reduceRight((value,type,j)=>pick(eq(die,j+1),type,value),null);
const chooseDamage=(types,prompt)=>step("choice.pick",{options:types,prompt,labels:"damageTypes"},"type");
const zap=(key,targets,as,when)=>step("activity.roll",{key,targets,level:input("level")},as,when);

const special=[
  rule("ongoing.heat","spell.pulse",
    guard(any(input("initial"),not(input("turn")),yes(not(input("otherTurn")),not(eq(input("turn"),input("previous")))))),
    step("target.resolve",{group:"contacts",fallback:"selected",initial:input("targets")},"contacts"),
    guard(positive(calc("length",contacts))),
    zap("heatMetalDamage",contacts,"rolled"),
    guard(ref("rolled")),
    step("target.each",{program:"ongoing.heat.contact",targets:contacts,damageType:"fire",input:{level:input("level")}},"remaining"),
    step("effect.update",{contacts:ref("remaining"),lastPulseTurn:input("turn")})
  ),
  // Skip, cancellation, and immunity leave the previous contact unchanged.
  // Unable to remove an item still requires a save, but cannot end contact.
  rule("ongoing.heat.contact","damage.applied",
    guard(positive(input("damage")),true),
    step("choice.pick",{prompt:"l'oggetto è rovente.",owner:"target",options,
      labels:["Lo lascio cadere","Provo a trattenerlo (TS COS)","Non posso toglierlo (es. armatura)"]},"choice"),
    guard(valid(choice,options),true),
    step("save.roll",{key:"heatMetalHeld",ability:"con",level:input("level")},"saved",not(eq(choice,"drop"))),
    guard(any(eq(choice,"drop"),present(ref("saved"))),true),
    set("held",any(eq(choice,"unable"),eq(ref("saved"),true))),
    step("effect.remove",{kind:"heat-metal-held",sameItem:true}),
    step("effect.apply",{kind:"heat-metal-held",label:"Oggetto trattenuto",seconds:12,dependent:true,
      expiry:["turnStartSource"],changes:[["penalty","attack.all"],["penalty","ability.check.all"]]},null,ref("held")),
    step("notice.show",{text:"lascia l'oggetto riscaldato. Gli impulsi non lo danneggeranno finché non torna in contatto."},null,not(ref("held"))),
    result(ref("held"))
  ),
  rule("ongoing.mirror","attack.beforeHit",
    guard(positive(duplicates)),
    set("threshold",pick(gte(duplicates,3),6,pick(eq(duplicates,2),8,11))),
    step("dice.roll",{formula:"1d20"},"divert"),
    guard(gte(ref("divert"),ref("threshold"))),
    step("hit.remove",{groups:["hitTargets","hitTargetsEC"]}),
    guard(any(input("critical"),gte(input("attack"),calc("add",10,input("dexterity"))))),
    step("effect.remove",{},null,eq(duplicates,1)),
    step("effect.update",{duplicates:calc("sub",duplicates,1)},null,calc("gt",duplicates,1))
  ),
  rule("ongoing.touch","damage.applied",
    step("damage.measure",{type:"necrotic"},"dealt"),
    set("amount",calc("floor",calc("div",ref("dealt"),2))),guard(positive(ref("amount"))),
    step("event.claim",{},"claimed"),guard(ref("claimed")),
    step("healing.grant",{target:"caster",amount:ref("amount"),magic:true})
  ),
  rule("ongoing.holy","attack.hit",
    guard(yes(input("sameWeapon"),input("weaponAttack"))),
    step("event.claim",{},"claimed"),guard(ref("claimed")),
    step("damage.addDice",{count:2,sides:8,type:"radiant"})
  ),
  rule("ongoing.holy.burst","spell.dismiss",
    step("target.choose",{multiple:true,allowEmpty:true,prompt:"Scegli le creature da colpire. Conferma senza selezioni per terminarla senza bersagli."},"targets"),
    guard(present(ref("targets"))),
    set("any",positive(calc("length",ref("targets")))),
    zap("holyWeaponBurst",ref("targets"),"resolved",ref("any")),
    guard(any(not(ref("any")),ref("resolved"))),
    step("effect.apply",{group:"failedSaves",kind:"holy-weapon-blind",label:"Accecato",statuses:["blinded"],seconds:60,
      repeat:{turn:"end",ability:"con",magic:true}},null,ref("any")),
    step("effect.remove",{target:"source"}),step("concentration.end")
  ),
  rule("ongoing.chaos","damage.prepare",
    set("a",damageType(input("first"))),set("b",damageType(input("second"))),
    guard(yes(present(ref("a")),present(ref("b")))),
    set("options",[ref("a"),ref("b")]),set("bounce",eq(ref("a"),ref("b"))),
    {...chooseDamage(ref("options"),"Scegli il tipo di danno fra i due d8."),when:not(ref("bounce"))},
    set("damageType",pick(valid(ref("type"),ref("options")),ref("type"),ref("a"))),
    step("damage.retype",{type:ref("damageType")}),
    result({damageType:ref("damageType"),bounce:ref("bounce")})
  ),
  rule("ongoing.chaos.bounce","attack.after",
    step("target.choose",{prompt:"I d8 sono uguali: scegli il prossimo bersaglio del rimbalzo, oppure annulla.",
      excluded:input("visited")},"next"),
    guard(yes(present(ref("next")),not(valid(ref("next"),input("visited"))))),
    step("activity.roll",{key:"chaosBoltBounce",targets:[ref("next")],visited:input("visited"),level:input("level")})
  ),
  rule("ongoing.breath","spell.grant",
    set("types",["acid","cold","fire","lightning","poison"]),guard(valid(input("type"),ref("types"))),
    step("effect.remove",{kind:"dragons-breath"}),
    step("effect.apply",{kind:"dragons-breath",level:input("level"),type:input("type")}),
    step("action.grant",{key:"dragonBreath",ability:"dex",dc:input("dc"),shape:"cone",feet:15,
      number:calc("add",input("level"),1),faces:6,type:input("type")})
  )
];

export const overtime=["hold-person","synaptic-static","melfs-acid-arrow","vitriolic-sphere",
  "tashas-caustic-brew","blinding-smite","wrathful-smite"].map(id=>{
  const once=id==="melfs-acid-arrow";
  const amount=once?calc("max",2,input("level")):id==="tashas-caustic-brew"?calc("mul",2,calc("max",1,input("level"))):null;
  return rule("overtime."+id,"effect.prepare",
    result({dc:input("dc"),number:amount,faces:4,once,allowIncapacitated:id!=="wrathful-smite",magic:true}));
});

const select=group=>step("target.resolve",{group},"count");
const prone=()=>step("condition.apply",{status:"prone"});
const area=(radius,seconds)=>step("area.create",{radius,seconds});
const expanded=(id,...steps)=>rule("expanded."+id,"spell.finish",...steps);
const buff=(kind,seconds,changes,state={},other={})=>step("effect.apply",{
  state:{kind,...state},seconds,changes,concentration:true,...other
});
const stepSelf=()=>step("movement.teleport",{subject:"caster"});
const endIfNone=()=>step("concentration.end",{},null,eq(ref("count"),0));
// Repeated effects refer to their next program by ID so an exported subset
// keeps its dependencies. The host persists only the original document IDs.
const triggerRules=[];
const triggered=(id,on,steps)=>{
  const program="trigger."+id;
  triggerRules.push(rule(program,on,...steps));
  return program;
};
const aura=(id,changes,icon=1)=>expanded(id,select("self"),
  buff("aura",null,[],{aura:id},{suffix:" · Sorgente",groups:["aura"],
    program:triggered(id,"aura.enter",[
      result({seconds:calc("max",1,calc("coalesce",input("remaining"),60)),icon,changes})
    ])
  }));
const level=input("level");
const targetHit=ref("resolution.failed");
const burstRadius=feet=>step("target.nearby",{feet,includeCenter:feet===5});
const weaponBuff=(id,{attack="melee",key=null,damage,extra=[],miss=false,area=null,repeat=false})=>{
  const steps=[guard(input("weapon"))];
  if(attack!=="any")steps.push(guard(input(attack)));
  if(!miss)steps.push(guard(input("hit")));
  if(damage){
    const [count,sides,type]=damage;
    steps.push(step("damage.addDice",{count,sides,type}));
  }
  steps.push(step("source.resolve",{},"ready"));
  if(key){
    if(miss){
      steps.push(step("damage.measure",{},"damage",yes(ref("ready"),not(input("hit")))),
        set("half",calc("floor",calc("div",calc("coalesce",ref("damage"),0),2))),
        step("damage.apply",{type:"lightning",amount:ref("half")},null,positive(ref("half"))));
    }
    if(area)steps.push({...burstRadius(area),when:ref("ready")});
    steps.push(step("activity.roll",{key,level:area?level:null},"resolution",ref("ready")));
    if(repeat)steps.push(step("effect.normalize",{level,dc:input("dc")},null,ref("resolution.complete")));
  }
  steps.push(...extra,step("effect.remove",{target:"source"}));
  return expanded(id,select("self"),buff("weapon-trigger",calc("mul",input("minutes"),60),[],
    {castLevel:level,saveDC:input("dc")},{key,program:triggered(id,"weapon.damage",steps)}));
};

const projectile=(id,key,count,label,shield=false)=>{
  const parts=shield?[
    step("reaction.block",{reaction:"shield",once:"actor"},"blocked"),
    guard(eq(ref("blocked"),false),true)
  ]:[];
  parts.push(step("activity.roll",{key,count:input("count"),attack:!shield},"ok"),result(ref("ok")));
  const program=triggered(id,"spell.allocation",parts);
  return expanded(id,select("targets"),guard(positive(ref("count"))),
    set("limit",count),step("target.allocate",{label,key,limit:ref("limit")},"assigned"),
    guard(positive(calc("length",ref("assigned")))),
    step("target.each",{program,allocations:ref("assigned"),limit:ref("limit")}));
};
const more=[
  aura("aura-of-purity",[["trait","ci","diseased"],["trait","dr","poison"],
    ...["blinded","charmed","deafened","frightened","paralyzed","poisoned","stunned"].map(v=>["conditionResist",v])]),
  aura("crusaders-mantle",[["weaponDamage","1d4[radiant]"]]),
  aura("pass-without-trace",[["skill","ste",10]],0),
  weaponBuff("blinding-smite",{key:"blindingSmiteBlind",damage:[3,8,"radiant"],repeat:true}),
  weaponBuff("branding-smite",{attack:"any",damage:[calc("max",2,level),6,"radiant"],extra:[
    buff("branded",calc("max",6,input("remaining")),[["visibility",1],["dim",5]])
  ]}),
  weaponBuff("hail-of-thorns",{attack:"ranged",key:"hailOfThornsBurst",area:5}),
  weaponBuff("lightning-arrow",{attack:"ranged",key:"lightningArrowBurst",area:10,miss:true}),
  weaponBuff("searing-smite",{damage:[calc("max",1,level),6,"fire"],extra:[
    buff("burning",60,[],{},{repeat:{turn:"start",damageRoll:"1d6",damageType:"fire",ability:"con",magic:true,label:"Searing Smite",dc:input("dc")}})
  ]}),
  weaponBuff("staggering-smite",{key:"staggeringSmiteStagger",damage:[4,6,"psychic"],extra:[
    step("reaction.spend",{},null,targetHit)
  ]}),
  weaponBuff("thunderous-smite",{key:"thunderousSmitePush",damage:[2,6,"thunder"],extra:[
    step("condition.apply",{status:"prone"},null,targetHit),
    step("movement.slide",{feet:10,toward:false},null,targetHit)
  ]}),
  weaponBuff("wrathful-smite",{key:"wrathfulSmiteFrighten",damage:[1,6,"psychic"],repeat:true}),
  projectile("magic-missile","magicMissileBolt",calc("add",level,2),"dardi",true),
  projectile("scorching-ray","scorchingRayBolt",calc("add",level,1),"raggi"),
  projectile("eldritch-blast","eldritchBlastBeam",calc("max",1,calc("add",1,
    calc("floor",calc("div",calc("add",input("rank"),1),6)))),"colpi"),
  expanded("chain-lightning",select("targets"),guard(positive(ref("count"))),
    step("target.choose",{key:"chainLightningLeap",excludePrimary:true,limit:calc("max",3,calc("sub",level,3))},"recipients"),
    guard(positive(ref("recipients"))),step("damage.measure",{},"damage"),guard(positive(ref("damage"))),
    step("activity.roll",{key:"chainLightningLeap",type:"lightning",amount:ref("damage")}))
];
const recurring=[
  rule("recurring.lightning-arrow","damage.roll",guard(input("ranged")),
    set("count",calc("mul",calc("max",2,calc("add",1,level)),pick(input("critical"),2,1))),
    step("damage.replace",{count:ref("count"),sides:8,type:"lightning"})),
  rule("recurring.heroism","turn.start",set("amount",calc("max",0,input("amount"))),
    guard(calc("gt",ref("amount"),input("temporary"))),step("hp.temporary",{amount:ref("amount")})),
  rule("recurring.spirit-shroud","turn.start",step("token.within",{feet:10},"near"),guard(ref("near")),
    step("target.visible",{},"visible"),guard(ref("visible")),
    step("choice.confirm",{feet:10,penalty:10},"accepted"),guard(ref("accepted")),
    step("effect.apply",{identifier:"spirit-shroud-slow",state:{kind:"slow"},seconds:12,expiry:["turnStartSource"],changes:[["movement","all",-10]]}),
    step("effect.link")),
  rule("recurring.investiture-of-flame","aura.trigger",step("token.within",{feet:5},"near"),guard(ref("near")),
    step("event.seen",{},"seen"),guard(not(ref("seen"))),
    step("damage.apply",{formula:"1d10",type:"fire"},"applied"),guard(ref("applied"),false),
    step("event.commit"),result(true))
];
const upper=eq(ref("form"),"upper"),warm=eq(input("activity"),"fireShieldWarm");
const personal=[
  ...[
    ["flame","investitureOfFlameFire",[["trait","di","fire"],["trait","dr","cold"]]],
    ["ice","investitureOfIceCone",[["trait","di","cold"],["trait","dr","fire"]]],
    ["stone","investitureOfStoneEarthquake",[["trait","dr","physical"],["bypass","mgc"]]]
  ].map(([kind,key,mods])=>expanded("investiture-of-"+kind,guard(input("utility")),select("self"),
    buff("self-buff",600,mods,{},{unhide:[key],...(kind==="flame"?{program:"recurring.investiture-of-flame"}:{})}),
    ...(kind==="ice"?[step("area.create",{radius:10,mobile:true})]:[]))),
  expanded("shadow-of-moil",select("self"),buff("self-buff",60,[["trait","dr","radiant"]],{damageType:"necrotic",formula:"2d8"})),
  expanded("spirit-shroud",select("self"),chooseDamage(["cold","necrotic","radiant"],"Scegli il tipo di danno."),
    buff("self-buff",60,[],{damageType:calc("coalesce",ref("type"),"necrotic")},{
      dice:{count:calc("max",1,calc("floor",calc("div",calc("sub",level,1),2))),sides:8},program:"recurring.spirit-shroud"
    })),
  expanded("tashas-otherworldly-guise",select("self"),
    set("preset",pick(eq(input("activity"),"tashasOtherworldlyGuiseUpper"),"upper",
      pick(eq(input("activity"),"tashasOtherworldlyGuiseLower"),"lower",null))),
    step("choice.pick",{prompt:"Scegli la forma.",options:["upper","lower"],labels:["Upper Planes","Lower Planes"]},"picked",not(ref("preset"))),
    set("form",calc("coalesce",ref("preset"),ref("picked"))),guard(valid(ref("form"),["upper","lower"])),
    buff("self-buff",60,[["trait","di",pick(upper,"radiant","fire")],["trait","di",pick(upper,"necrotic","poison")],
      ["trait","ci",pick(upper,"charmed","poisoned")],["ac",2],["movementMin","fly",40]],{choice:ref("form")})),
  expanded("guardian-of-nature",select("self"),
    step("choice.pick",{prompt:"Scegli la forma del guardiano.",options:["beast","tree"],labels:["Primal Beast","Great Tree"]},"choice"),
    guard(valid(choice,["beast","tree"])),
    buff("self-buff",60,pick(eq(choice,"beast"),[
      ["movement","walk",10],["senseMin","darkvision",120],["mode","advantage.attack.str"],["bonus","mwak.damage","1d6[force]"]
    ],[["saveAdvantage","con"],["mode","advantage.attack.dex"],["mode","advantage.attack.wis"]]),{choice}),
    guard(eq(choice,"tree")),step("hp.temporary",{amount:10}),step("area.create",{radius:15,mobile:true,enemiesOnly:true})),
  expanded("fire-shield",select("self"),step("effect.remove",{},null,eq(input("activity"),"fireShieldDismiss")),
    guard(valid(input("activity"),["fireShieldWarm","fireShieldChill"])),
    buff("self-buff",600,[["trait","dr",pick(warm,"cold","fire")],["dim",20],["bright",10]],
      {damageType:pick(warm,"fire","cold")},{damageActivity:"fireShieldDamage",unhide:["fireShieldDismiss"],concentration:false}))
];
// Selection, effect binding and auxiliary rolls. Each document-writing
// port still checks live references in the host, including after a dialog.
const perActor=(id,...steps)=>triggered(id,"target.visit",steps);
const visit=(program,extra={})=>step("target.each",{program,...extra});
const school=["acid","cold","fire","lightning","thunder"];
const mark=(id,moveKey,penalty)=>{
  const moving=eq(input("activity"),moveKey);
  return expanded(id,
    step("effect.find",{subject:"caster",kind:"mark-source"},"prior"),
    step("effect.remove",{kind:"mark-source"},null,yes(ref("prior"),not(moving))),
    select("targets"),guard(positive(ref("count"))),
    guard(any(not(moving),ref("prior"))),
    ...(penalty?[
      step("choice.ability",{prompt:"Scegli la caratteristica penalizzata nelle prove."},"pick",not(moving)),
      set("ability",pick(moving,ref("prior.ability"),ref("pick"))),guard(ref("ability"))
    ]:[]),
    step("link.source",{
      kind:"mark-source",reuse:moving,target:"first",unhide:moveKey,concentration:true,
      state:{ability:penalty?ref("ability"):null,damageType:penalty?"necrotic":"",formula:"1d6"},
      seconds:pick(gte(level,5),86400,pick(gte(level,3),28800,3600))
    },"source"),
    guard(ref("source")),
    step("link.attach",{kind:"mark-target",seconds:calc("max",6,ref("source.remaining")),
      changes:penalty?[["abilityPenalty",ref("ability")]]:[],groups:[],replace:false},"linked"),
    guard(positive(ref("linked"))),step("link.commit")
  );
};
const castActivation=key=>any(not(input("activity")),eq(input("activity"),key));
const advanced=[
  ...["borrowed-knowledge","skill-empowerment"].map((id,j)=>expanded(id,select("targets"),visit(perActor(id,
    step("choice.skill",{eligible:j?"proficient":"untrained"},"skill"),guard(ref("skill")),
    buff("skill",3600,[["skillMin",ref("skill"),j+1]],{skill:ref("skill")},{concentration:!!j})
  )))),
  expanded("chill-touch",select("hitTargets"),visit(perActor("chill-touch",
    buff("chill-touch",6,[["trait","di","healing"]],{casterUuid:input("actor"),undead:eq(input("kind"),"undead")},
      {concentration:false,expiry:["turnStartSource"]})
  ))),
  expanded("ray-of-enfeeblement",select("hitTargets"),
    buff("enfeebled",60,[],{},{repeat:{turn:"end",ability:"con",magic:true,dc:input("dc"),label:"Ray of Enfeeblement"}})),
  expanded("disintegrate",step("damage.each",{program:triggered("disintegrate","damage.applied",
    [guard(yes(eq(input("type"),"character"),input("hit"),positive(input("before")),lteZero(input("after")),eq(input("current"),0))),
     step("condition.apply",{status:"dead"})])})),
  expanded("elemental-weapon",chooseDamage(school,"Scegli il tipo di danno."),guard(valid(ref("type"),school)),
    select("targets"),visit(perActor("elemental-weapon",
      step("item.choose",{type:"weapon",prompt:"Scegli l'arma da potenziare."},"chosen"),guard(ref("chosen")),
      set("bonus",pick(gte(level,7),3,pick(gte(level,5),2,1))),
      step("item.enchant",{type:input("type"),seconds:3600,property:"mgc",bonus:ref("bonus"),sides:4,concentration:true})
    ),{type:ref("type")})),
  expanded("enlarge-reduce",select("failedSaves"),endIfNone(),guard(positive(ref("count"))),
    step("choice.pick",{prompt:"Scegli l'effetto.",options:["enlarge","reduce"],labels:["Enlarge","Reduce"]},"choice"),
    guard(valid(choice,["enlarge","reduce"])),set("up",eq(choice,"enlarge")),
    step("actor.resize",{choice,order:["tiny","sm","med","lg","huge","grg"],steps:pick(ref("up"),1,-1),seconds:60,
      changes:[["weaponDamage",pick(ref("up"),"1d4","-1d4")],
        ["mode",pick(ref("up"),"advantage.ability.check.str","disadvantage.ability.check.str")],
        ["mode",pick(ref("up"),"advantage.ability.save.str","disadvantage.ability.save.str")]]})),
  expanded("flame-blade",guard(castActivation("flameBlade")),select("self"),
    buff("self-buff",600,[["dim",20],["bright",10]],{castLevel:level},{unhide:["flameBladeScimitar"]})),
  expanded("shadow-blade",guard(castActivation("shadowBlade")),select("self"),
    step("activity.exists",{key:"shadowBladeSword"},"existing"),
    {...buff("self-buff",60,[],{castLevel:level},{unhide:["shadowBladeSword"]}),when:ref("existing")},
    guard(not(ref("existing"))),
    step("item.create",{name:"Shadow Blade",id:"khuzoe-shadow-blade-weapon",base:"shortsword",weaponType:"simpleM",
      properties:["fin","lgt","thr","mgc"],range:20,long:60,damageType:"psychic",sides:8,
      count:pick(gte(level,7),5,pick(gte(level,5),4,pick(gte(level,3),3,2)))},"weapon"),
    guard(ref("weapon")),buff("generated-item",60,[],{itemUuid:ref("weapon")})),
  mark("hex","hexMove",true),mark("hunters-mark","huntersMarkMove",false),
  expanded("warding-bond",
    step("effect.remove",{kind:"bond-source",all:true},null,eq(input("activity"),"wardingBondDismiss")),
    guard(not(eq(input("activity"),"wardingBondDismiss"))),select("targets"),guard(positive(ref("count"))),
    step("link.scan",{kind:"bond-target"}),
    step("link.source",{kind:"bond-source",state:{},target:"all",seconds:3600,groups:["move"],unhide:"wardingBondDismiss"},"source"),
    guard(ref("source")),step("link.detach"),
    step("link.attach",{kind:"bond-target",seconds:3600,changes:[["trait","dr","ALL"],["ac",1],["allSaves",1]],
      groups:["roll","move"],replace:true}),
    step("link.commit")),
  expanded("life-transference",select("targets"),guard(positive(ref("count"))),
    step("damage.self",{count:calc("max",4,calc("add",level,1)),sides:8,type:"necrotic",unreducible:true},"sacrifice"),
    guard(positive(calc("coalesce",ref("sacrifice"),0))),
    step("healing.grant",{target:"first",amount:calc("mul",ref("sacrifice"),2)})),
  expanded("wither-and-bloom",select("patient"),guard(positive(ref("count"))),
    set("limit",calc("max",1,calc("sub",level,1))),
    step("hitDice.choose",{maximum:ref("limit")},"chosen"),guard(ref("chosen")),
    step("hitDice.spend",{maximum:ref("limit"),bonus:input("spellModifier")})),
  expanded("antagonize",select("failedSaves"),guard(positive(ref("count"))),
    step("reaction.ready",{},"ready"),
    step("attack.choose",{mode:"melee",prompt:"Scegli l’attacco in mischia della reazione obbligata."},"attack",ref("ready")),
    step("target.choose",{excludePrimary:true},"target",ref("attack")),
    step("reaction.reserve",{},"reserved",ref("target")),
    step("attack.use",{},"ok",ref("reserved")),
    step("resource.refund",{kind:"reaction"},null,yes(ref("reserved"),not(ref("ok")))),
    step("damage.apply",{formula:"1d4",type:"psychic",recipient:"first"},null,not(ref("ok")))),
  expanded("green-flame-blade",
    set("dice",calc("floor",calc("div",calc("add",input("rank"),1),6))),
    step("attack.weapon",{dice:ref("dice"),type:"fire"},"hit"),guard(ref("hit")),
    step("target.choose",{excludePrimary:true,prompt:"Scegli la seconda creatura, oppure annulla per non far saltare le fiamme."},"chosen"),
    guard(ref("chosen")),guard(any(positive(ref("dice")),not(eq(input("spellModifier"),0)))),
    step("activity.roll",{key:"greenFlameBladeLeap",type:"fire",count:ref("dice"),sides:8,bonus:input("spellModifier")}))
];
function lteZero(number){return calc("lte",number,0);}
export const finish=[...more,...personal,...advanced,
  ...["shocking-grasp","arms-of-hadar"].map((id,n)=>expanded(id,select(n?"failedSaves":"hitTargets"),step("reaction.spend"))),
  ...["sapping-sting","tidal-wave","destructive-wave"].map(id=>expanded(id,select("failedSaves"),prone())),
  expanded("grease",select("failedSaves"),prone(),area(5,60)),
  expanded("earth-tremor",select("failedSaves"),prone(),
    step("choice.confirm",{prompt:"Il terreno nell’area è terra o pietra smossa?"},"terrain"),
    guard(ref("terrain")),area(10,0)),
  expanded("ice-storm",area(20,6)),
  expanded("beacon-of-hope",select("targets"),buff("beacon",60,[["saveAdvantage","wis"],["deathSave"]])),
  expanded("heroism",select("targets"),buff("heroism",60,[["trait","ci","frightened"]],{amount:input("modifier")},{program:"recurring.heroism"})),
  expanded("fly",select("targets"),buff("flight",600,[["movementMin","fly",60]],{speed:60})),
  expanded("rimes-binding-ice",select("failedSaves"),buff("frozen",60,[["movementScale","all",0]],{},{concentration:false})),
  expanded("detect-magic",select("self"),buff("self-buff",600,[])),
  expanded("far-step",stepSelf(),guard(not(eq(input("activity"),"farStepTeleport"))),select("self"),
    buff("self-buff",60,[],{},{unhide:["farStepTeleport"]})),
  expanded("misty-step",stepSelf()),
  expanded("vortex-warp",select("failedSaves"),step("movement.teleport",{subject:"targets"})),
  expanded("thunderwave",select("failedSaves"),step("movement.slide",{feet:10,toward:false})),
  expanded("thorn-whip",select("firstHit"),guard(positive(ref("count"))),
    step("choice.pick",{prompt:"Quanto vuoi avvicinare il bersaglio?",options:[0,5,10],labels:["Non trascinare","5 piedi","10 piedi"]},"feet"),
    guard(valid(ref("feet"),[5,10])),
    step("target.distance",{walls:true},"range"),
    set("pull",calc("min",ref("feet"),calc("sub",ref("range"),5))),guard(positive(ref("pull"))),
    step("movement.slide",{feet:ref("pull"),toward:true})),
  expanded("melfs-acid-arrow",select("targets"),guard(yes(not(input("hit")),positive(ref("count")))),
    step("damage.measure",{},"amount"),
    step("damage.apply",{type:"acid",amount:calc("floor",calc("div",ref("amount"),2)),recipient:"first"})),
  expanded("faerie-fire",select("failedSaves"),endIfNone(),guard(positive(ref("count"))),
    buff("outlined",60,[["visibility",1],["dim",10]])),
  ...["hold-person","hypnotic-pattern","tashas-caustic-brew"].map(id=>expanded(id,select("failedSaves"),endIfNone()))
];
export const rules=[...special,...overtime,...finish,...triggerRules,...recurring];
export const plans=compile(rules);
