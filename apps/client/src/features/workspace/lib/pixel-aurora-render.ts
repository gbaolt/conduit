/**
 * Single-pass Bayer-dithered pixel-matrix aurora in the palette of public/images/auth.avif.
 * Shared between the OffscreenCanvas worker and the main-thread fallback.
 */

export const CELL = 5;
const REF_ASPECT = 16 / 9;

type RGB = readonly [number, number, number];

const VOID: RGB = [5, 6, 15];

const RAMP: readonly RGB[] = [
  VOID,
  [8, 15, 42],
  [14, 28, 90],
  [24, 52, 168],
  [36, 86, 228],
  [68, 138, 248],
  [124, 198, 255],
  [186, 232, 255],
];

const STARS: readonly RGB[] = [
  [230, 244, 255],
  [140, 200, 255],
  [74, 120, 214],
];

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 0.5) / 16
);

type Ribbon = {
  base: number;
  slope: number;
  amp: number;
  freq: number;
  speed: number;
  phase: number;
  above: number;
  below: number;
  peak: number;
};

const RIBBONS: readonly Ribbon[] = [
  {
    base: 0.5,
    slope: 0.42,
    amp: 0.06,
    freq: 1.3,
    speed: 0.13,
    phase: 0,
    above: 0.22,
    below: 0.06,
    peak: 0.48,
  },
  {
    base: 0.38,
    slope: 0.34,
    amp: 0.05,
    freq: 1.9,
    speed: -0.1,
    phase: 1.7,
    above: 0.14,
    below: 0.04,
    peak: 0.74,
  },
  {
    base: 0.66,
    slope: 0.5,
    amp: 0.07,
    freq: 1.1,
    speed: 0.08,
    phase: 3.4,
    above: 0.18,
    below: 0.055,
    peak: 0.34,
  },
];

function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// The static first-paint frame in splash.css is this renderer at REF_COLS x REF_ROWS, t = 0, scaled to cover.
// Stars sit on that same lattice, so each one keeps its place when the animated canvas fades in over it.
const REF_COLS = 320;
const REF_ROWS = 180;

type Star = { u: number; v: number; color: RGB; rate: number; phase: number };

const SKY: readonly Star[] = Array.from(
  { length: REF_COLS * REF_ROWS },
  (_, i) => [i % REF_COLS, Math.floor(i / REF_COLS)] as const
)
  .filter(([sx, sy]) => hash(sx, sy, 1) < 0.006)
  .map(([sx, sy]) => ({
    u: (sx + 0.5) / REF_COLS,
    v: (sy + 0.5) / REF_ROWS,
    color: STARS[Math.floor(hash(sx, sy, 2) * STARS.length)] ?? VOID,
    rate: 0.6 + hash(sx, sy, 3),
    phase: hash(sx, sy, 4) * 6.28,
  }));

function readabilityMask(u: number, v: number) {
  const dx = (u - 0.5) / (0.24 / REF_ASPECT + 0.08);
  const dy = (v - 0.5) / 0.25;
  const r = Math.sqrt(dx * dx + dy * dy);
  const s = Math.min(1, Math.max(0, (r - 0.38) / 0.9));
  return 1 - 0.72 * (1 - s * s * (3 - 2 * s));
}

export type AuroraSurface = OffscreenCanvas | HTMLCanvasElement;
type SurfaceCtx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function createScratchCanvas(
  surface: AuroraSurface,
  width: number,
  height: number
): AuroraSurface {
  if (
    typeof OffscreenCanvas !== 'undefined' &&
    surface instanceof OffscreenCanvas
  ) {
    return new OffscreenCanvas(width, height);
  }
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el;
}

function createGapPattern(surface: AuroraSurface, ctx: SurfaceCtx) {
  const tile = createScratchCanvas(surface, CELL, CELL);
  const tileCtx = tile.getContext('2d') as SurfaceCtx | null;
  if (!tileCtx) return null;
  tileCtx.fillStyle = `rgb(${VOID.join(',')})`;
  tileCtx.fillRect(CELL - 1, 0, 1, CELL);
  tileCtx.fillRect(0, CELL - 1, CELL, 1);
  return ctx.createPattern(tile, 'repeat');
}

export type AuroraRenderer = {
  resize: (width: number, height: number) => void;
  draw: (t: number) => void;
};

/** Creates a stateful 60fps-capable pixel aurora renderer bound to a canvas or OffscreenCanvas. */
export function createAuroraRenderer(
  surface: AuroraSurface
): AuroraRenderer | null {
  const ctx = surface.getContext('2d') as SurfaceCtx | null;
  if (!ctx) return null;

  const cells = createScratchCanvas(surface, 1, 1);
  const cellsCtx = cells.getContext('2d') as SurfaceCtx | null;
  if (!cellsCtx) return null;

  const gaps = createGapPattern(surface, ctx);
  let cols = 0;
  let rows = 0;
  let image: ImageData | null = null;
  let centers = new Float32Array(0);
  let uCoords = new Float32Array(0);
  // 1 + the index in SKY of the star each cell shows, 0 for none.
  let starAt = new Uint16Array(0);

  const resize = (width: number, height: number) => {
    const nextCols = Math.max(1, Math.ceil(width / CELL));
    const nextRows = Math.max(1, Math.ceil(height / CELL));
    if (nextCols === cols && nextRows === rows) return;
    cols = nextCols;
    rows = nextRows;
    cells.width = cols;
    cells.height = rows;
    surface.width = cols * CELL;
    surface.height = rows * CELL;
    image = cellsCtx.createImageData(cols, rows);
    centers = new Float32Array(cols * RIBBONS.length);
    uCoords = new Float32Array(cols);
    const aspect = cols / rows;
    const uScale = aspect < REF_ASPECT ? aspect / REF_ASPECT : 1;
    const vScale = aspect > REF_ASPECT ? REF_ASPECT / aspect : 1;
    for (let x = 0; x < cols; x++) {
      uCoords[x] = 0.5 + (x / cols - 0.5) * uScale;
    }
    starAt = new Uint16Array(cols * rows);
    SKY.forEach((star, index) => {
      const x = Math.floor(((star.u - 0.5) / uScale + 0.5) * cols);
      const y = Math.floor(((star.v - 0.5) / vScale + 0.5) * rows);
      if (x >= 0 && x < cols && y >= 0 && y < rows) {
        starAt[y * cols + x] = index + 1;
      }
    });
  };

  const draw = (t: number) => {
    if (!image) return;
    const data = image.data;
    const aspect = cols / rows;
    const vScale = aspect > REF_ASPECT ? REF_ASPECT / aspect : 1;
    const ribbonCount = RIBBONS.length;

    for (let x = 0; x < cols; x++) {
      const u = uCoords[x]!;
      const base = x * ribbonCount;
      for (let k = 0; k < ribbonCount; k++) {
        const r = RIBBONS[k]!;
        const wave =
          r.amp *
            Math.sin(u * r.freq * Math.PI * 2 + t * r.speed * 6 + r.phase) +
          r.amp *
            0.4 *
            Math.sin(u * r.freq * 5.3 - t * r.speed * 9 + r.phase * 2);
        centers[base + k] = r.base - r.slope * u + wave;
      }
    }

    for (let y = 0; y < rows; y++) {
      const v = 0.5 + (y / rows - 0.5) * vScale;
      const bayerRow = (y & 3) * 4;
      for (let x = 0; x < cols; x++) {
        const u = uCoords[x]!;
        const base = x * ribbonCount;
        let intensity = 0;
        for (let k = 0; k < ribbonCount; k++) {
          const r = RIBBONS[k]!;
          const d = v - centers[base + k]!;
          const width = d < 0 ? r.above : r.below;
          const rays =
            0.72 +
            0.28 * Math.sin(u * 46 + r.phase * 3 + t * r.speed * 4 + v * 9);
          const ratio = d / width;
          intensity += r.peak * Math.exp(-(ratio * ratio)) * rays;
        }
        const mask = readabilityMask(u, v);
        intensity = Math.min(1, intensity) * mask;

        const q = intensity * 7;
        const floor = Math.floor(q);
        const level = Math.min(
          7,
          floor + (q - floor > (BAYER[bayerRow + (x & 3)] ?? 0.5) ? 1 : 0)
        );

        const i = (y * cols + x) * 4;
        const star = SKY[(starAt[y * cols + x] ?? 0) - 1];
        if (star && intensity < 0.12 && mask > 0.75) {
          const glow =
            0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * star.rate + star.phase));
          const [r, g, b] = star.color;
          data[i] = VOID[0] + (r - VOID[0]) * glow;
          data[i + 1] = VOID[1] + (g - VOID[1]) * glow;
          data[i + 2] = VOID[2] + (b - VOID[2]) * glow;
        } else {
          const color = RAMP[level] ?? VOID;
          data[i] = color[0];
          data[i + 1] = color[1];
          data[i + 2] = color[2];
        }
        data[i + 3] = 255;
      }
    }

    cellsCtx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cells, 0, 0, cols * CELL, rows * CELL);
    if (gaps) {
      ctx.fillStyle = gaps;
      ctx.fillRect(0, 0, cols * CELL, rows * CELL);
    }
  };

  return { resize, draw };
}
