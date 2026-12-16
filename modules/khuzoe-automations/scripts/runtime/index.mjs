import {toolkit,nativeActive,useRuntime,scope} from "./provider.mjs";
import {installEffects} from "./effects.mjs";
import {installCombat} from "./combat-flow.mjs";
import {createRegistry} from "./registry.mjs";
import {createEvents,bindEvents} from "./events.mjs";
import {automationService,actorUtils,documentUtils,effectUtils,itemUtils,queryUtils} from "./documents.mjs";
import {dialogUtils,registerChoices} from "./choices.mjs";
import {combatUtils,tokenUtils,crosshairUtils,summons} from "./scene.mjs";
import {workflowUtils,activityUtils,rollUtils} from "./midi.mjs";
import {recipeService} from "./recipes.mjs";

export function installRuntime(supported){
 if(game.modules.get("cat")?.active||nativeActive())return;
 const reg=createRegistry(),recipes=recipeService();
 const utils={actorUtils,documentUtils,effectUtils,itemUtils,queryUtils,dialogUtils,combatUtils,tokenUtils,crosshairUtils,
    workflowUtils,activityUtils,rollUtils,automationUtils:automationService(supported)};
 const lib={...createEvents(reg),constants:{macros:{getFnMacros:reg.getFnMacros},summons}};
 useRuntime({api:reg.api,utils,lib,recipes:recipes.api,status:reg.status});
 game.settings.register(scope,"recipes",{type:Array,scope:"world",config:false,default:[]});
 Hooks.once("socketlib.ready",registerChoices);
 Hooks.once("ready",registerChoices);
 installCombat();
 installEffects();
 bindEvents(reg,recipes);
}
export const runtimeInfo=()=>nativeActive()?toolkit().status():{source:"cat"};
