// Compatibility for imported AA entries. Do not probe hundreds of paths over
// the network, rewrite world settings or change media selected in the editor.
const prefix="modules/dnd5e-animations/assets/sounds/";
const bundled330=new Set([
  "Ambience/chains.mp3",
  "Ambience/fireworks.mp3",
  "Ambience/knocking.mp3",
  "Creatures/Growl/growl-1.mp3",
  "Creatures/Growl/growl-2.mp3",
  "Creatures/Growl/growl-3.mp3",
  "Creatures/Growl/growl-4.mp3",
  "Creatures/Growl/growl-5.mp3",
  "Creatures/Growl/growl-6.mp3",
  "Creatures/laughter.mp3",
  "Creatures/swallow.mp3",
  "Creatures/swarm.mp3",
  "Creatures/warcry.mp3",
  "Damage/Explosion/explosion-1.mp3",
  "Damage/Explosion/explosion-2.mp3",
  "Damage/Explosion/explosion-echo-1.mp3",
  "Damage/Explosion/explosion-echo-2.mp3",
  "Damage/Explosion/explosion-echo-3.mp3",
  "Damage/Explosion/explosion-echo-4.mp3",
  "Damage/Explosion/explosion-echo-5.mp3",
  "Damage/Explosion/explosion-echo-6.mp3",
  "Damage/Poison/poison-gasp-1.mp3",
  "Damage/Poison/poison-puff-1.mp3",
  "Damage/Poison/poison-puff-2.mp3",
  "Damage/Poison/poison-puff-3.mp3",
  "Damage/Poison/poison-puff-4.mp3",
  "Damage/Poison/poison-puff-5.mp3",
  "Weapons/Firearm/firearm-gunshot-1.mp3",
  "Weapons/Firearm/firearm-gunshot-2.mp3",
  "Weapons/Firearm/firearm-shotgun-1.mp3",
  "Weapons/Melee_Bludgeoning/bludgeoning-swing-impact-blunt-1.mp3",
  "Weapons/Melee_Bludgeoning/bludgeoning-swing-impact-blunt-2.mp3",
  "Weapons/Melee_Bludgeoning/bludgeoning-swing-multiple-1.mp3",
  "Weapons/Melee_Laser/melee-impact-laser-1.mp3",
  "Weapons/Melee_Laser/melee-swing-laser-1.mp3",
  "Weapons/Melee_Natural/melee-hit-1.mp3",
  "Weapons/Melee_Natural/melee-hit-2.mp3",
  "Weapons/Melee_Natural/melee-hit-3.mp3",
  "Weapons/Melee_Natural/melee-impact-flesh-1.mp3",
  "Weapons/Melee_Natural/melee-impact-flesh-2.mp3",
  "Weapons/Melee_Natural/melee-impact-flesh-3.mp3",
  "Weapons/Melee_Natural/melee-impact-flesh-4.mp3",
  "Weapons/Melee_Natural/melee-impact-flesh-5.mp3",
  "Weapons/Melee_Natural/melee-impact-rip-1.mp3",
  "Weapons/Ranged_Laser/ranged-laser-1.mp3",
  "Weapons/whip-1.mp3"
]);
const bySpell={
  coneofcold:"5th-level-spells.cone-of-cold.v1.001",mistystep:"2nd-level-spells.misty-step.v1.complete.generic",
  bless:"1st-level-spells.bless.v1.001",aid:"1st-level-spells.bless.v1.002",sacredflame:"cantrips.sacred-flame.v1.001.caster",
  healingword:"1st-level-spells.cure-wounds.v1.001",thunderwave:"cantrips.thunderclap.v1",
  boomingblade:"weapon-swooshes.lightning.v1.group01",bardicinspiration:"class-features.bardic-inspiration.v1.keyOfC.001"
};
const tones=[
  [/ice|frost/i,"impacts.magicaleffects.cold"],[/fire|explosion|rebuke/i,"impacts.magicaleffects.fire"],
  [/thunder/i,"cantrips.thunderclap.v1"],[/electric|lightning/i,"impacts.magicaleffects.lightning"],
  [/necrotic|whisper|debuff/i,"impacts.magicaleffects.necrotic"],[/acid|poison/i,"cantrips.poison-spray.v1"],
  [/water/i,"casting.water.001"],[/earth|rock/i,"casting.earth.001"],[/wind|air-/i,"cantrips.gust.v1"],
  [/arrow|ranged_projectile/i,"ranged-weapons.longbow.v1.30ft"],[/barrier/i,"1st-level-spells.shield-spell.intro.v1.003"],
  [/teleport|disappear/i,"2nd-level-spells.misty-step.v1.intro.generic"],[/radiant|restoration|buff/i,"1st-level-spells.bless.v1.001"],
  [/melee|throw|slashing/i,"weapon-swooshes.light.v1"],[/ray|launch/i,"ranged-magic.generic.missile.only.001.30ft"]
];
export function importedSound(file,name,lib){
  if(!file?.startsWith?.(prefix))return file;
  const version=lib.dndAnimations;
  if(version&&(version!=="3.3.0"||bundled330.has(file.slice(prefix.length))))return file;
  const tone=Object.hasOwn(bySpell,name)?bySpell[name]:tones.find(([re])=>re.test(file))?.[1];
  return [tone,"casting.generic.001"].filter(Boolean).map(s=>"psfx."+s).find(k=>lib.valid(k,true))??"";
}
export function importedVideo(path,lib){
  if(lib.premium||!path?.startsWith?.("modules/jb2a_patreon/"))return path;
  const file=path.split("/").at(-1);
  if(file.startsWith("RadarLoop_Sweep"))return "jb2a.template_circle.radar.loop.800px.001.sweep.greenpurple";
  if(file.startsWith("RadarLoop"))return "jb2a.template_circle.radar.loop.800px.001.bg.greenpurple";
  if(file.startsWith("MarkerSimple"))return "jb2a.markers.01.blueyellow";
  if(file.startsWith("TemplateCone5eLightning"))return "jb2a.template_cone_5e.lightning.01.loop.bluepurple.30ft";
  return path;
}
