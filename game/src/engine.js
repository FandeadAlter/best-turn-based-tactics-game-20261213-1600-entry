// engine.js — pure tactics rules: movement, ranges, damage forecast, flood, enemy AI.
// No DOM here, so every rule can be unit-tested in Node.

import { COLS, ROWS, TERRAIN, UNIT_TYPES } from './data.js';

export const key = (x, y) => x + ',' + y;
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const typeOf = (unit) => UNIT_TYPES[unit.type];

export function terrainAt(state, x, y) { return TERRAIN[state.terrain[y][x]]; }
export function heightAt(state, x, y) { return state.heights[y][x]; }
export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

// Tiles that flood at round end for the currently open gate.
export function floodTiles(state, gate = state.openGate) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (terrainAt(state, x, y).basin === gate) tiles.push({ x, y });
  }
  return tiles;
}
export function floodsAtRoundEnd(state, x, y) {
  return terrainAt(state, x, y).basin === state.openGate;
}

// Dijkstra over terrain cost; climbing a terrace costs +1, flying ignores terrain.
export function reachableTiles(state, unit) {
  const t = typeOf(unit);
  const budget = unit.rooted ? 0 : t.move;
  const best = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, path: [{ x: unit.x, y: unit.y }] };
  best.set(key(unit.x, unit.y), start);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inBoard(x, y)) continue;
      const terr = terrainAt(state, x, y);
      const occupant = unitAt(state, x, y);
      if (occupant && occupant.id !== unit.id) continue;
      if (terr.blocked && !t.flying) continue;
      let step = t.flying ? 1 : (terr.cost ?? 1);
      if (!t.flying && heightAt(state, x, y) > heightAt(state, cur.x, cur.y)) step += 1;
      const cost = cur.cost + step;
      if (cost > budget) continue;
      const prev = best.get(key(x, y));
      if (prev && prev.cost <= cost) continue;
      const node = { x, y, cost, path: [...cur.path, { x, y }] };
      best.set(key(x, y), node);
      queue.push(node);
    }
  }
  // Landing tiles: not blocked, not occupied by someone else.
  for (const [k, node] of [...best]) {
    if (terrainAt(state, node.x, node.y).blocked) best.delete(k);
    const occ = unitAt(state, node.x, node.y);
    if (occ && occ.id !== unit.id) best.delete(k);
  }
  return best;
}

// Effective attack range: standing on a high terrace (height 2+) extends ranged attacks by 1.
export function effectiveRange(state, unit, range = typeOf(unit).range) {
  const bonus = range[1] > 1 && heightAt(state, unit.x, unit.y) >= 2 ? 1 : 0;
  return [range[0], range[1] + bonus];
}
export function inRange(state, attacker, target, range = typeOf(attacker).range) {
  const [lo, hi] = effectiveRange(state, attacker, range);
  const d = manhattan(attacker, target);
  return d >= lo && d <= hi;
}
export function rangeTiles(state, unit, range = typeOf(unit).range) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (inRange(state, unit, { x, y }, range)) tiles.push({ x, y });
  }
  return tiles;
}

// Damage forecast shown before committing: hit chance, damage, and why.
export function forecastAttack(state, attacker, defender, opts = {}) {
  const at = typeOf(attacker);
  const notes = [];
  const heightDiff = heightAt(state, attacker.x, attacker.y) - heightAt(state, defender.x, defender.y);
  let hit = 85 + heightDiff * 10;
  if (heightDiff > 0) notes.push(`High ground +${heightDiff * 10}% hit, +${heightDiff} dmg`);
  if (heightDiff < 0) notes.push(`Uphill shot ${heightDiff * 10}% hit`);
  const defTerr = terrainAt(state, defender.x, defender.y);
  if (defTerr.cover) { hit -= defTerr.cover; notes.push(`Banana grove cover −${defTerr.cover}% hit`); }
  let dmg = (opts.dmg ?? at.atk) + Math.max(0, heightDiff);
  if (at.charge && attacker.movedTiles >= 3 && !opts.dmg) { dmg += at.charge; notes.push(`Charge +${at.charge} dmg`); }
  if (defTerr.defence) { dmg -= defTerr.defence; notes.push(`Bund ridge −${defTerr.defence} dmg`); }
  dmg = Math.max(1, dmg);
  hit = Math.max(35, Math.min(100, hit));
  if (floodsAtRoundEnd(state, defender.x, defender.y)) notes.push('Target floods at round end: +4 dmg');
  if (opts.push) notes.push(`Shoves target ${opts.push} tile${opts.push > 1 ? 's' : ''}`);
  if (opts.root) notes.push('Target cannot move next turn');
  return { hit, dmg, notes, lethal: dmg >= defender.hp };
}

// Where a shove ends: stops early on blocked/occupied tiles (slam = +2 dmg).
export function pushDestination(state, unit, dx, dy, distance) {
  let { x, y } = unit;
  let slammed = false;
  for (let i = 0; i < distance; i++) {
    const nx = x + dx, ny = y + dy;
    if (!inBoard(nx, ny) || terrainAt(state, nx, ny).blocked || unitAt(state, nx, ny)) { slammed = true; break; }
    x = nx; y = ny;
  }
  return { x, y, slammed, moved: Math.abs(x - unit.x) + Math.abs(y - unit.y) };
}

// Enemy AI: score every reachable tile + attack, prefer kills, avoid ending in the flood.
export function planEnemyTurn(state, unit) {
  const heroes = state.units.filter((u) => u.alive && u.team === 'hero');
  const reach = reachableTiles(state, unit);
  let best = null;
  for (const node of reach.values()) {
    const ghost = { ...unit, x: node.x, y: node.y, movedTiles: node.path.length - 1 };
    let score = -node.cost * 0.1;
    if (floodsAtRoundEnd(state, node.x, node.y)) score -= 14;
    const terr = terrainAt(state, node.x, node.y);
    if (terr.defence) score += 2;
    if (terr.cover) score += 2;
    score += heightAt(state, node.x, node.y) * 0.7;
    let target = null;
    for (const hero of heroes) {
      if (!inRange(state, ghost, hero)) continue;
      const f = forecastAttack(state, ghost, hero);
      const value = f.dmg * (f.hit / 100) + (f.lethal ? 30 : 0) + (hero.maxHp - hero.hp) * 0.2;
      if (!target || value > target.value) target = { hero, value, forecast: f };
    }
    if (target) score += 20 + target.value;
    else {
      const nearest = Math.min(...heroes.map((h) => manhattan(node, h)));
      score -= nearest * 2.2;
      // Ranged enemies keep their distance instead of walking into melee.
      if (typeOf(unit).range[0] > 1 && nearest <= 1) score -= 8;
    }
    if (!best || score > best.score) best = { score, node, target: target ? target.hero : null };
  }
  return best;
}

// Initiative order for the turn strip: fastest first, heroes win ties, flood chip last.
export function turnOrder(state) {
  return state.units
    .filter((u) => u.alive)
    .sort((a, b) => typeOf(b).init - typeOf(a).init || (a.team === b.team ? a.id - b.id : a.team === 'hero' ? -1 : 1));
}
