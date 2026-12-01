import * as THREE from "three";

/** Wind model shared by the launcher wardrobe and (as plain numbers) the in-game client: offset(seg) = sin(t * speed - seg * freq) * amp. */
export const CAPE_SEGMENTS = 16;
export const WIND = { speed: 2.6, freq: 0.55, amp: 0.9, sway: 0.35 };
export function windOffset(t: number, seg: number, walking = false): number {
  const k = seg / CAPE_SEGMENTS;                        // 0 at the shoulders (pinned), 1 at the hem (free)
  const amp = WIND.amp * (walking ? 1.9 : 1) * k;
  return Math.sin(t * WIND.speed * (walking ? 1.6 : 1) - seg * WIND.freq) * amp;
}

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
function seeded(n: number) { let s = n * 2654435761 >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/**
 * The Luminos Dithered Moon: a sky-blue ordered-dither crescent on deep midnight-indigo cloth with twinkling stars.
 * Draws the visible (outer) face of a cape: w x h = 10:16. `t` animates the star shimmer and a slow glow pulse.
 */
export function drawMoonFace(c: HTMLCanvasElement, t: number) {
  const g = c.getContext("2d"); if (!g) return;
  const w = c.width, h = c.height, cell = Math.max(2, Math.round(w / 40));
  const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, "#161A44"); grad.addColorStop(0.55, "#0E1235"); grad.addColorStop(1, "#070A22");
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  const gw = Math.floor(w / cell), gh = Math.floor(h / cell);
  // cloth weave: faint dither so the indigo is never a flat fill
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (BAYER[y & 3][x & 3] < 3) { g.fillStyle = "rgba(90,110,255,0.07)"; g.fillRect(x * cell, y * cell, cell, cell); }
  // crescent: disc A minus offset disc B, dithered by luminance toward the lit edge
  const cx = gw * 0.46, cy = gh * 0.40, r = gw * 0.34, bx = cx + r * 0.42, by = cy - r * 0.10, br = r * 0.86, pulse = 0.5 + 0.5 * Math.sin(t * 1.4);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const dA = Math.hypot(x - cx, y - cy), dB = Math.hypot(x - bx, y - by);
    if (dA > r || dB < br) continue;
    const lit = 1 - Math.min(1, (dB - br) / (r * 0.9)) * 0.55 + (cx - x) / (r * 6);
    if (lit * 16 + pulse * 1.5 > BAYER[y & 3][x & 3] + 3) { g.fillStyle = lit > 0.86 ? "#C9ECFF" : lit > 0.7 ? "#7DD3FC" : "#38BDF8"; g.fillRect(x * cell, y * cell, cell, cell); }
    else { g.fillStyle = "rgba(56,189,248,0.22)"; g.fillRect(x * cell, y * cell, cell, cell); }
  }
  // glow halo around the crescent edge
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const dA = Math.hypot(x - cx, y - cy), dB = Math.hypot(x - bx, y - by);
    if ((dA > r && dA < r + 1.6 && dB >= br) && BAYER[y & 3][x & 3] < 6) { g.fillStyle = `rgba(125,211,252,${0.22 + 0.12 * pulse})`; g.fillRect(x * cell, y * cell, cell, cell); }
  }
  // stars (fixed positions, individual twinkle phase)
  const rnd = seeded(7);
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rnd() * gw), y = Math.floor(rnd() * gh), ph = rnd() * 6.28, big = rnd() > 0.82;
    if (Math.hypot(x - cx, y - cy) < r + 2) continue;
    const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + ph));
    g.fillStyle = `rgba(214,232,255,${a.toFixed(2)})`; g.fillRect(x * cell, y * cell, cell, cell);
    if (big) { g.fillRect((x - 1) * cell, y * cell, cell, cell); g.fillRect((x + 1) * cell, y * cell, cell, cell); g.fillRect(x * cell, (y - 1) * cell, cell, cell); g.fillRect(x * cell, (y + 1) * cell, cell, cell); }
  }
  // hem trim
  g.fillStyle = "#38BDF8"; g.fillRect(0, h - cell, w, cell); g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(0, h - cell, w, 1);
}

export function moonFaceCanvas(t = 0): HTMLCanvasElement { const c = document.createElement("canvas"); c.width = 80; c.height = 128; drawMoonFace(c, t); return c; }

/** Crop the visible outer face (x 1..11, y 1..17 at 64x32) out of a standard cape texture of any 64n x 32n size. */
export function cropCapeFace(src: HTMLCanvasElement): HTMLCanvasElement {
  const k = src.width / 64, c = document.createElement("canvas"); c.width = Math.round(10 * k); c.height = Math.round(16 * k);
  c.getContext("2d")!.drawImage(src, Math.round(k), Math.round(k), c.width, c.height, 0, 0, c.width, c.height); return c;
}

/**
 * A cape as a subdivided cloth mesh: 4 columns x 16 rows (CAPE_SEGMENTS). Row 0 is pinned to the shoulders; every row below follows
 * z += sin(t * speed - row * freq) * amp * (row / 16), so a wave travels down the cloth. Origin is the top edge (the cape pivot).
 */
export class FlowCape {
  readonly group = new THREE.Group();
  private geo = new THREE.PlaneGeometry(10, 16, 4, CAPE_SEGMENTS);
  private base: Float32Array;
  private tex: THREE.CanvasTexture;
  private mat: THREE.MeshLambertMaterial;
  private face: HTMLCanvasElement;
  private live: ((c: HTMLCanvasElement, t: number) => void) | null;
  private lastTex = 0;
  walking = false;

  constructor(face: HTMLCanvasElement, live: ((c: HTMLCanvasElement, t: number) => void) | null = null) {
    this.face = face; this.live = live;
    this.geo.translate(0, -8, 0);
    this.base = Float32Array.from(this.geo.attributes.position.array as Float32Array);
    this.tex = new THREE.CanvasTexture(face); this.tex.magFilter = THREE.NearestFilter; this.tex.minFilter = THREE.NearestFilter; this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshLambertMaterial({ map: this.tex, side: THREE.DoubleSide, transparent: true, alphaTest: 0.05 });
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.rotation.y = Math.PI; mesh.position.z = -0.55; // the textured side faces away from the back
    this.group.add(mesh);
    this.update(0);
  }
  setFace(c: HTMLCanvasElement) { this.face.getContext("2d")!.clearRect(0, 0, this.face.width, this.face.height); if (c.width !== this.face.width) { this.face.width = c.width; this.face.height = c.height; } this.face.getContext("2d")!.drawImage(c, 0, 0); this.tex.needsUpdate = true; }
  update(t: number) {
    const p = this.geo.attributes.position as THREE.BufferAttribute, rows = CAPE_SEGMENTS + 1, cols = 5;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const i = r * cols + q, seg = r, k = seg / CAPE_SEGMENTS;
      p.setZ(i, this.base[i * 3 + 2] + windOffset(t, seg, this.walking) + k * k * 0.9);                           // drape backwards + travelling wave
      p.setX(i, this.base[i * 3] * (1 - 0.04 * k) + Math.sin(t * 1.7 - seg * 0.4 + q * 0.6) * WIND.sway * k * (this.walking ? 1.6 : 1)); // side sway
    }
    p.needsUpdate = true; this.geo.computeVertexNormals();
    if (this.live && t - this.lastTex > 0.12) { this.lastTex = t; this.live(this.face, t); this.tex.needsUpdate = true; }
  }
  dispose() { this.group.parent?.remove(this.group); this.geo.dispose(); this.mat.dispose(); this.tex.dispose(); }
}
