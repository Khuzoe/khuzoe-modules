// Chat data is a display contract only. Document writes use the original
// session receipt, never actor identifiers or HP supplied in a chat message.
const reasons = ["resistance","immunity","vulnerability","absorption","saved","DR","uncannyDodge","threshold"];
function parts(list, saved) {
  return Array.from(list ?? []).filter(p => Number.isFinite(p?.value)).map(p => {
    const active = {};
    for (const key of reasons) {
      if ([p.active,p.active?.all,p.active?.type].some(mods => mods?.[key] === true)) active[key] = true;
    }
    if (saved) active.saved = true;
    return {type:p.type ?? "none",value:p.value,active};
  });
}
export function displayRow(t, w, damage) {
  const token = t.document ?? t;
  const row = {name:t.name ?? t.actor.name, uuid:token.uuid};
  if (w.attackRoll) row.hit = w.hitTargets.has(t);
  if (w.saves.has(t) || w.failedSaves.has(t)) row.passed = w.saves.has(t);
  if (!damage) return row;
  row.delta = -damage.appliedDamage;
  if (!t.actor.isOwner) return row;
  const {oldHP,newHP,oldTempHP,newTempHP} = damage;
  const ward = damage.calcDamageOptions?.khuzoeArcaneWard?.absorbed;
  return {...row,oldHP,newHP,oldTempHP,newTempHP,
    rawDamageDetail:parts(damage.rawDamageDetail),damageSelector:"combinedDamage",
    damageDetails:{combinedDamage:parts(damage.damageDetail,damage.saved && damage.calcDamageOptions?.multiplier < 1)},
    ...(Number.isFinite(ward) && {calcDamageOptions:{khuzoeArcaneWard:{absorbed:ward}}})};
}

// Attack results can change after Shield. Only record a decision on the
// attack's own roll or the verified usage card, never copy HP or armor.
export async function publishHits(w, scope) {
  const message = w.attackRoll?.parent;
  const compact = message?.id === w.itemCardId && !!w.id && message?.flags?.[scope]?.compact?.attack === w.id;
  if (!message?.id || !w.itemCardId || w.reactionUnconfirmed || w.aborted || w.done ||
      !message.isAuthor || (!compact && message.flags?.[scope]?.actionOrigin !== w.itemCardId)) return;
  if (compact && game.settings.get("dnd5e","attackRollVisibility") === "none") return;
  const hits = [];
  for (const target of w.targets) {
    const token = target.document ?? target;
    if (!token.uuid || token.hidden) continue;
    hits.push({uuid:token.uuid,hit:w.hitTargets.has(target)});
  }
  if (!hits.length) return;
  try {
    await message.setFlag(scope,"attackResult",{hits,critical:!!w.isCritical,missed:compact ? hits.every(row=>!row.hit) : !w.hitTargets.size});
  } catch (error) {
    console.warn("Khuzoe | Riepilogo attacco",error);
  }
}
