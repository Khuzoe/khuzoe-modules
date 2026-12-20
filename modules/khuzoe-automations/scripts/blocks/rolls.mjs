import {compile,calc,ref} from "./core.mjs";

export const markSkills=[
 ["inv","ins"],["prc","sur"],["nat","ani"],["med","herb"],["per","brewer","cook"],["arc","artisan"],
 ["ath","acr"],["his","calligrapher"],["ins","prc"],["ste","prf"],["acr","navg"],["inv","thief"]
];
export const artisan=new Set("alchemist brewer calligrapher carpenter cartographer cobbler cook glassblower jeweler leatherworker mason painter potter smith tinker weaver woodcarver".split(" "));

const i=name=>ref("input."+name),c=calc;
const eq=(a,b)=>c("eq",a,b),all=(...v)=>c("and",...v),any=(...v)=>c("or",...v),not=a=>c("not",a);
const includes=(list,value)=>c("includes",list,value),iff=(test,a,b)=>c("if",test,a,b);
const positive=value=>c("gt",value,0);
const done=value=>({op:"return",args:{value}});
const guard=test=>({op:"guard",args:{test,otherwise:false}});
const plan=(name,on,...steps)=>({id:"talentRoll."+name,on,steps});
const value=(name,on,result)=>plan(name,on,done(result));
const type=i("type"),melee=i("melee"),con=i("constitution"),rank=i("rank"),spell=i("spell"),cause=i("cause");
const heavy=all(i("great"),melee,any(i("two"),all(i("versatile"),i("bothHands"))));
const incoming=i("amount");
const row=i("row"),m=(n,id)=>all(eq(row,n),eq(spell,id),i("greater"));

export const rules=[
 value("hitDie","roll.hitDie",{
   maximize:i("bountiful"),minimum:iff(all(not(i("bountiful")),i("healer")),3,0),
   minimumTotal:iff(i("durable"),c("max",2,c("mul",2,con)),0)
 }),
 ...markSkills.map((keys,k)=>value("mark"+(k+192),"roll.check",
   iff(any(includes(keys,i("skill")),includes(keys,i("tool")),all(keys.includes("artisan"),includes([...artisan],i("tool")))),
     iff(i("greater"),6,4),0))),
 value("markSpell","spell.prepare",{
   maximum:iff(m(195,"curewounds"),i("proficiency"),1),
   level:iff(any(m(197,"magicweapon"),m(201,"invisibility")),3,i("base"))
 }),
 value("save","roll.save",{
   advantage:any(all(i("poisonSave"),i("poisoned")),all(i("sunEyes"),i("blind")),all(i("resolve"),any(i("charmed"),i("frightened")))),
   disadvantage:any(all(i("antiScry"),i("scrying")),all(i("tempest"),any(i("thunder"),i("lightning"))))
 }),
 value("healingDice","roll.damage",iff(all(i("greater"),eq(spell,"curewounds"),eq(type,"healing")),3,0)),
 value("finesse","roll.weapon",iff(all(i("doubleBlade"),eq(i("ability"),"str")),c("max",0,c("sub",i("dex"),i("str"))),0)),
 value("weapon","roll.damage",{
   bonus:iff(any(all(i("dueling"),melee,not(i("two")),eq(i("weapons"),1)),all(i("thrown"),not(melee),i("throwable"))),2,0),
   minimum:iff(all(heavy,i("modern")),3,0),reroll:iff(all(heavy,not(i("modern"))),2,0)
 }),
 value("attack","roll.attack",{
   accuracy:all(i("elven"),includes(["dex","int","wis","cha"],i("ability"))),
   advantage:any(all(i("desperate"),i("bloodied")),all(i("alluring"),i("charmed"))),
   disadvantage:all(i("opportunity"),i("nimble")),
   bonus:iff(all(i("archery"),i("rangedWeapon")),2,0)
 }),
 value("range","roll.attack",all(eq(i("count"),1),
    any(all(eq(cause,"longrange"),any(all(i("sharpshooter"),i("weapon")),all(i("bomber"),i("throwable")))),
        all(eq(cause,"nearbyfoe"),any(i("crossbow"),i("gunner"))),all(eq(cause,"invisible"),i("revealed"))))),
 value("armor","damage.preview",iff(all(i("heavy"),not(i("spell"))),3,0)),
 value("physical","damage.preview",iff(all(positive(incoming),positive(i("budget")),not(i("magical")),
   includes(["bludgeoning","piercing","slashing"],type)),c("min",incoming,i("budget")),0)),
 value("restore","damage.preview",iff(all(eq(type,"healing"),i("fortitude"),i("eligible"),not(i("used")),positive(con)),con,
   iff(all(eq(type,"temphp"),i("bountiful")),5,0))),
 plan("recall","spell.consumed",
   guard(all(i("debited"),i("current"),c("gte",rank,1),c("lte",rank,4))),
   {op:"dice.roll",args:{count:1,sides:4,rank},as:"rolled"},guard(eq(ref("rolled"),rank)),
   {op:"slot.restore",args:{rank,amount:1},as:"restored"},{op:"slot.report",args:{restored:ref("restored")}},done(ref("restored")))
];
export const plans=compile(rules);
const ids=(...names)=>names.map(n=>"talentRoll."+n);
const mapped={
 10:["armor","physical"],24:["hitDie"],68:["attack"],80:["range"],81:["save"],94:["finesse"],
 114:["attack"],116:["weapon"],117:["weapon"],120:["weapon"],128:["attack"],136:["recall"],
 144:["restore"],215:["hitDie","restore"],228:["save"],231:["range"],
 243:["markSpell","healingDice"],245:["markSpell"],249:["markSpell"],
 14:["range"],21:["range"],73:["attack","weapon"],212:["save"],230:["hitDie"],259:["attack"],264:["attack"],267:["save"]
};
for(let k=0;k<markSkills.length;k++){
 for(const row of [k+192,k+240])(mapped[row]??=[]).push("mark"+(k+192));
}
export const links=Object.fromEntries(Object.entries(mapped).map(([row,keys])=>["talent."+row,ids(...keys)]));
