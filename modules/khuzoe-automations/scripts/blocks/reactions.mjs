import {compile,ref,calc} from "./core.mjs";

const i=key=>ref("input."+key),or=(...x)=>calc("or",...x),all=(...x)=>calc("and",...x),not=x=>calc("not",x);
const eq=(a,b)=>calc("eq",a,b);
const op=(op,args,as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>op("guard",{test,otherwise:false});
const done=(value,when)=>op("return",{value},null,when);
const rule=(id,on,...steps)=>({id:"reaction."+id,on,steps});
const invalid=or(i("aborted"),i("done"),i("duplicate"));
export const rules=[
 rule("spell","spell.start",
   done(all(not(invalid),i("spell"),calc("includes",[0,1,2,3,4,5,6,7,8,9],i("level")),
     not(or(i("follow"),i("overtime"),i("automatic"),i("saveOnly"),i("payment")))))),
 rule("candidate","reaction.inspect",guard(i("opposed")),
   op("range.check",{feet:60},"near"),guard(ref("near")),
   op("visibility.check",{},"visible"),done(ref("visible"))),
 rule("element","damage.before",
   done(not(or(invalid,i("reaction"),i("transfer"),i("unreducible"),not(i("ready")))))),
 // A closed window and a pass have different meanings. The first ends all
 // offers. The latter lets the next owner decide. Payment always consumes
 // the attempt, even if a nested interruption cancelled that payment.
 rule("interrupt","reaction.resolve",
   op("reaction.local",{},"local",i("local")),
   guard(not(ref("local.closed"))),
   done(false,all(ref("local.attempted"),not(ref("local.paid")))),
   op("program.run",{program:"combat.counter",input:{slot:ref("local.slot"),level:i("level")}},"success",ref("local.paid")),
   op("reaction.remote",{stopOnAttempt:true},"remote",all(not(ref("local.attempted")),i("remote"))),
   guard(or(ref("success"),ref("remote.countered"))),
   op("workflow.stop",{refund:false}),done(true)),
 rule("claim","reaction.claim",
   guard(i("selected")),
   op("reaction.validate",{},"ready"),guard(ref("ready")),
   op("reaction.claim",{},"claimed",i("remote")),guard(or(not(i("remote")),ref("claimed"))),
   op("reaction.validate",{},"fresh",i("remote")),guard(or(not(i("remote")),ref("fresh"))),
   op("reaction.pay",{},"paid"),done({attempted:true,paid:ref("paid")})),
 rule("flourish","attack.inspect",done(all(i("weapon"),not(or(i("aborted"),i("cantrip"),i("bonus"),i("reaction"),i("offhand"),
   calc("includes",["booming-blade","boomingBlade","green-flame-blade","greenFlameBlade"],i("id"))))))),
 rule("flourish-turn","attack.start",done(all(or(not(i("combat")),i("own")),not(i("used")))))
];
export const plans=compile(rules);
