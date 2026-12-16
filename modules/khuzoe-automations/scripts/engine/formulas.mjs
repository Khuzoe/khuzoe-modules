// Direct rolls for incomplete utility activities. An existing native damage,
// healing, attack or saving throw activity has priority, including its scaling.
// Each row holds identifiers, slot, dice, type, ability and dice per higher slot.
const both=[2014,2024], old=[2014], revised=[2024];
export function registerFormulas(add) {
  function saving(ids,base,dice,damage,ability,growth=1,editions=both,half=true,bonus=0) {
    const [number,faces]=dice.split("d").map(Number);
    add(ids,{formula:{base,number,faces,damage,ability,growth,half,bonus}},editions);
  }
  for(const [ids,faces,type,ability,editions] of [
    ["acid-splash",6,"acid","dex"],["sacred-flame",8,"radiant","dex"],
    ["sapping-sting",4,"necrotic","con",old],["poison-spray",12,"poison","con",old],
    ["frostbite",6,"cold","con",old],["infestation",6,"poison","con",old],
    ["sword-burst",6,"force","dex",old],["thunderclap",6,"thunder","con"],
    ["word-of-radiance",6,"radiant","con"],["mind-sliver",6,"psychic","int"],
    ["vicious-mockery",4,"psychic","wis",old],["vicious-mockery",6,"psychic","wis",revised]
  ]) saving(ids,0,"1d"+faces,type,ability,0,editions,false);
  saving("fireball",3,"8d6","fire","dex");
  saving("lightning-bolt",3,"8d6","lightning","dex");
  saving("burning-hands",1,"3d6","fire","dex");
  saving("thunderwave",1,"2d8","thunder","con");
  saving("shatter",2,"3d8","thunder","con");
  saving("dissonant-whispers",1,"3d6","psychic","wis");
  saving("fire-storm",7,"7d10","fire","dex",0);
  saving("chain-lightning",6,"10d8","lightning","dex",0);
  saving("cone-of-cold",5,"8d8","cold","con");
  saving("arms-of-hadar",1,"2d6","necrotic","str");
  saving("circle-of-death",6,"8d6","necrotic","con",2,old);
  saving("circle-of-death",6,"8d8","necrotic","con",2,revised);
  saving("sunburst",8,"12d6","radiant","con",0);
  saving("disintegrate",6,"10d6","force","dex",3,both,false,40);
  saving("finger-of-death",7,"7d8","necrotic","con",0,both,true,30);
  saving("freezing-sphere otilukes-freezing-sphere",6,"10d6","cold","con");
  saving("inflict-wounds",1,"2d10","necrotic","con",1,revised);
  saving("befuddlement",8,"10d12","psychic","int",0,revised);
  saving("conjure-barrage",3,"5d8","force","dex",1,revised);
  saving("conjure-volley",5,"8d8","force","dex",0,revised);
  saving("antagonize",3,"4d4","psychic","wis",1,old);
  saving("spray-of-cards",2,"2d10","force","dex",1,old);
  saving("gravity-sinkhole",4,"5d10","force","con",1,old);
  saving("pulse-wave",3,"6d6","force","con",1,old);
  saving("time-ravage",9,"10d12","necrotic","con",0,old);
  saving("raulothims-psychic-lance",4,"7d6","psychic","int",1,old);
  saving("rimes-binding-ice",2,"3d8","cold","con",1,old);
  saving("laerals-silver-lance",3,"3d10","force","str",1,revised);
  saving("wardaway",1,"2d4","force","con",2,revised);
  saving("abi-dalzims-horrid-wilting",8,"12d8","necrotic","con",0,old);
  saving("aganazzars-scorcher",2,"3d8","fire","dex",1,old);
  saving("catapult",1,"3d8","bludgeoning","dex",1,old,false);
  saving("earth-tremor",1,"1d6","bludgeoning","dex",1,old,false);
  saving("erupting-earth",3,"3d12","bludgeoning","dex",1,old);
  saving("psychic-scream",9,"14d6","psychic","int",0,old);
  saving("snillocs-snowball-swarm",2,"3d6","cold","dex",1,old);
  saving("tidal-wave",3,"4d8","bludgeoning","dex",0,old);
  for(const ed of both){
    const dice=ed===2024?2:1;
    for(const [id,base,number,faces,growth] of [
      ["healing-word",1,dice,4,dice],["cure-wounds",1,dice,8,dice],
      ["mass-healing-word",3,dice,4,dice],["mass-cure-wounds",5,ed===2024?5:3,8,1]
    ])add(id,{formula:{base,number,faces,growth,damage:"healing",mod:true}},[ed]);
    add("false-life",{group:"self",formula:{base:1,number:dice,faces:4,bonus:4,flatGrowth:5,damage:"temphp"}},[ed]);
  }
  add("heal",{formula:{base:6,number:0,bonus:70,flatGrowth:10,damage:"healing"}});
}

export function prepareFormula(spec,{level,casterLevel,abilityMod}) {
  const up=Math.min(9,Math.max(0,Number(level)-spec.base));
  const n=spec.base===0?spec.number+[5,11,17].filter(x=>casterLevel>=x).length:
    spec.number+up*(spec.growth??0);
  const bonus=(spec.bonus??0)+up*(spec.flatGrowth??0)+(spec.mod?abilityMod:0);
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(bonus))throw Error("Livello o modificatore non disponibile");
  if(!n)return String(bonus);
  return n+"d"+spec.faces+(bonus===0?"":(bonus>0?"+":"")+bonus);
}
