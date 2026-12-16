// Token paths are supplied by the already-visible chat row. Do not look up
// other variants, prototypes or a live selection to replace missing media.
export const animatedToken = src => typeof src === "string" && /\.(?:webm|mp4|m4v|ogv)(?:[?#]|$)/i.test(src);
const visible = new Set();
const motion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
let viewport;

function sync(host) {
  const video = host.querySelector("video");
  if (!video) return;
  if (!visible.has(host) || !host.isConnected || document.hidden) { video.pause(); return; }
  const src = host.dataset.src;
  const poster = game.video?.thumbs?.get?.(src);
  if (poster && poster !== "icons/svg/video.svg") video.poster = poster;
  video.defaultMuted = video.muted = video.loop = video.playsInline = true;
  if (motion()?.matches) {
    video.pause();
    if (video.poster) return;
    video.preload = "auto"; // Decode the first frame only.
    if (!video.hasAttribute("src")) video.src = src;
    return;
  }
  if (!video.hasAttribute("src")) video.src = src;
  if (video.paused) void video.play().catch(() => {
    // A card can be moved or folded before play() resolves.
    if (host.isConnected && visible.has(host) && !document.hidden && !video.poster) video.preload = "auto";
  });
}
function registerMedia() {
  if (customElements.get("khhud-token-video")) return;
  viewport = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (target.isConnected && isIntersecting) visible.add(target);
      else visible.delete(target);
      sync(target);
    }
  });
  const refresh = () => visible.forEach(sync);
  document.addEventListener("visibilitychange", refresh);
  motion()?.addEventListener?.("change", refresh);
  customElements.define("khhud-token-video",class extends HTMLElement {
    connectedCallback() {
      const video=this.querySelector("video");
      if (!video) return;
      // Foundry sometimes clones the rendered chat node, losing event listeners.
      video.onerror = () => {
        if (!video.hasAttribute("src")) return;
        viewport.unobserve(this);
        visible.delete(this);
        const image = document.createElement("img");
        image.alt = "";
        image.onerror = () => { image.onerror = null; image.src = "icons/svg/mystery-man.svg"; };
        image.src = video.poster || "icons/svg/mystery-man.svg";
        video.replaceWith(image);
      };
      viewport.observe(this);
    }
    disconnectedCallback() {
      viewport.unobserve(this);
      visible.delete(this);
      const video=this.querySelector("video");
      if (!video) return;
      video.pause();
      // Preserve the decoder across synchronous reparenting, e.g. a fold.
      queueMicrotask(() => {
        if (this.isConnected || !video.hasAttribute("src")) return;
        video.onerror=null;
        video.removeAttribute("src");
        video.load();
      });
    }
  });
}
export function targetMedia(src, name) {
  if (!animatedToken(src)) {
    const img=document.createElement("img");
    img.alt="";img.loading="lazy";img.className=name;img.src=src;
    return img;
  }
  registerMedia();
  const host=document.createElement("khhud-token-video"), video=document.createElement("video");
  host.className=name;host.dataset.src=src;host.setAttribute("aria-hidden","true");
  video.muted=true;video.defaultMuted=true;video.loop=true;video.playsInline=true;video.preload="none";
  host.append(video);
  return host;
}

export function speakerVideo(row,src) {
  const previous=row.querySelector(":scope > :is(.message-header,.khhud-history-toggle) > .khhud-speaker-video");
  if (!animatedToken(src)) { previous?.remove(); return; }
  const folded=row.hasAttribute("data-khhud-folded");
  const parent=(folded && row.querySelector(":scope > .khhud-history-toggle")) || row.querySelector(":scope > .message-header");
  if (!parent) return;
  if (previous?.dataset.src===src) {
    if (previous.parentElement!==parent) parent.append(previous);
    return;
  }
  previous?.remove();
  parent.append(targetMedia(src,"khhud-speaker-video"));
}

// Preserve the row, its title and targeting controls when the system has
// already emitted an <img> for a video texture.
export function upgradePortrait(img, src=img?.getAttribute("src")) {
  if (!img || !animatedToken(src)) return img;
  const host=targetMedia(src,img.className);
  for (const attr of img.attributes) {
    if (attr.name.startsWith("data-") && attr.name!=="data-src" || ["id","title","role","tabindex","aria-label"].includes(attr.name)) host.setAttribute(attr.name,attr.value);
  }
  img.replaceWith(host);
  return host;
}
