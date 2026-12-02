import {summonState} from "./summon-profiles.mjs";

// Coordinates returned by the crosshair are token centers. Hexagonal tokens can
// have an off-center pivot, so use Foundry's own geometry on those grids.
export function tokenFootprint(scene, {width = 1, height = width, shape}) {
  const grid = scene.grid;
  if (grid.isHexagonal) {
    const data = shape == null ? {width, height} : {width, height, shape};
    const token = new CONFIG.Token.documentClass(data, {parent: scene});
    return {...token.getSize(), center: token.getCenterPoint({x: 0, y: 0})};
  }
  const w = width * (grid.sizeX ?? grid.size), h = height * (grid.sizeY ?? grid.size);
  return {width: w, height: h, center: {x: w / 2, y: h / 2}};
}

export class SummonPlacementPreview {
  constructor(scene, itemUuid, requestId) {
    this.scene = scene;
    this.markers = new Map();
    this.textures = new Map();
    this.drawHook = Hooks.on("drawToken", token => {
      const state = summonState(token.actor);
      if (token.document.parent !== this.scene || state?.item !== itemUuid || state.placement?.request !== requestId) return;
      const index = state.placement.index;
      this.markers.get(index)?.destroy({children: true});
      this.markers.delete(index);
      if (this.finished && !this.markers.size) this.clear();
    });
    this.teardownHook = Hooks.on("canvasTearDown", () => this.clear());
  }

  add(index, point, image, dimensions) {
    if (this.closed || canvas.scene !== this.scene || !canvas.controls) return;
    const {width, height, center} = tokenFootprint(this.scene, dimensions);
    const marker = new PIXI.Container();
    marker.eventMode = "none";
    marker.position.set(point.x - center.x, point.y - center.y);
    canvas.controls.addChild(marker);
    this.markers.set(index, marker);

    const outline = new PIXI.Graphics();
    outline.lineStyle(2, 0x95eef3).beginFill(0x163543, 0.4).drawRect(0, 0, width, height).endFill();
    marker.addChild(outline);
    const number = new PIXI.Text(String(index + 1), {fontFamily: "Arial", fontWeight: "bold", fontSize: Math.min(24, Math.max(12, height / 3)),
      fill: 0xffffff, stroke: 0x172b32, strokeThickness: 3});
    number.position.set(2, 1);
    marker.addChild(number);

    if (!image) return;
    if (!this.textures.has(image)) this.textures.set(image, foundry.canvas.loadTexture(image));
    void this.textures.get(image).then(texture => {
      if (marker.destroyed || !texture?.width || !texture.height) return;
      const sprite = new PIXI.Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.scale.set(Math.min(width / texture.width, height / texture.height));
      sprite.position.set(width / 2, height / 2);
      sprite.alpha = 0.7;
      marker.addChildAt(sprite, 1);
    }).catch(() => { /* The numbered footprint also works without artwork. */ });
  }

  finish() {
    this.finished = true;
    if (this.closed || !this.markers.size) return this.clear();
    // Socket acknowledgements can precede the local token draw. Bound the wait
    // in case a token is deleted or its artwork fails to render.
    this.timeout = setTimeout(() => this.clear(), 15000);
  }

  clear() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timeout);
    Hooks.off("drawToken", this.drawHook);
    Hooks.off("canvasTearDown", this.teardownHook);
    for (const marker of this.markers.values()) if (!marker.destroyed) marker.destroy({children: true});
    this.markers.clear();
    this.textures.clear();
  }
}
