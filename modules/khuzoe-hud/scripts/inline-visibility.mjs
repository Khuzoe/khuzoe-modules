// An inline [style] check inside :has() makes unrelated style changes (including
// camera and HP bar transforms) candidates for chat selector invalidation.
// Mirror only display:none within rendered cards. All other visibility checks
// stay in CSS, and neither layout nor computed styles are read here.
const marker = "data-khhud-inline-hidden";
const candidates = '[style*="display" i], [' + marker + ']';
let observer;

function sync(element) {
  const hidden = element.style?.display === "none";
  if (hidden !== element.hasAttribute(marker)) element.toggleAttribute(marker, hidden);
}

function scan(root) {
  if (root.nodeType !== 1) return;
  sync(root);
  for (const element of root.querySelectorAll(candidates)) sync(element);
}

function update(records) {
  for (const record of records) {
    if (record.type === "attributes") sync(record.target);
    else for (const node of record.addedNodes) scan(node);
  }
}

export function trackInlineVisibility(message) {
  scan(message);
  // One observer, confined to message subtrees. Entries discarded by chat
  // virtualization can be collected without maintaining our own list of cards.
  observer ??= new MutationObserver(update);
  observer.observe(message, {childList:true, subtree:true, attributeFilter:["style"]});
}
