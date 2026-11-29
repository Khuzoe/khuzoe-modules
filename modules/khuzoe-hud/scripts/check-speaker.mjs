// Midi can post several checks with the first check's message configuration.
// Carry the individual speaker through roll serialization, then discard the
// temporary option before Foundry saves or distributes the chat message.
const marker = "khhudCheckSpeaker";
const checkTypes = new Set(["skill", "tool", "check", "ability"]);

export const isCheckRollType = type => checkTypes.has(type);

function sameSpeaker(a, b) {
  return a?.actor === b?.actor && a?.token === b?.token && a?.scene === b?.scene;
}

export function registerCheckSpeakers() {
  Hooks.on("dnd5e.postAbilityCheckRollConfiguration", (rolls, { subject }, _dialog, message) => {
    if (subject?.documentName !== "Actor") return;
    const supplied = message.data?.speaker;
    // Respect explicitly anonymous speakers and the chosen alias of a matching token.
    if (supplied && !supplied.actor && !supplied.token) return;
    const speaker = supplied?.actor === subject.id && (!subject.isToken
      || (supplied.token === subject.token.id && supplied.scene === subject.token.parent.id))
      ? supplied : ChatMessage.getSpeaker({ actor: subject });
    if (message.create !== false) {
      if (!sameSpeaker(supplied, speaker)) (message.data ??= {}).speaker = speaker;
      return;
    }
    for (const roll of rolls) roll.options[marker] = { ...speaker };
  });

  Hooks.on("preCreateChatMessage", message => {
    const rolls = message.rolls;
    if (!rolls?.some(roll => roll.options?.[marker])) return;
    const speaker = rolls[0].options?.[marker];
    const changes = {
      rolls: rolls.map(roll => {
        const data = roll.toJSON();
        const { [marker]: _speaker, ...options } = data.options;
        return { ...data, options };
      })
    };
    const type = message.flags?.dnd5e?.roll?.type ?? rolls[0].options?.rollType;
    if (isCheckRollType(type) && (message.speaker?.actor || message.speaker?.token)
      && speaker?.actor && rolls.every(roll => sameSpeaker(roll.options?.[marker], speaker))
      && !sameSpeaker(message.speaker, speaker)) changes.speaker = speaker;
    message.updateSource(changes);
  });
}
