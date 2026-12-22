import {ID,tr} from "./stats.mjs";

// Walk the XP bands once. A pending class choice still counts for progress,
// but only a threshold crossed by this award gets a new announcement.
export function xpAdvancement({actor,level,xp,minimum,threshold},next) {
  const config=CONFIG.DND5E;
  // In D&D 5e, getLevelExp(1) is the threshold for reaching level 2.
  const after=n=>actor.getLevelExp?.(n) ?? config.CHARACTER_EXP_LEVELS?.[n];
  let reached=Math.max(1,level ?? 1), first;
  const cap=config.maxLevel ?? config.CHARACTER_EXP_LEVELS?.length ?? reached+1;
  while (reached<cap) {
    threshold ??= after(reached);
    if (!Number.isFinite(threshold) || next<threshold) break;
    reached++;
    if (xp<threshold) first ??= reached;
    minimum=threshold;
    threshold=undefined;
  }
  const levels=first ? {first,last:reached} : null;
  if (reached>=cap) return {levels,progress:{target:null,percent:100}};
  minimum ??= reached===1 ? 0 : after(reached-1);
  if (!Number.isFinite(threshold) || !Number.isFinite(minimum) || threshold<=minimum) {
    return {levels,progress:null};
  }
  const percent=Math.max(0,Math.floor(100*(next-minimum)/(threshold-minimum)));
  return {levels,progress:{target:reached+1,percent}};
}

export const newLevels=(member,next)=>xpAdvancement(member,next).levels;

export async function postXPMessage(confirmed) {
  if (!confirmed.length) return;
  const format=new Intl.NumberFormat(game.i18n.lang,{useGrouping:"always"}).format;
  let total=0;
  const members=confirmed.map(({member,delta,next})=>{
    total+=delta;
    const {levels,progress}=xpAdvancement(member,next);
    const level=levels && tr(levels.first===levels.last ? "xpLevel" : "xpLevels",levels);
    if (progress) progress.label=progress.target ? tr("xpTowards",progress) : tr("xpMaxLevel");
    const img=member.actor.img;
    return {
      // Foundry evaluates inline rolls in chat content before normal enrichment.
      name:member.name.replace(/\[(?=\[)|@(?=\w+\[)/g,"$&\u200b"),
      img:img && !/\.(webm|mp4|m4v|ogg)(?:[?#]|$)/i.test(img) ? img : "icons/svg/mystery-man.svg",
      gain:format(delta),level,progress
    };
  });
  const template=await foundry.applications.handlebars.getTemplate(`modules/${ID}/templates/xp-chat.hbs`);
  const message=await CONFIG.ChatMessage.documentClass.create({
    style:CONST.CHAT_MESSAGE_STYLES.OTHER,
    speaker:{alias:game.user.name},
    content:template({members,total:format(total)})
  });
  if (!message) throw new Error("XP chat message was not created");
}
