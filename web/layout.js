// Where each card of a spread goes. Shapes follow the desktop app; card size adapts
// to the space, and a spread only scrolls sideways when cards would get too small.
const LABEL = 30, TURN = 16, ROW_GAP = 8, GAP = 8, MIN_CARD = 66;
const SEVEN = [0.07, 0.215, 0.357, 0.5, 0.643, 0.785, 0.93];
const zip = (xs, ys) => xs.map((x, i) => [x, ys[i]]);

const row = (count, columns) =>
  Array.from({ length: count }, (_, i) => {
    const line = Math.floor(i / columns);
    const inLine = Math.min(columns, count - line * columns);
    return [(i % columns) + (columns - inLine) / 2, line];
  });

// [x, y]: x in any unit (stretched to fit), y in card rows.
const SHAPES = {
  row: (count, narrow) => row(count, !narrow || count <= 3 ? count : count === 4 ? 2 : 3),
  cross: () => [[0.5, 1], [0.5, 2], [0.23, 1], [0.77, 1], [0.5, 0]],
  horseshoe: () => zip(SEVEN, [0.2, 0.1, 0, 0, 0, 0.1, 0.2]),
  chakra: () => zip(SEVEN, [0.12, 0.08, 0.04, 0, 0.04, 0.08, 0.12]),
  grid: (count) => row(count, 3),
  mirror: (count) => row(count, 2),
  pyramid: () => [[0.2, 2], [0.5, 2], [0.8, 2], [0.35, 1], [0.65, 1], [0.5, 0]],
  branches: () => [[0.5, 0], [0.22, 1], [0.22, 2], [0.22, 3], [0.78, 1], [0.78, 2], [0.78, 3]],
  compass: () => [
    [0.5, 1], [0.5, 0], [0.78, 0], [0.84, 1], [0.78, 2], [0.5, 2], [0.22, 2], [0.16, 1], [0.22, 0],
  ],
  celtic_cross: () => [
    [0.28, 1], [0.44, 1], [0.28, 2], [0.08, 1], [0.3, 0], [0.6, 1], [0.88, 3], [0.88, 2], [0.88, 1], [0.88, 0],
  ],
  tree: () => [
    [0.5, 0], [0.2, 1], [0.5, 1], [0.8, 1], [0.2, 2], [0.5, 2], [0.8, 2], [0.2, 3], [0.5, 3], [0.8, 3],
  ],
  wheel: (count, narrow) => {
    const radius = narrow ? 2.8 : 2.1; // taller on phones, so neighbours clear each other
    return Array.from({ length: count }, (_, i) => {
      const angle = ((i * 30 - 90) * Math.PI) / 180;
      return [0.42 * Math.cos(angle), radius + radius * Math.sin(angle)];
    });
  },
};

export function layoutSpread(spread, available) {
  const shape = SHAPES[spread.layout](spread.positions.length, available < 600);
  const xs = shape.map(([x]) => x);
  const left = Math.min(...xs), span = Math.max(...xs) - left;
  const points = shape.map(([x, y]) => [span ? (x - left) / span : 0, y]);
  const rows = Math.max(...points.map(([, y]) => y)) + 1;

  // Closest pair of cards that share vertical space, as a fraction of the span.
  let closest = Infinity;
  points.forEach(([ax, ay], i) => points.slice(i + 1).forEach(([bx, by]) => {
    if (Math.abs(ay - by) < 0.999) closest = Math.min(closest, Math.abs(ax - bx));
  }));

  const largest = points.length <= 3 ? 200 : rows >= 3 ? 132 : 165;
  const fit = span ? (closest * available - GAP) / (1 + closest) : available;
  const card = Math.floor(Math.max(MIN_CARD, Math.min(largest, fit)));
  const needed = span ? (card + GAP) / closest + card : card;
  const width = Math.ceil(Math.max(needed, Math.min(available, needed * 1.3)));
  const cardHeight = card * 1.5;
  const slot = cardHeight + LABEL + TURN + ROW_GAP;
  return {
    card,
    cardHeight,
    width: span ? width : card,
    height: Math.ceil(rows * slot),
    places: points.map(([x, y]) => ({ x: Math.round(x * (width - card)), y: Math.round(y * slot) })),
  };
}
