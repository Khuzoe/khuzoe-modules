import {standardRule} from "./standard.mjs";
import {planSheet} from "./spell-plans.mjs";
const school={a:"abj",c:"con",d:"div",e:"enc",v:"evo",i:"ill",n:"nec",t:"trs"};
const actionKeys=new Set(["action","bonus","reaction","minute","hour","day","special"]);
const rows=d=>d.map(([number,denomination,damage,scale,bonus=""])=>({
 number,denomination,bonus,types:[damage],custom:{enabled:false,formula:""},
 scaling:{mode:scale?"whole":"",number:scale||null,formula:""}
}));
const save=stat=>({ability:[stat],dc:{calculation:"spellcasting",formula:""}});
const flags=(details={})=>({"khuzoe-automations":details});
// For a newly added spell without an activity, build an ordinary D&D5e
// activity from the source. Never convert or replace an existing activity.
export function spellPatch(item,p,missingLevel=false){
 const sys=item.system;
 if((sys.activities?.size??Object.keys(sys.activities??{}).length)>0||(!missingLevel&&sys.level!=null&&Number(sys.level)!==p.level))return;
 p=planSheet(standardRule(item)?.spell,p);
 const [unit,value]=p.time;
 const activation={type:actionKeys.has(unit)?unit:"special",value,override:true};
 const duration=p.duration?{units:p.duration[0],value:p.duration[1],concentration:p.duration[2],override:true}:
  {units:"inst",concentration:false,override:true};
 const target=sys.target?.template?.type?{override:false}:{override:true,prompt:false,
  affects:{type:p.self?"self":"creature",count:""},template:{type:"",units:"ft"}};
 const action={_id:"KhzCastSpell0001",name:item.name,type:p.attack?"attack":p.immediate?"save":"utility",
  activation,duration,range:{override:true,units:p.self?"self":"any"},target,flags:flags({fromIndex:true}),
  consumption:{targets:[],spellSlot:p.level>0,scaling:{allowed:false}}};
 if(p.attack)action.attack={ability:"",flat:false,bonus:"",type:{value:p.attack==="R"?"ranged":"melee",classification:"spell"}};
 if(p.immediate)action.save=save(p.save);
 if(p.d)action.damage={parts:rows(p.d),includeBase:false,critical:{allow:!!p.attack},onSave:standardRule(item)?.spell?.alwaysDamage?"full":p.half?"half":"none"};
 const patch={"system.activities.KhzCastSpell0001":action};
 if(sys.level==null||missingLevel)patch["system.level"]=p.level;
 if(!sys.school&&school[p.school])patch["system.school"]=school[p.school];
 if(duration.concentration){
  patch["system.duration"]={units:duration.units,value:duration.value,concentration:true};
  patch["system.properties"]=[...new Set([...(sys.properties??[]),"concentration"])];
 }
 if(standardRule(item)?.scene==="form"&&action.type==="save"){
  const {_id,save,...rest}=action;
  patch["system.activities.KhzWillingForm01"]={...structuredClone(rest),_id:"KhzWillingForm01",type:"utility",
    name:item.name+" · consenzienti",flags:flags({willing:true})};
 }
 if(p.save&&!p.immediate&&!standardRule(item)?.scene){
  const check={_id:"KhzSpellSave0001",type:"save",name:"TS "+p.save.toUpperCase()+" · effetto successivo",
   flags:flags({saveOnly:true}),save:save(p.save),activation:{type:"special",override:true},
   duration:{units:"inst",concentration:false,override:true},range:{units:"any",override:true},
   target:{override:true,prompt:false,affects:{type:"creature",count:""},template:{type:"",units:"ft"}},
   consumption:{targets:[],spellSlot:false,scaling:{allowed:false}}};
  patch["system.activities.KhzSpellSave0001"]=check;
 }
 patch["flags.khuzoe-automations.sheet"]={version:33,missing:[]};
 return patch;
}
