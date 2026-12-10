const moduleId = 'cripta-wiki-sync';
const flag = 'catalogFocusCast';
const boundedBonus = n => Number.isInteger(n) && n >= 0 && n <= 3;
const valid = rules => rules && boundedBonus(rules.spellBonus) && boundedBonus(rules.fireDC);
const plus = (formula, bonus) => formula ? formula + ' + ' + bonus : String(bonus);

// Keep the spell's embedded IDs: native slot, use and concentration workflows still refer to the owned spell.
export function spellWithFocus(spell, rules) {
    if (spell?.type !== 'spell' || !valid(rules) || spell.flags?.[moduleId]?.[flag]) return spell;
    const updates = {['flags.' + moduleId + '.' + flag]:rules};
    for (const activity of spell.system.activities) {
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

function spellOptions(actor) {
    return actor.items.filter(item => item.type === 'spell').flatMap(spell => {
        const activities = spell.system.activities.filter(a => a.canUse);
        return activities.map(activity => ({spell, activity, label:activities.length === 1 ? spell.name : spell.name + ' · ' + activity.name}));
    }).sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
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
    const focus = focusActivity.item, actor = focus?.actor, rules = focusActivity.flags?.[moduleId]?.catalogFocus;
    if (!actor || !focus.isOwner || !focusActivity.canUse || !valid(rules)) return;
    const options = spellOptions(actor);
    if (!options.length) return ui.notifications.info('Il portatore non ha incantesimi utilizzabili.');
    const answer = await choose(focus, rules, options);
    const chosen = options[answer?.index];
    if (!chosen) return;
    const spell = actor.items.get(chosen.spell.id);
    if (!actor.items.get(focus.id)?.system.activities.get(focusActivity.id)?.canUse || !spell?.system.activities.get(chosen.activity.id)?.canUse) return;
    const cast = {spellId:spell.id, spellBonus:rules.spellBonus, fireDC:answer.fire ? rules.fireDC : 0};
    const temporary = spellWithFocus(spell, cast);
    const [usage, dialog, message] = args;
    const chat = foundry.utils.mergeObject(message || {}, {data:{flags:{[moduleId]:{[flag]:cast}}}}, {inplace:false});
    return temporary.system.activities.get(chosen.activity.id).use(usage, dialog, chat);
}

function castFromMessage(message) {
    return message.flags?.[moduleId]?.[flag] ?? message.getOriginatingMessage?.()?.flags?.[moduleId]?.[flag];
}

function wrap(path, owner, key, handler, type = 'WRAPPER') {
    if (globalThis.libWrapper) return libWrapper.register(moduleId, path + '.prototype.' + key, handler, type);
    const original = owner.prototype[key];
    owner.prototype[key] = function(...args) { return handler.call(this, original.bind(this), ...args); };
}

export function registerCatalogFocus() {
    if (game.system.id !== 'dnd5e') return;
    const attack = CONFIG.DND5E.activityTypes.attack.documentClass;
    wrap('CONFIG.DND5E.activityTypes.attack.documentClass', attack, 'prepareFinalData', function(wrapped, ...args) {
        const dice = this.flags?.[moduleId]?.catalogHitDice;
        if (this.item.actor && this.item.system.attunement === 'required' && !this.item.system.attuned && Array.isArray(dice)) {
            // Only filter prepared damage. Attuning the weapon prepares it again from the original dice.
            this.damage.parts = this.damage.parts.filter((part, index) => !dice.some(die => index === die?.index && !part.custom.enabled && !part.bonus
                && part.number === die.number && part.denomination === die.denomination && part.types.size === 1 && part.types.has(die.type)));
        }
        return wrapped(...args);
    });
    const utility = CONFIG.DND5E.activityTypes.utility.documentClass;
    wrap('CONFIG.DND5E.activityTypes.utility.documentClass', utility, 'use', function(wrapped, ...args) {
        if (valid(this.flags?.[moduleId]?.catalogFocus)) return useCatalogFocus(this, args);
        return wrapped(...args);
    }, 'MIXED');
    // Chat buttons resolve the original UUID, also for delayed damage and saves rolled by the GM.
    const chat = CONFIG.ChatMessage.documentClass;
    wrap('CONFIG.ChatMessage.documentClass', chat, 'getAssociatedItem', function(wrapped, ...args) {
        const item = wrapped(...args);
        if (item?.type !== 'spell') return item;
        const cast = castFromMessage(this);
        return item && cast?.spellId === item.id ? spellWithFocus(item, cast) : item;
    });
    wrap('CONFIG.ChatMessage.documentClass', chat, 'getAssociatedActivity', function(wrapped, ...args) {
        const activity = wrapped(...args);
        if (activity?.item?.type !== 'spell') return activity;
        const cast = castFromMessage(this);
        return cast?.spellId === activity.item.id
            ? spellWithFocus(activity.item, cast).system.activities.get(activity.id) : activity;
    });
}

// The system and Midi have registered their activity classes, and world actors have yet to be prepared.
globalThis.Hooks?.once('i18nInit', registerCatalogFocus);
