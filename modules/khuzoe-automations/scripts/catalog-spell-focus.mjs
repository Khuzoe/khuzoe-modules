import {scope, values} from './runtime/provider.mjs';
import {nativeCombat} from './runtime/combat-provider.mjs';
import {runtimeActivity} from './runtime/compat-cast.mjs';

// Keep reading catalog fields and older chat cards without requiring Wiki Sync.
const catalogValue = (doc, key) => doc?.flags?.[scope]?.[key] ?? doc?.flags?.['cripta-wiki-sync']?.[key];
const flag = 'catalogFocusCast';
const boundedBonus = n => Number.isInteger(n) && n >= 0 && n <= 3;
const valid = rules => rules && boundedBonus(rules.spellBonus) && boundedBonus(rules.fireDC);
export const isCatalogFocus = activity => valid(catalogValue(activity, 'catalogFocus'));
let choicesFor;
const plus = (formula, bonus) => formula ? formula + ' + ' + bonus : String(bonus);

// Keep the spell's embedded IDs: native slot, use and concentration workflows still refer to the owned spell.
export function spellWithFocus(spell, rules) {
    if (spell?.type !== 'spell' || !valid(rules) || catalogValue(spell, flag)) return spell;
    const updates = {['flags.' + scope + '.' + flag]:rules};
    for (const activity of values(spell.system.activities)) {
        const path = 'system.activities.' + activity.id + '.';
        const source = activity.toObject();
        if (rules.spellBonus && source.attack) updates[path + 'attack.bonus'] = plus(source.attack.bonus, rules.spellBonus);
        const parts = source.damage?.parts;
        const first = parts?.find(p => (p.custom?.enabled ? p.custom.formula : p.number || p.bonus)
            && !p.types?.some(t => t === 'healing' || t === 'temphp'));
        if (rules.spellBonus && first) {
            if (first.custom?.enabled) first.custom.formula = plus(first.custom.formula, rules.spellBonus);
            else first.bonus = plus(first.bonus, rules.spellBonus);
            updates[path + 'damage.parts'] = parts;
        }
        if (rules.fireDC && activity.save?.dc && Number.isFinite(activity.save.dc.value)) {
            const ability = activity.ability;
            const base = activity.save.dc.calculation
                ? (Number.isFinite(spell.actor?.system.abilities?.[ability]?.dc) ? '@abilities.' + ability + '.dc' : '8 + @prof')
                : source.save.dc.formula || String(activity.save.dc.value);
            updates[path + 'save.dc'] = {calculation:'', formula:'(' + base + ') + ' + rules.fireDC};
        }
    }
    return spell.clone(updates, {keepId:true});
}

async function spellOptions(actor) {
    const options = [];
    for (const spell of values(actor.items)) {
        if (spell.type !== 'spell') continue;
        const usable = values(spell.system.activities).filter(a => a.canUse);
        const activities = choicesFor ? await choicesFor(spell, usable) : usable;
        for (const activity of activities) options.push({spell, activity,
            label:activities.length === 1 ? spell.name : spell.name + ' · ' + activity.name});
    }
    return options.sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
}

function fireSpell(spell) {
    return spell.system.activities.some(a => a.damage?.parts?.some(p => p.types?.size === 1 && p.types.has('fire')))
        || /\b(?:fuoco|fiamm[ae]|fire|flames?)\b/i.test(spell.name);
}

async function chooseSpell(focus, rules, options) {
    const select = document.createElement('select');
    select.name = 'spell';
    for (const [i, option] of options.entries()) select.add(new Option(option.label, String(i)));
    const fireField = rules.fireDC ? '<label data-fire><input type="checkbox" name="fire"> Influenza il fuoco (+' + rules.fireDC + ' alla CD)</label>' : '';
    return foundry.applications.api.DialogV2.wait({
        window:{title:'Lancia con ' + focus.name}, content:'<label>Incantesimo ' + select.outerHTML + '</label>' + fireField,
        render:(_event, dialog) => {
            const form = dialog.element.querySelector('form') || dialog.element;
            const list = form.querySelector('[name="spell"]'), check = form.querySelector('[name="fire"]');
            if (!check) return;
            const update = () => {
                const {spell} = options[list.selectedIndex];
                check.disabled = !spell.system.activities.some(a => a.save?.dc);
                check.closest('label').hidden = check.disabled;
                check.checked = !check.disabled && fireSpell(spell);
            };
            list.addEventListener('change', update);
            update();
        },
        buttons:[
            {action:'cast', label:'Lancia', default:true, callback:(_event, button) => ({
                index:button.form.elements.spell.selectedIndex, fire:button.form.elements.fire?.checked === true
            })},
            {action:'cancel', label:'Annulla', callback:()=>null}
        ]
    });
}

export async function useCatalogFocus(focusActivity, args = [], choose = chooseSpell) {
    const focus = focusActivity.item, actor = focus?.actor, rules = catalogValue(focusActivity, 'catalogFocus');
    if (!actor || !focus.isOwner || !focusActivity.canUse || !valid(rules)) return;
    const options = await spellOptions(actor);
    if (!options.length) return ui.notifications.info('Il portatore non ha incantesimi utilizzabili.');
    const answer = await choose(focus, rules, options);
    const chosen = options[answer?.index];
    if (!chosen) return;
    const spell = actor.items.get(chosen.spell.id);
    const activity = spell?.system.activities.get(chosen.activity.id);
    if (!actor.items.get(focus.id)?.system.activities.get(focusActivity.id)?.canUse || !activity?.canUse) return;
    const cast = {spellId:spell.id, spellBonus:rules.spellBonus, fireDC:answer.fire ? rules.fireDC : 0};
    // Validate the unmodified import first. Bonus formulas belong to the cast copy.
    const projected = await runtimeActivity(activity);
    const temporary = spellWithFocus(projected?.item ?? spell, cast);
    const [usage, dialog, message] = args;
    const chat = foundry.utils.mergeObject(message || {}, {data:{flags:{[scope]:{[flag]:cast}}}}, {inplace:false});
    return temporary.system.activities.get(projected?.id ?? activity.id).use(usage, dialog, chat);
}

function castFromMessage(message) {
    return catalogValue(message, flag) ?? catalogValue(message.getOriginatingMessage?.(), flag);
}

export function prepareCatalogAttack(activity) {
    const dice = catalogValue(activity, 'catalogHitDice');
    if (Array.isArray(dice) && activity.item.actor && activity.item.system.attunement === 'required' && !activity.item.system.attuned) {
        // Attuning prepares the weapon again from the original dice.
        activity.damage.parts = activity.damage.parts.filter((part, index) => !dice.some(die => index === die?.index && !part.custom.enabled && !part.bonus
            && part.number === die.number && part.denomination === die.denomination && part.types.size === 1 && part.types.has(die.type)));
    }
}

export function registerCatalogFocus(selectActivities) {
    choicesFor = selectActivities;
    // The native runtime already owns utility.use. Only legacy hosts need this wrapper.
    if (!nativeCombat()) {
        libWrapper.register(scope, 'CONFIG.DND5E.activityTypes.utility.documentClass.prototype.use', function(wrapped, ...args) {
            if (isCatalogFocus(this)) return useCatalogFocus(this, args);
            return wrapped(...args);
        }, 'MIXED');
    }
    // Chat buttons resolve the original UUID, also for delayed damage and saves rolled by the GM.
    libWrapper.register(scope, 'CONFIG.ChatMessage.documentClass.prototype.getAssociatedItem', function(wrapped, ...args) {
        const item = wrapped(...args);
        if (item?.type !== 'spell') return item;
        const cast = castFromMessage(this);
        return item && cast?.spellId === item.id ? spellWithFocus(item, cast) : item;
    }, 'WRAPPER');
    libWrapper.register(scope, 'CONFIG.ChatMessage.documentClass.prototype.getAssociatedActivity', function(wrapped, ...args) {
        const activity = wrapped(...args);
        if (activity?.item?.type !== 'spell') return activity;
        const cast = castFromMessage(this);
        return cast?.spellId === activity.item.id
            ? spellWithFocus(activity.item, cast).system.activities.get(activity.id) : activity;
    }, 'WRAPPER');
}
