import {compile, calc, ref} from "./core.mjs";
import {zones} from "../engine/zone-rules.mjs";
import {library,spellAreas} from "../engine/spell-library.mjs";

// A form profile carries only data. Ownership, concentration, token deltas
// and document creation are always validated by the host.
export const summonSpecs=Object.freeze({
 "summon-beast":[2,5],"summon-undead":[3,10],"summon-elemental":[4,10],
 "summon-aberration":[4,10],"summon-shadowspawn":[3,15],"summon-construct":[4,15],
 "summon-celestial":[5,10],"summon-fiend":[6,15],"summon-draconic-spirit":[5,10],
 "conjure-animals":[], "conjure-minor-elementals":[], "conjure-celestial":[],
 "flock-of-familiars":[], "danse-macabre":[], "find-familiar":[], "find-steed":[],
 "find-greater-steed":[]
});
const growth={"spirit-of-death":[4,10],"summon-dragon":[5,10]};
export const summonModels=Object.freeze({...summonSpecs,...Object.fromEntries(
  Object.entries(library).filter(([,s])=>s.scene==="summon").map(([id])=>[id,growth[id]??[]]))});
const permanent=new Set(["find-familiar","find-steed","find-greater-steed"]);
const formKinds=["polymorph","true-polymorph","mass-polymorph","animal-shapes","shapechange"];
export const formId=id=>formKinds.find(k=>k.replaceAll("-","")===String(id??"").toLowerCase().replace(/[^a-z0-9]/g,""));
const input=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b);
const all=(...xs)=>calc("and",...xs),any=(...xs)=>calc("or",...xs),not=x=>calc("not",x);
const pick=(test,a,b)=>calc("if",test,a,b);
const plus=(...args)=>calc("add",...args),minus=(a,b)=>calc("sub",a,b),times=(a,b)=>calc("mul",a,b);
const clamp=n=>calc("max",0,n);
const put=(as,value)=>({op:"set",as,args:{value}});
const guard=test=>({op:"guard",args:{test}});
const done=value=>({op:"return",args:{value}});
const rule=(id,on,...steps)=>({id:"scene."+id,on,steps});
const phase=input("phase"),level=input("level");
const present=(key,x)=>calc("includes",input(key),x);
function summon(id,[base=0,hp=0]){
 const free=permanent.has(id)||!!library[id]&&!library[id].concentration;
 return rule("summon."+id,"summon.prepare",
   put("scale",all(base>0,input("scale"),calc("includes",[1,2,3,4,5,6,7,8,9],level),calc("gte",level,base))),
   put("ranks",pick(ref("scale"),minus(level,base),0)),
   done({base,focus:!free,scale:ref("scale"),ac:ref("ranks"),hp:times(ref("ranks"),hp),damage:ref("ranks"),
     duration:free?calc("coalesce",input("seconds"),library[id]?.seconds??0):0}));
}
function damage(tuple){
 if(!tuple)return null;
 const [base,sides,type,minimum,growth=1]=tuple;
 const up=minimum?times(clamp(minus(calc("min",9,level),minimum)),growth):0;
 return {count:times(plus(base,up),input("intervals")),sides,type};
}
function zone(id,s){
 const end=eq(phase,"end");
 return rule("area."+id,"area.trigger",
   guard(all(calc("includes",s.events,phase),not(eq(phase,"left")))),
   put("damage",pick(end,damage(s.endDamage??s.damage),damage(s.damage))),
   done({damage:ref("damage"),save:pick(end,s.endSave??s.save??null,s.save??null),
     half:!!s.half,status:s.status??null}));
}
function shape(id){
 const mass=id==="mass-polymorph",mental=id==="animal-shapes";
 return rule("form."+id,"form.prepare",
   put("seconds",mental?86400:3600),
   done({mass,mental,seconds:ref("seconds"),polymorph:id!=="shapechange",
     group:pick(input("save"),"failedSaves","targets"),
     hp:mass?{value:input("hp"),max:input("max"),tempmax:input("tempMax"),temp:input("formMax")}
       :{value:input("formMax"),temp:0}}));
}
const selection=(id,many)=>rule(id,"model.choose",
  guard(calc("gt",calc("length",input("options")),0)),
  {op:"choice.pick",args:{options:input("options"),multipleTokens:many},as:"choice"},
  guard(present("options",ref("choice.uuid"))),done(ref("choice")));
const op=(name,args={},as,when)=>({op:name,args,...(as?{as}:{}),...(when?{when}:{})});
const triggerMap=new Map();
const left=eq(phase,"left");
const areaEvents=[];
const activeArea=s=>!!(s.events?.length||s.inside||s.changes||s.alert||s.scan);
function areaEvent(id,s,indexed){
 const steps=[];
 const add=(...ops)=>steps.push(...ops);
 const applies=(kind,statuses=[],changes=[],brief=false)=>op("effect.apply",{
   kind,statuses,changes,label:s.failure??s.label??null,seconds:brief?6:null,repeat:s.repeat??null
 });
 // Exit cleanup also runs after the controller expires or a caster departs.
 if(indexed&&(s.inside||s.changes))add(op("effect.remove",{kind:"inside"},null,left));
 if((s.failure||s.status==="restrained"||s.penalty)&&!s.hang&&!s.persist&&!s.brief)
   add(op("effect.remove",{kind:"failure"},null,left));
 add(guard(not(left)),guard(not(input("excluded"))));
 if(s.mobile&&!s.allies&&id!=="warding-wind")add(guard(not(input("self"))));
 if(s.enemies||s.mobile&&!indexed)add(guard(input("hostile")));
 if(s.allies)add(guard(not(input("hostile"))));
 const inside=(s.inside||s.changes)?calc("includes",["initial","enter","start"],phase):false;
 const event=calc("includes",s.events??[],phase);
 add(guard(any(inside,event,all(!!(s.alert||s.scan),eq(phase,"enter")))),
   op("area.active",{},"ready"),guard(ref("ready")));
 if(s.inside||s.changes)add({...applies("inside",s.inside,s.changes),when:inside});
 if(s.alert)add(op("notice.show",{audience:"owners",text:"ingresso nella zona"},null,all(eq(phase,"enter"),not(input("self")))));
 if(s.scan)add(op("target.scan",{types:detected},null,eq(phase,"enter")));
 if(!s.events?.length)return steps;
 add(guard(event));
 if(s.charges)add(guard(calc("gt",input("remaining"),0)));
 if(s.persist||s.status==="restrained"&&!s.crush)add(guard(not(input("existing"))));
 const end=eq(phase,"end");
 const bucket=pick(eq(phase,"distance"),null,pick(all(end,!s.once),"end","in"));
 const resolved=indexed?{cast:s.roll??null,skipSave:s.crush?input("existing"):false}:
   {damage:pick(end,damage(s.endDamage??s.damage),damage(s.damage)),
    save:pick(end,s.endSave??s.save??null,s.save??null),half:!!s.half};
 add(guard(not(input("alreadyCast"))),op("turn.claim",{bucket},"claimed"),guard(ref("claimed")),
   op("roll.resolve",resolved,"outcome"),guard(ref("outcome.completed")));
 if(s.charges)add(op("resource.update",{remaining:clamp(minus(input("remaining"),1))}));
 if(s.roll?.damage||s.damage)add(op("damage.settle",{},null,input("apply")));
 if(s.status||s.failure||s.penalty){
   if(!s.automatic)add(guard(ref("outcome.failed")));
   if(s.status==="prone")add(op("condition.apply",{status:"prone"}));
   else add(applies("failure",s.status?[s.status]:[],s.penalty?[["allSaves","-1d6"]]:[],s.brief||s.penalty));
 }
 return steps;
}
const detected=["aberration","celestial","elemental","fey","fiend","undead"];
for(const [id,s] of Object.entries({...zones,...spellAreas})){
 if(!activeArea(s))continue;
 const entry=rule("area.event."+id,"area.event",...areaEvent(id,s,!!spellAreas[id]));
 triggerMap.set(id,entry.id);
 areaEvents.push(entry);
}
export const areaEventId=id=>triggerMap.get(id);
export function areaLifecycleIds(id){
 const s=spellAreas[id]??zones[id];
 if(!s)return [];
 return ["scene.area.shape","scene.area.placement",...(areaEventId(id)?[areaEventId(id)]:[]),
   ...(s.roll?.damage||s.damage?["scene.area.loss"]:[]),...(s.scan?["scene.area.scan"]:[]),
   ...(s.events?.includes("distance")?["scene.area.distance","scene.area.segment"]:[])];
}

areaEvents.push(
 rule("area.placement","area.prepare",done({
  focus:any(not(input("indexed")),input("focus")),
  anchor:pick(input("mobile"),"source",pick(input("target"),"target",pick(input("indexed"),"source",null))),
  firstTurn:all(input("once"),input("cast")),
  initial:pick(input("scan"),"scan",pick(input("pulse"),"enter",pick(input("inside"),"initial",null)))
 })),
 rule("area.scan","target.match",done(all(not(input("hidden")),calc("includes",detected,input("kind"))))),
 rule("area.segment","token.move",done(not(any(input("teleport"),input("airborne"),
   calc("includes",["teleport","fly","burrow"],input("action")))))),
 rule("area.loss","damage.validate",
   put("loss",minus(input("oldHP"),input("newHP"))),put("absorbed",minus(input("oldTempHP"),input("newTempHP"))),
   put("amount",plus(ref("loss"),ref("absorbed"))),
   guard(all(calc("gte",ref("loss"),0),calc("gte",ref("absorbed"),0),calc("gt",ref("amount"),0),
     any(eq(ref("loss"),0),eq(input("newTempHP"),0)))),done(ref("amount"))),
 rule("summon.place","summon.place",
   op("summon.place",{},"count"),guard(calc("gt",ref("count"),0)),
   op("effect.create",{seconds:input("duration")},null,all(not(input("focus")),calc("gt",input("duration"),0))),
   op("dependent.link",{serial:true},"linked",any(input("focus"),calc("gt",input("duration"),0))),
   op("summon.cleanup",{ownedOnly:true},null,eq(ref("linked"),false)),guard(not(eq(ref("linked"),false))),
   done({count:ref("count"),errors:[]})),
 rule("summon.model","summon.filter",done(all(eq(input("type"),"npc"),input("owner"),
   not(any(input("linked"),input("self"),input("transformed"),input("summoned"))))))
);
export const rules=[
 ...areaEvents,
 ...Object.entries(summonModels).map(([id,s])=>summon(id,s)),
 ...Object.entries(zones).map(([id,s])=>zone(id,s)),
 ...formKinds.map(shape),
 selection("summon.select",true),selection("form.select",false),
 rule("form.settings","form.prepare",
   done({keep:pick(input("polymorph"),pick(input("mental"),["bio","mental"],["bio"]),
        ["bio","class","feats","mental","spells","languages","gearProf"]),
     effects:pick(input("polymorph"),["origin","otherOrigin","spell"],["origin","otherOrigin","spell","feat","class","background"]),
     merge:pick(input("polymorph"),[],["saves","skills"])})),
 rule("form.return","form.restore",
   put("overflow",pick(calc("lte",input("current"),0),clamp(input("overflow")),0)),
   guard(any(input("mass"),calc("gt",ref("overflow"),0))),
   done({temp:pick(input("mass"),0,clamp(minus(input("temp"),ref("overflow")))),
     value:pick(input("mass"),clamp(calc("min",input("max"),plus(input("hp"),minus(input("current"),input("start"))))),
       clamp(minus(input("hp"),clamp(minus(ref("overflow"),input("temp"))))))})),
 rule("area.shape","area.prepare",
   put("up",clamp(minus(level,input("base")))),
   put("radius",plus(input("radius"),times(input("grow"),ref("up")))),
   done({radius:ref("radius"),height:times(input("unit"),calc("coalesce",input("height"),ref("radius"))),
     charges:pick(input("charges"),plus(input("charges"),times(input("perSlot"),ref("up"))),null),
     exclude: any(input("exclude"),all(input("mobile"),not(input("expanded")))),
     enemiesOnly:all(input("mobile"),any(not(input("expanded")),input("enemies")))})),
 rule("area.distance","token.move",
   put("feet",plus(input("length"),input("balance"))),
   put("steps",calc("floor",plus(calc("div",ref("feet"),5),1e-8))),
   done({steps:ref("steps"),balance:clamp(minus(ref("feet"),times(5,ref("steps"))))})),
 rule("area.membership","area.trigger",
   guard(not(input("excluded"))),
   guard(not(all(input("mobile"),not(input("allies")),input("self"),not(input("includeSelf"))))),
   guard(not(all(input("enemies"),not(input("hostile"))))),
   guard(not(all(input("allies"),input("hostile")))),
   done({inside:all(input("inside"),calc("includes",["initial","enter","start"],phase)),
     alert:all(input("alert"),eq(phase,"enter"),not(input("self"))),
     scan:all(input("scan"),eq(phase,"enter")),roll:present("events",phase)}))
];
export const plans=compile(rules);
const ids=new Set(rules.map(r=>r.id));
export function sceneRuleIds(r){
 const root="scene."+(r.scene==="zone"?"area":r.scene)+"."+r.id;
 if(!ids.has(root))return [];
 if(r.scene==="summon")return [root,"scene.summon.select","scene.summon.model","scene.summon.place"];
 if(r.scene==="form")return [root,"scene.form.select","scene.form.settings","scene.form.return"];
 return [root,...areaLifecycleIds(r.id)];
}
