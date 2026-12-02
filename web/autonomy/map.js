export const WIDTH = 15;
export const HEIGHT = 11;
export const DOCK = [2, 8];
export const BAYS = { A2: [5, 3], B3: [12, 3] };
export const AISLES = [
  { row: 2, first: 2, last: 12 },
  { row: 5, first: 4, last: 10 },
  { row: 8, first: 5, last: 11 },
];
export const BLOCKER = [8, 3];
export const APPROACH = [7, 3];
const id = ([x, y]) => y * WIDTH + x;
const distance = ([x, y], [a, b]) => Math.abs(x - a) + Math.abs(y - b);
const walls = new Set(AISLES.flatMap(({ row, first, last }) =>
  Array.from({ length: last - first + 1 }, (_, i) => id([first + i, row]))));

export function plan(start, goal, obstacles = []) {
  const closed = new Set([...walls, ...obstacles.map(id)]);
  const frontier = [{ point: start, path: [start], score: distance(start, goal) }];
  const best = new Map([[id(start), 0]]);
  while (frontier.length) {
    frontier.sort((a, b) => a.score - b.score);
    const { point, path } = frontier.shift();
    if (path.length - 1 !== best.get(id(point))) continue;
    if (distance(point, goal) === 0) return path;
    const [x, y] = point;
    for (const next of [[x+1,y], [x,y-1], [x-1,y], [x,y+1]]) {
      const [col, row] = next;
      const key = id(next);
      if (col < 1 || row < 1 || col >= WIDTH - 1 || row >= HEIGHT - 1 || closed.has(key)) continue;
      if ((best.get(key) ?? Infinity) <= path.length) continue;
      best.set(key, path.length);
      frontier.push({ point: next, path: [...path, next], score: path.length + distance(next, goal) });
    }
  }
  return null;
}

export function toWorld([col, row]) {
  return [col - (WIDTH - 1) / 2, row - (HEIGHT - 1) / 2];
}
