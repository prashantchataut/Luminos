/**
 * Procedural 64x64 Minecraft skins (modern two-layer layout). Original art drawn in code: every body part has a shaded base layer AND an outer layer
 * (hat / jacket / sleeves / pants), so the 3D character shows real depth. Faces use the standard box unwrap.
 */
export type SkinStyle = {
  id: string; name: string; blurb: string; slim: boolean;
  skin: string; skinShade: string; hair: string; hairHi: string; eye: string; brow: string;
  outfit: string; outfitDark: string; outfitHi: string; trim: string; pants: string; shoes: string;
  hood: boolean; emblem: boolean; armor: boolean;
};

export const SKIN_STYLES: SkinStyle[] = [
  { id: "obsidian", name: "Obsidian Techwear", blurb: "Navy tech hoodie with sky-blue Luminos trim", slim: false, skin: "#E4B896", skinShade: "#C99A78", hair: "#171B2B", hairHi: "#2D3552", eye: "#38BDF8", brow: "#10131F", outfit: "#101830", outfitDark: "#080C1A", outfitHi: "#1D2B52", trim: "#38BDF8", pants: "#0B1020", shoes: "#05070F", hood: true, emblem: true, armor: false },
  { id: "celestial", name: "Celestial Knight", blurb: "Silver plate with gold edging", slim: false, skin: "#EBC3A0", skinShade: "#CFA27F", hair: "#E8D6A2", hairHi: "#F6EBC4", eye: "#4F7CFF", brow: "#A58A4C", outfit: "#BCC6D8", outfitDark: "#7F8AA3", outfitHi: "#E6EDF8", trim: "#F5C451", pants: "#38425C", shoes: "#232A3C", hood: false, emblem: true, armor: true },
  { id: "astra", name: "Astra Voyager", blurb: "Violet flight suit, pink visor light", slim: true, skin: "#D9A98A", skinShade: "#BC8B6D", hair: "#ECECFA", hairHi: "#FFFFFF", eye: "#F472B6", brow: "#8E8EB0", outfit: "#51257E", outfitDark: "#321448", outfitHi: "#7E45C4", trim: "#F472B6", pants: "#241337", shoes: "#150B22", hood: true, emblem: false, armor: false },
  { id: "crimson", name: "Crimson Specialist", blurb: "Matte red jacket over black tactical gear", slim: false, skin: "#E1B08E", skinShade: "#C4916F", hair: "#14141A", hairHi: "#2B2B36", eye: "#FF5A5A", brow: "#0B0B10", outfit: "#7C1022", outfitDark: "#430812", outfitHi: "#B52239", trim: "#FF7A7A", pants: "#17171F", shoes: "#0A0A10", hood: false, emblem: false, armor: false },
  { id: "classic", name: "Classic Slim", blurb: "Plain blue shirt, slim arms", slim: true, skin: "#E8B48C", skinShade: "#CC946C", hair: "#4A2F1E", hairHi: "#68432B", eye: "#2563EB", brow: "#3A2415", outfit: "#3B82F6", outfitDark: "#2563C4", outfitHi: "#6AA2FA", trim: "#DBEAFE", pants: "#475569", shoes: "#2B3342", hood: false, emblem: false, armor: false },
];

type Rect = { x: number; y: number; w: number; h: number };
type Box = { u: number; v: number; w: number; h: number; d: number };
const faces = (b: Box): Record<"top" | "bottom" | "right" | "front" | "left" | "back", Rect> => ({
  top: { x: b.u + b.d, y: b.v, w: b.w, h: b.d }, bottom: { x: b.u + b.d + b.w, y: b.v, w: b.w, h: b.d },
  right: { x: b.u, y: b.v + b.d, w: b.d, h: b.h }, front: { x: b.u + b.d, y: b.v + b.d, w: b.w, h: b.h },
  left: { x: b.u + b.d + b.w, y: b.v + b.d, w: b.d, h: b.h }, back: { x: b.u + 2 * b.d + b.w, y: b.v + b.d, w: b.w, h: b.h },
});

const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a: string, b: string, t: number) => { const x = hex(a), y = hex(b); return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`; };
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/** Draw one skin on a 64x64 canvas. */
export function drawSkin(g: CanvasRenderingContext2D, s: SkinStyle) {
  g.clearRect(0, 0, 64, 64);
  const px = (c: string, x: number, y: number, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  /** Fill a face with a vertical light-to-shadow gradient plus a light ordered dither, so flat colour never looks flat. */
  const shaded = (r: Rect, top: string, bottom: string, dither = 0.12) => {
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) {
      const t = r.h <= 1 ? 0 : j / (r.h - 1), dz = (BAYER[(r.y + j) & 3][(r.x + i) & 3] / 16 - 0.5) * dither;
      px(mix(top, bottom, Math.min(1, Math.max(0, t + dz))), r.x + i, r.y + j);
    }
  };
  const arm = s.slim ? 3 : 4;

  // ---- parts (base layer, then outer layer = same box shifted in the atlas) ----
  const head: Box = { u: 0, v: 0, w: 8, h: 8, d: 8 }, hat: Box = { u: 32, v: 0, w: 8, h: 8, d: 8 };
  const body: Box = { u: 16, v: 16, w: 8, h: 12, d: 4 }, jacket: Box = { u: 16, v: 32, w: 8, h: 12, d: 4 };
  const rArm: Box = { u: 40, v: 16, w: arm, h: 12, d: 4 }, rSleeve: Box = { u: 40, v: 32, w: arm, h: 12, d: 4 };
  const lArm: Box = { u: 32, v: 48, w: arm, h: 12, d: 4 }, lSleeve: Box = { u: 48, v: 48, w: arm, h: 12, d: 4 };
  const rLeg: Box = { u: 0, v: 16, w: 4, h: 12, d: 4 }, rPants: Box = { u: 0, v: 32, w: 4, h: 12, d: 4 };
  const lLeg: Box = { u: 16, v: 48, w: 4, h: 12, d: 4 }, lPants: Box = { u: 0, v: 48, w: 4, h: 12, d: 4 };

  // ---- head: skin with side shadows, eyes, brows, mouth ----
  const hf = faces(head);
  (["top", "bottom", "right", "left", "back"] as const).forEach((k) => shaded(hf[k], s.skin, s.skinShade, 0.1));
  shaded(hf.front, s.skin, s.skinShade, 0.08);
  const F = hf.front;
  px(s.brow, F.x + 1, F.y + 3, 2, 1); px(s.brow, F.x + 5, F.y + 3, 2, 1);                     // brows
  px("#F4F6FB", F.x + 1, F.y + 4, 2, 1); px("#F4F6FB", F.x + 5, F.y + 4, 2, 1);                 // eye whites
  px(s.eye, F.x + 2, F.y + 4); px(s.eye, F.x + 5, F.y + 4);                                    // irises
  px("#0A0D16", F.x + 2, F.y + 5); px("#0A0D16", F.x + 5, F.y + 5);                            // lower lid / depth
  px(mix(s.skinShade, "#8A4A3A", 0.5), F.x + 3, F.y + 6, 2, 1);                                // mouth
  px(mix(s.skin, "#FFFFFF", 0.14), F.x + 3, F.y + 5, 2, 1);                                    // nose highlight
  // base-layer hair: fringe on the front face, cap on top and back
  const hairFill = (r: Rect, rows: number) => { for (let j = 0; j < rows; j++) for (let i = 0; i < r.w; i++) px(BAYER[(r.y + j) & 3][(r.x + i) & 3] > 9 ? s.hairHi : s.hair, r.x + i, r.y + j); };
  hairFill(hf.top, 8); hairFill(hf.back, 6); hairFill(hf.right, 3); hairFill(hf.left, 3); hairFill(F, 2);
  px(s.hair, F.x, F.y + 2); px(s.hair, F.x + 7, F.y + 2); px(s.hairHi, F.x + 3, F.y + 2);
  // outer head layer: hair volume, or a hood that frames the face
  const of = faces(hat);
  if (s.hood) {
    (["top", "back", "right", "left"] as const).forEach((k) => shaded(of[k], s.outfitHi, s.outfitDark, 0.2));
    shaded({ ...of.front, h: 1 }, s.outfitHi, s.outfit, 0.1);
    px(s.outfit, of.front.x, of.front.y + 1, 1, 6); px(s.outfit, of.front.x + 7, of.front.y + 1, 1, 6);
    px(s.trim, of.front.x, of.front.y + 6, 1, 1); px(s.trim, of.front.x + 7, of.front.y + 6, 1, 1);
    px(s.trim, of.back.x + 3, of.back.y + 6, 2, 1);
    shaded(of.bottom, s.outfitDark, s.outfitDark, 0);
  } else {
    hairFill(of.top, 8); hairFill(of.back, 7); hairFill(of.right, 4); hairFill(of.left, 4); hairFill(of.front, 1);
    px(s.hairHi, of.front.x + 2, of.front.y); px(s.hairHi, of.front.x + 5, of.front.y);
  }

  // ---- torso: tech hoodie base, then an open jacket with trim zipper and a pocket ----
  const bf = faces(body);
  (["front", "back", "left", "right", "top", "bottom"] as const).forEach((k) => shaded(bf[k], s.outfitHi, s.outfit, 0.18));
  px(s.trim, bf.front.x + 3, bf.front.y, 2, 1);
  const jf = faces(jacket);
  (["front", "back", "left", "right"] as const).forEach((k) => shaded(jf[k], s.outfit, s.outfitDark, 0.22));
  shaded(jf.top, s.outfitHi, s.outfit, 0.1); shaded(jf.bottom, s.outfitDark, s.outfitDark, 0);
  const JF = jf.front;
  for (let j = 0; j < 12; j++) { px(s.outfitDark, JF.x + 3, JF.y + j, 2, 1); px(s.trim, JF.x + (j % 2 ? 3 : 4), JF.y + j); }   // zipper line, glowing teeth
  px(s.trim, JF.x, JF.y + 10, 8, 1);                                                          // hem trim
  px(s.outfitHi, JF.x + 5, JF.y + 6, 2, 1); px(s.trim, JF.x + 5, JF.y + 7, 2, 1);              // pocket
  if (s.emblem) { px(s.trim, JF.x + 1, JF.y + 2, 1, 2); px(s.trim, JF.x + 2, JF.y + 1); px(s.trim, JF.x + 2, JF.y + 4); } // chest crescent
  const JB = jf.back;                                                                           // back: large dithered crescent
  if (s.emblem) {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const dx = i - 3.2, dy = j - 3.5, inA = dx * dx + dy * dy <= 11.5, dx2 = i - 4.6, inB = dx2 * dx2 + dy * dy <= 8.5;
      if (inA && !inB) px(BAYER[(JB.y + j) & 3][(JB.x + i) & 3] > 3 ? s.trim : mix(s.trim, s.outfitDark, 0.55), JB.x + i, JB.y + Math.min(11, j + 1));
    }
  } else { px(s.trim, JB.x + 1, JB.y + 5, 6, 1); }
  if (s.armor) { px(s.trim, JF.x, JF.y, 8, 1); px(s.outfitHi, JF.x + 1, JF.y + 1, 2, 2); px(s.outfitHi, JF.x + 5, JF.y + 1, 2, 2); }

  // ---- arms: skin hands, sleeve outer layer with a trim cuff and edge stripe ----
  for (const [a, sl, mirror] of [[rArm, rSleeve, false], [lArm, lSleeve, true]] as const) {
    const af = faces(a), sf = faces(sl);
    (["front", "back", "left", "right", "top", "bottom"] as const).forEach((k) => shaded(af[k], s.outfitHi, s.outfit, 0.16));
    for (const k of ["front", "back", "left", "right"] as const) shaded({ ...af[k], y: af[k].y + 9, h: 3 }, s.skin, s.skinShade, 0.08);   // hands
    shaded(af.bottom, s.skinShade, s.skinShade, 0);
    (["front", "back", "left", "right"] as const).forEach((k) => shaded({ ...sf[k], h: 9 }, s.outfit, s.outfitDark, 0.2));
    shaded(sf.top, s.outfitHi, s.outfit, 0.1);
    for (const k of ["front", "back", "left", "right"] as const) px(s.trim, sf[k].x, sf[k].y + 8, sf[k].w, 1);                            // cuff
    px(s.trim, mirror ? sf.right.x + 3 : sf.left.x, sf.left.y, 1, 8);                                                                    // edge stripe
  }

  // ---- legs: dark pants with an outer trim stripe, shoes ----
  for (const [l, p, mirror] of [[rLeg, rPants, false], [lLeg, lPants, true]] as const) {
    const lf = faces(l), pf = faces(p);
    (["front", "back", "left", "right", "top", "bottom"] as const).forEach((k) => shaded(lf[k], s.pants, s.outfitDark, 0.14));
    (["front", "back", "left", "right"] as const).forEach((k) => shaded({ ...pf[k], h: 9 }, s.pants, mix(s.pants, "#000000", 0.35), 0.16));
    px(s.trim, mirror ? pf.right.x + 1 : pf.left.x + 2, pf.left.y + 1, 1, 7);
    for (const k of ["front", "back", "left", "right"] as const) { shaded({ ...lf[k], y: lf[k].y + 9, h: 3 }, s.shoes, "#000000", 0.2); px(mix(s.shoes, "#FFFFFF", 0.22), lf[k].x, lf[k].y + 9, lf[k].w, 1); }
  }
}

export function makeSkinCanvas(s: SkinStyle): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"); c.width = 64; c.height = 64;
  const g = c.getContext("2d"); if (!g) return null;
  drawSkin(g, s); return c;
}
export const makeSkinData = (s: SkinStyle) => makeSkinCanvas(s)?.toDataURL("image/png") ?? "";
