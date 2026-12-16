import { MODULE_ID, MODULE_TITLE, SETTINGS } from "./constants.js";
import { MonsterHudConfig } from "./config-app.js";
import { canUserAccessHudActor, MonsterHudController } from "./hud.js";
import { consumeOne, inspectItem, simpleStack } from "./bar-model.js";
import { useAction } from "./action-service.js";
import { motionOnly } from "../../khuzoe-ui/scripts/ui.mjs";

const hud = new MonsterHudController();

Hooks.once("init", () => {
  registerSettings();
  // Core executes its numbered macros at DEFERRED priority. Give them the
  // unmodified event whenever the native macro bar is visible.
  for (let number = 0; number < 10; number++) {
    game.keybindings?.register(MODULE_ID, `slot${number}`, {
      name: game.i18n.format("KHMH.Bar.shortcut",{number}),
      editable: [{key:`Digit${number}`}],
      onDown: () => hud.shortcut(number)
    });
  }
  game.khuzoeMonsterHud = {
    inventory: Object.freeze({consumeOne,inspectItem,simpleStack,useAction}),
    render: () => hud.requestRender(),
    getToken: () => {
      const target=hud.currentTokenDocument();
      return target?.actorOnly?null:target;
    },
    configure: token => {
      const document = token?.document ?? token ?? hud.currentTokenDocument();
      if (!document) return null;
      if (!canUserAccessHudActor(document.actor, game.user)) {
        ui.notifications.warn(game.i18n.localize("KHMH.Errors.OwnerRequired"));
        return null;
      }
      const app = new MonsterHudConfig(document, { onSave: () => hud.requestRender() });
      app.render({ force: true });
      return app;
    }
  };
});

Hooks.once("ready", () => {
  if (game.system?.id !== "dnd5e") {
    ui.notifications.error(game.i18n.localize("KHMH.Errors.WrongSystem"), { permanent: true });
    return;
  }
  hud.initialize();
  console.info(`${MODULE_TITLE} | Ready for Foundry ${game.version} and dnd5e ${game.system.version}.`);
});

for (const hookName of ["canvasReady", "canvasTearDown", "renderHotbar", "controlToken", "createToken", "deleteToken", "deleteActor", "updateCombat", "deleteCombat", "updateCombatant"]) {
  Hooks.on(hookName, () => hud.requestRender());
}

Hooks.on("updateUser", (user,changes) => {
  if (user.id === game.user.id && (!changes || ["character","role","permissions"].some(key => key in changes))) hud.requestRender();
});

Hooks.on("updateToken", (token,changes) => {
  if (motionOnly(changes)) return;
  if(changes&&["actorId","actorLink","hidden"].some(k=>k in changes))return hud.requestRender();
  if (token !== hud.currentTokenDocument()) return;
  hud.requestRender();
});

for (const hookName of ["createItem", "updateItem", "deleteItem", "updateActor", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
  Hooks.on(hookName, document => {
    const actor = document?.documentName === "Actor" ? document : document?.parent?.actor ?? document?.parent;
    const current = hud.currentTokenDocument()?.actor;
    if (!actor || !current || (actor.uuid !== current.uuid && actor.id !== current.id
      && game.khuzoeInventory?.inventoryOwner?.(current)!==actor)) return;
    hud.requestRender();
  });
}

for (const hookName of ["createChatMessage", "updateChatMessage", "deleteChatMessage"]) {
  Hooks.on(hookName, message => {
    if (message.flags?.dnd5e?.roll?.type !== "save") return;
    const token = hud.currentTokenDocument();
    if (token?.actor?.system?.resources?.legres?.max && message.speaker?.actor === token.actor.id) hud.requestRender();
  });
}

Hooks.on("dnd5e.postUseActivity", activity => {
  void hud.handlePostUseActivity(activity).catch(error => {
    console.error(`${MODULE_TITLE} | Multiattack tracking failed.`, error);
  });
});

Hooks.on("khuzoeMonsterHud.configUpdated", () => hud.requestRender());

function registerSettings() {
  game.settings.register(MODULE_ID, SETTINGS.DOCKED, {
    name: "KHMH.Settings.Docked.Name",
    hint: "KHMH.Settings.Docked.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => hud.requestRender()
  });
  game.settings.register(MODULE_ID, SETTINGS.ENABLED, {
    name: "KHMH.Settings.Enabled.Name",
    hint: "KHMH.Settings.Enabled.Hint",
    scope: "client",
    config: false,
    type: Boolean,
    default: true,
    onChange: () => hud.requestRender()
  });
  game.settings.register(MODULE_ID, SETTINGS.FOLLOW_COMBAT, {
    name: "KHMH.Settings.FollowCombat.Name",
    hint: "KHMH.Settings.FollowCombat.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => hud.requestRender()
  });
  game.settings.register(MODULE_ID, SETTINGS.ALLOW_OWNERS, {
    name: "KHMH.Settings.AllowOwners.Name",
    hint: "KHMH.Settings.AllowOwners.Hint",
    scope: "world",
    config: false,
    restricted: true,
    type: Boolean,
    default: true,
    onChange: () => hud.requestRender()
  });
  game.settings.register(MODULE_ID, SETTINGS.ANCHOR, {
    name: "KHMH.Settings.Anchor.Name",
    hint: "KHMH.Settings.Anchor.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      left: "KHMH.Settings.Anchor.Left",
      center: "KHMH.Settings.Anchor.Center",
      right: "KHMH.Settings.Anchor.Right"
    },
    default: "center",
    onChange: () => hud.requestRender()
  });
  game.settings.register(MODULE_ID, SETTINGS.SCALE, {
    name: "KHMH.Settings.Scale.Name",
    hint: "KHMH.Settings.Scale.Hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0.75, max: 1.25, step: 0.05 },
    default: 1,
    onChange: () => hud.requestRender()
  });
  game.settings.register(MODULE_ID, SETTINGS.POSITION, {
    scope: "client",
    config: false,
    type: Object,
    default: {},
    onChange: () => hud.requestRender()
  });
}
