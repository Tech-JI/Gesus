// Longbin Hall, in local coordinates (frontage, depth, height).
// Draw the two visible elevations and roof in painter's order, then cache the ink.
type Point = [number, number, number];
type Stroke = { points: Point[]; alpha: number; width: number; tint?: number };
// The hall is nearly square in plan. The side appears shorter because it
// recedes from the camera, not because the roof ends halfway back.
export const depth = 74;
export const frontage = 80;
export const elevationScale = 1.12;
export function longbin() {
  const strokes: Stroke[] = [],
    dust: Point[] = [],
    leaves: Point[] = [];
  let seed = 735;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function line(a: Point, b: Point, alpha = 0.72, width = 0.75) {
    strokes.push({ points: [a, b], alpha, width });
  }
  function face(points: Point[], tint: number, alpha = 0.8, width = 0.85) {
    strokes.push({ points, tint, alpha, width });
  }
  const floor = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    t = 0.03,
  ) =>
    face(
      [
        [x, z, h],
        [x + w, z, h],
        [x + w, z + d, h],
        [x, z + d, h],
      ],
      t,
    );
  for (let i = -100; i <= 100; i += 5) {
    line([i, -70, 0], [i, 120, 0], 0.15, 0.5);
    line([-100, i, 0], [100, i, 0], 0.15, 0.5);
  }
  for (const z of [-17, -15, 1, depth + 4]) line([-90, z, 0], [90, z, 0], 0.48);
  for (const x of [-46, 46, 48]) line([x, -29, 0], [x, depth + 32, 0], 0.5);
  floor(-41, -3, 82, depth + 6, 0, 0.1);
  for (let i = 0; i < 6; i++) floor(-11, -8 + i, 22, 8 - i, i * 0.14);
  for (const x of [-40, 40]) {
    for (const z of [0, depth]) line([x, z, -5], [x, z, 43], 0.29, 0.55);
    line([x, -19, 29], [x, depth + 24, 29], 0.38, 0.55);
  }
  for (const h of [0, 8, 27, 29]) line([-62, 0, h], [62, 0, h], 0.35, 0.5);

  function elevation(side: boolean) {
    const p = (u: number, v: number): Point =>
      side ? [40, u, v] : [u - 40, 0, v];
    const rule = (
      u: number,
      v: number,
      end: number,
      h: number,
      a = 0.8,
      w = 0.68,
    ) => line(p(u, v), p(end, h), a, w);
    const panel = (
      u: number,
      v: number,
      w: number,
      h: number,
      t: number,
      a = 0.76,
    ) => face([p(u, v), p(u + w, v), p(u + w, v + h), p(u, v + h)], t, a);
    const length = side ? depth : frontage;
    panel(0, 0, length, 29, side ? 0.19 : 0.034);
    for (let y = 0.7; y < 29; y += 0.54)
      rule(0, y, length, y, side ? 0.43 : 0.19, 0.45);
    for (const y of [8, 14, 23.5, 27]) panel(0, y, length, 0.44, 0, 0.56);
    const bays = side ? 16 : 13;
    const start = side ? 1.1 : 9.8;
    const gap = side ? (length - 2 * start) / bays : 4.68;
    for (let i = 0; i < bays; i++) {
      const wide = !side && i >= 4 && i < 9;
      const w = side ? 3.12 : wide ? 3.64 : 2.65;
      const x = start + i * gap + (gap - w) / 2;
      panel(x, 8.5, w, 18.5, side ? 0.65 : 0.48);
      for (let f = 0; f < 4; f++) {
        const b = 8.7 + 4.61 * f;
        panel(x + 0.1, b, w - 0.2, 2.65, side ? 0.27 : 0.04);
        rule(x, b + 0.63, x + w, b + 0.63);
        rule(x, b + 3.56, x + w, b + 3.56, 0.46);
        for (let j = 1; j < (wide ? 4 : 3); j++) {
          const u = x + (w * j) / (wide ? 4 : 3);
          rule(u, b, u, b + 2.65, 0.83, 0.72);
        }
      }
      panel(x, 8.5, 0.36, 18.5, 0.85);
      rule(x + w + 0.28, 8.5, x + w + 0.28, 27, 0.72);
      if (side || i < 4 || i > 8) {
        panel(x, 0.82, w, 6.44, 0.48);
        for (let j = 1; j < 4; j++)
          rule(x + (w * j) / 4, 0.82, x + (w * j) / 4, 7.2);
        rule(x, 5.6, x + w, 5.6);
      }
    }
    if (!side) {
      panel(29, 0.8, 22, 7.1, 0.54);
      panel(34, 0.8, 12, 5.6, 0.11);
      for (let i = 0; i <= 10; i++) rule(34 + 1.2 * i, 0.8, 34 + 1.2 * i, 6.4);
      rule(34, 4.9, 46, 4.9);
      for (const x of [31, 47]) panel(x, 0.8, 2, 7, 0.05);
      panel(9.8, 7.35, 60.4, 1.14, 0);
      for (let j = 0; j < 14; j++)
        panel(34 + j * 0.88, 7.7, 0.49, 0.44, 0.7, 0.35);
    }
  }
  elevation(true);
  elevation(false);
  floor(-40, 0, frontage, depth, 29);
  floor(-38, 2, 76, depth - 4, 29, 0.095);
  for (let x = -36; x < 38; x += 1.5)
    line([x, 2, 29], [x, depth - 2, 29], 0.34, 0.48);
  function block(x: number, z: number, w: number, d: number, h: number) {
    face(
      [
        [x, z, 29],
        [x + w, z, 29],
        [x + w, z, h],
        [x, z, h],
      ],
      0.14,
    );
    face(
      [
        [x + w, z, 29],
        [x + w, z + d, 29],
        [x + w, z + d, h],
        [x + w, z, h],
      ],
      0.35,
    );
    floor(x, z, w, d, h);
    for (let j = 1; j < w; j += 0.72)
      line([x + j, z, 29], [x + j, z, h], 0.56, 0.5);
  }
  block(-30, depth - 20, 36, 9, 30.5);
  block(9, depth - 21, 14, 9, 31.8);
  // Recessed central roof and rooftop plant.
  floor(-27, 20, 54, depth - 44, 29, 0.19);
  floor(-24, 23, 48, depth - 50, 29, 0.08);
  block(-29, 16, 58, 4, 30.2);
  block(18, 7, 9, 6, 30.8);
  for (let j = 0; j < 5; j++) block(-23 + j * 6, 10, 4, 5, 30);
  for (const z of [1, depth - 1]) {
    line([-39, z, 30.25], [39, z, 30.25]);
    for (let x = -39; x <= 39; x += 2)
      line([x, z, 29], [x, z, 30.25], 0.58, 0.55);
  }
  for (const x of [-39, 39]) {
    line([x, 1, 30.25], [x, depth - 1, 30.25]);
    for (let z = 1; z <= depth - 1; z += 2)
      line([x, z, 29], [x, z, 30.25], 0.58, 0.55);
  }
  function tree(x: number, z: number, h: number) {
    line([x, z, 0], [x, z, h * 0.81], 0.9, 1.1);
    for (let j = 0; j < 12; j++) {
      const a = random() * 6.28,
        r = random() * 0.28 * h;
      const cx = x + Math.sin(a) * r,
        cz = z + Math.cos(a) * r,
        ch = h * 0.85 - r * 0.7;
      line([x, z, h * (0.24 + random() * 0.26)], [cx, cz, ch], 0.68, 0.56);
      for (let k = 0; k < 92; k++) {
        const t = random() * 6.28,
          v = random() * 2 - 1,
          rad = h * 0.18 * Math.sqrt(random() * (1 - v * v));
        leaves.push([
          cx + Math.cos(t) * rad,
          cz + Math.sin(t) * rad,
          ch + v * h * 0.19,
        ]);
      }
    }
  }
  for (const [x, z, h] of [
    [-47, -4, 11],
    [-39, -9, 6],
    [-23, -9, 9],
    [26, -8, 8],
    [38, -10, 12],
    [46, 3, 7],
    [48, 23, 10],
    [49, 44, 7],
    [48, depth - 6, 11],
  ] as const)
    tree(x, z, h);
  for (let i = 0; i < 4100; i++) {
    const side = random() < 0.55;
    const r = random() ** 3;
    dust.push([
      side ? 40 + r * 24 : random() * 80 - 40,
      side ? random() * depth : -r * 16,
      random() * 31 + r * 13,
    ]);
  }
  return { strokes, leaves, dust };
}
