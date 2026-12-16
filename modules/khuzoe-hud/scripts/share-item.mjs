async function shareItem(item) {
  const { description, identified } = item.system;
  const share = {};
  // The native item card already contains the full text unless a chat summary
  // takes precedence. It also selects the public text for unidentified items.
  if (identified !== false && description?.value && description.chat && description.value !== description.chat) {
    share.description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(description.value, {
      relativeTo: item, rollData: item.getRollData(), secrets: false
    });
  }
  return item.displayCard({ khhudShareItem: share });
}

export function registerItemSharing() {
  Hooks.on("dnd5e.getItemContextOptions", (item, options) => {
    const display = options.find(option => option.name === "DND5E.DisplayCard");
    if (!display) return;
    display.name = "KHUZOE_HUD.ShareItem";
    display.callback = () => shareItem(item);
  });

  Hooks.on("dnd5e.preDisplayCard", (_item, config) => {
    if (!config.khhudShareItem) return;
    const template = document.createElement("template");
    template.innerHTML = config.data.content;
    const header = template.content.querySelector(".chat-card.item-card > .card-header.description");
    const body = header?.querySelector(":scope > .details > .wrapper");
    if (!body) return;
    if (config.khhudShareItem.description !== undefined) body.innerHTML = config.khhudShareItem.description;
    for (const secret of body.querySelectorAll(".secret:not(.revealed), .gm-only")) secret.remove();

    // Store the readable body outside the collapsible banner. It also opens
    // normally for recipients using the standard Foundry chat.
    body.className = "khhud-shared-description";
    const details = body.parentElement;
    header.after(body);
    details.remove();
    header.classList.remove("collapsible", "collapsed");
    header.removeAttribute("data-concealed");
    header.querySelector(":scope > .summary > .fa-chevron-down")?.remove();
    config.data.content = template.innerHTML;
  });
}
