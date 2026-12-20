import {compile,calc,ref} from "./core.mjs";

const i=k=>ref("input."+k);
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const end=value=>step("return",{value});
const guard=(test,otherwise=false)=>step("guard",{test,otherwise});
const ensure=(op,as,args)=>[step(op,args,as),guard(ref(as))];
const all=(...xs)=>calc("and",...xs);
const eq=(a,b)=>calc("eq",a,b);
const includes=(group,key)=>calc("includes",group,key);
const rule=(id,on,...steps)=>({id,on,steps});

// Each blow can be cancelled or redirected independently. The next one
// starts only after all riders of the actual hit have finished.
function sequence(id,count,choices,single=false){
  const steps=[];
  for(let n=0;n<count;n++){
    const chosen="chosen"+n,resolved="hit"+n;
    steps.push(step("attack.choose",{index:n,count,choices,single,maxTargets:1},chosen),
      guard(ref(chosen),n>0),
      step("attack.execute",{manual:true,autoRollDamage:"onHit"},resolved),guard(ref(resolved),n>0));
    if(n===0)steps.push(step("turn.consume",{action:"action"},null,i("combat")));
    steps.push(step("attack.after",{index:n}));
  }
  return rule("sequence."+id,"action.use",...steps,end(true));
}
const mind=["charm","fright","paura","affascinat"];
const enemyTypes=["fiend","undead"];
const area={distance:15,walls:false,elevation:false};
const healing={type:"healing",formula:"1d6",damageType:"radiant",rollMode:"perTarget"};
const neighbor={feet:5,relation:"ally",conscious:true,exclude:["self","attacker"]};
export const rules=[
  sequence("purifying",3,["colpo-purificante"]),
  sequence("energy",2,["colpo-energico"]),
  sequence("psychic",3,["psychic-strike-melee","psychic-strike-ranged","psychic-crush"]),
  sequence("crush",1,["psychic-crush"],true),
  rule("aura.reinvigorate","aura.prepare",
    step("set",{value:["turnStart","turnEnd"].map(event=>({event,subject:"affected",frequency:"oncePerPhase"}))},"triggers"),
    end({area,targets:{relation:"ally",includeSource:true},source:{requiresConscious:true},triggers:ref("triggers"),
      action:healing,stacking:{group:"",mode:"stack",priority:0}})),
  rule("bonus.dance","d20.offer",guard(all(i("ready"),i("inside")),null),
    end({formula:"1d10 + 5",resource:"reaction",confirm:true})),
  rule("passive.unarmored","defense.prepare",
    guard(all(calc("gt",i("hp"),0),...["dead","unconscious"].map(k=>calc("not",includes(i("statuses"),k))))),
    end(calc("not",calc("or",...["light","medium","heavy","shield"].map(k=>includes(i("equipped"),k)))))),
  rule("passive.mental","save.prepare",guard(i("active")),
    end(calc("or",...mind.map(k=>includes(i("context"),k))))),
  rule("reaction.interpose","attack.before",
    guard(all(i("attack"),i("visible"))),
    ...ensure("reaction.ready","available"),
    ...ensure("target.find","candidates",neighbor),
    ...ensure("reaction.offer","accepted",{action:"swap"}),
    ...ensure("target.choose","chosen",{group:"candidates",max:1}),
    ...ensure("reaction.ready","ready"),
    ...ensure("target.valid","valid",neighbor),
    ...ensure("reaction.reserve","reserved",{kind:"reaction"}),
    ...ensure("position.swap","moved"),...ensure("event.open","open"),
    ...ensure("target.redirect","changed",{recipient:"chosen"}),
    step("resource.commit",{kind:"reaction"}),end(true)),
  rule("attack.smite","damage.bonus",
    guard(all(i("melee"),eq(i("targets"),1),calc("not",i("offered")))),
    ...ensure("slot.available","ready",{minimum:1}),
    step("event.claim",{scope:"workflow"}),
    ...ensure("slot.choose","selected",{minimum:1,optional:true}),
    step("damage.addDice",{slot:ref("selected"),type:"radiant",faces:8}),end(true)),
  rule("aura.sunlight","effect.prepare",end({feet:30,dimFactor:2,seconds:60,expiry:"turnStart"})),
  rule("aura.sunlight.save","save.prepare",end(all(i("spell"),includes(enemyTypes,i("type"))))),
  rule("aura.sunlight.turn","turn.start",
    guard(all(i("enemy"),calc("lte",i("distance"),calc("add",i("radius"),0.000001)))),
    ...ensure("event.available","fresh",{scope:"turn"}),
    ...ensure("activity.use","done",{consumeUsage:false,consumeResources:false,spellSlot:false}),
    step("event.claim",{scope:"turn"}),end(true))
];
export const plans=compile(rules);
export const links={
 "feat.2014.bardic-inspiration":["class.inspiration"],
 "feat.2014.holy-nimbus":["aura.sunlight","aura.sunlight.save","aura.sunlight.turn"],
 "feat.2014.divine-smite":["attack.smite"],
 "feat.2014.appeal-to-the-fervent":["reaction.interpose"],
 "feat.2014.impenetrable-ego":["passive.unarmored","passive.mental"],
 "feat.2014.naniss-p-unaura-di-energia-be":["aura.reinvigorate"],
 "feat.2014.spirito-elementale-fatato-p-ogni-creatura-entro-1":["aura.reinvigorate"],
 "feat.2014.naniss-p-quando-una-creatura-a":["bonus.dance"],
 "feat.2014.naniss-p-naniss-effettua-tre":["sequence.purifying"],
 "feat.2014.spirito-elementale-fatato-p-lo-spirito-effettua-d":["sequence.energy"]
};
