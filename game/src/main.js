// main.js — game state, turn flow, input, enemy AI turns, sound, screenshot states.
// Terasering: Floodgate Tactics. Heroes and pests act in initiative order; at round
// end the open sluice floods its basin. Shove enemies in. Keep heroes on bunds.

import { COLS, MAPS, ROWS, UNIT_TYPES } from './data.js';
import {
  floodTiles, floodsAtRoundEnd, forecastAttack, inRange, manhattan, planEnemyTurn,
  pushDestination, rangeTiles, reachableTiles, terrainAt, turnOrder, typeOf, unitAt,
} from './engine.js';
import { VIEW, drawGame, tileCenter } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW.W;
canvas.height = VIEW.H;

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
let rngState = Number(params.get('seed') || 7) * 2654435761 >>> 0;
const rng = () => { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; };

let state = null;
let mapIndex = 0;
let busy = false;
let muted = false;
let userGestured = false;
let audio = null;

const ui = {
  active: null, inspect: null, hover: null, mode: 'move',
  reachable: null, rangeTiles: null, lineTiles: null, targetIds: new Set(),
  path: null, forecast: null, abilityText: '', hint: '',
  log: [], floaters: [], animPos: new Map(), banner: null,
  floodActive: false, buttons: [], time: 0, mapIndex: 0,
};

function log(line) {
  ui.log.push(line);
  if (ui.log.length > 30) ui.log.shift();
}
function floater(x, y, text, colour, size = 20, dy = 0) {
  const c = tileCenter(x, y);
  ui.floaters.push({ px: c.px, py: c.py - 30 + dy, text, colour, size, age: 0 });
}
function beep(freq, dur = 0.09, type = 'sine', gain = 0.05) {
  if (muted || shot || !userGestured) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + dur);
  } catch { /* sound is optional */ }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, shot ? 0 : ms));

function makeUnits(map) {
  let id = 0;
  const mk = ([type, x, y], team) => ({
    id: id++, type, team, x, y, hp: UNIT_TYPES[type].hp, maxHp: UNIT_TYPES[type].hp,
    alive: true, acted: false, cd: 0, rooted: false, movedTiles: 0,
  });
  return [...map.heroes.map((h) => mk(h, 'hero')), ...map.enemies.map((e) => mk(e, 'enemy'))];
}

function startMap(index) {
  mapIndex = index;
  ui.mapIndex = index;
  const map = MAPS[index];
  state = {
    mapName: map.name, objective: map.objective, openGate: map.openGate,
    terrain: map.terrain.map((r) => r.split('')),
    heights: map.heights.map((r) => r.split('').map(Number)),
    units: makeUnits(map), round: 1, gameOver: null, gameOverText: '',
    stats: { kills: 0, floodDamage: 0 },
  };
  ui.log = [];
  ui.floaters = [];
  ui.banner = null;
  ui.floodActive = false;
  log(`${map.name}. ${map.objective}`);
  log(`The ${map.openGate} sluice is open: the blue basin floods at round end.`);
  if (shot) setupShot(shot);
  else nextTurn();
  refreshButtons();
}

function refreshButtons() {
  const x = VIEW.panelX + 12, w = VIEW.panelW - 24;
  const active = ui.active;
  const ability = active && active.team === 'hero' ? typeOf(active).ability : null;
  const canAbility = ability && active.cd <= 0 && !busy && !state.gameOver &&
    (ui.mode === 'move' || ui.mode === 'action');
  ui.buttons = [
    {
      id: 'ability', x, y: 364, w, h: 44, primary: true, size: 16,
      label: ability ? `Q · ${ability.name}${active.cd > 0 ? ` (ready in ${active.cd})` : ''}` : 'Ability',
      disabled: !canAbility,
    },
    { id: 'wait', x, y: 416, w: 132, h: 36, label: 'Space · Wait', disabled: busy || !active || active.team !== 'hero' || !!state.gameOver },
    { id: 'map1', x: x + 140, y: 416, w: 62, h: 36, label: 'Map 1', disabled: mapIndex === 0 },
    { id: 'map2', x: x + 208, y: 416, w: 62, h: 36, label: 'Map 2', disabled: mapIndex === 1 },
    { id: 'map3', x: x + 276, y: 416, w: 62, h: 36, label: 'Map 3', disabled: mapIndex === 2 },
    { id: 'restart', x: x + 344, y: 416, w: 72, h: 36, label: 'Restart', disabled: false },
    { id: 'sound', x, y: 460, w: 132, h: 32, label: muted ? 'M · Sound off' : 'M · Sound on', disabled: false },
  ];
  ui.abilityText = ability ? ability.text : '';
  ui.hint = state.gameOver ? '' :
    busy ? 'Enemy turn…' :
    !active ? '' :
    active.team !== 'hero' ? `${typeOf(active).name} is acting…` :
    ui.mode === 'move' ? `${typeOf(active).name}: blue tile = move · red-ringed enemy = attack.` :
    ui.mode === 'action' ? `${typeOf(active).name}: attack a red-ringed enemy, Q, or Wait.` :
    ui.mode === 'ability' ? 'Choose a target in the red range (Esc to cancel).' :
    'Choose the stampede direction (Esc to cancel).';
}

function setActiveOverlays() {
  const u = ui.active;
  ui.reachable = null; ui.rangeTiles = null; ui.lineTiles = null;
  ui.targetIds = new Set(); ui.path = null;
  if (!u || u.team !== 'hero' || state.gameOver) return;
  if (ui.mode === 'move') ui.reachable = reachableTiles(state, u);
  const range = ui.mode === 'ability' ? typeOf(u).ability.range : typeOf(u).range;
  if (range) {
    ui.rangeTiles = rangeTiles(state, u, range);
    for (const e of state.units) {
      if (e.alive && e.team === 'enemy' && inRange(state, u, e, range)) ui.targetIds.add(e.id);
    }
  }
}

async function animateMove(unit, path) {
  for (let i = 1; i < path.length; i++) {
    const from = tileCenter(path[i - 1].x, path[i - 1].y);
    const to = tileCenter(path[i].x, path[i].y);
    const steps = shot ? 1 : 7;
    for (let s = 1; s <= steps; s++) {
      ui.animPos.set(unit.id, {
        px: from.px + (to.px - from.px) * s / steps,
        py: from.py + (to.py - from.py) * s / steps - Math.sin(s / steps * Math.PI) * 6,
      });
      await sleep(16);
    }
    beep(220 + i * 30, 0.04, 'triangle', 0.02);
  }
  unit.x = path[path.length - 1].x;
  unit.y = path[path.length - 1].y;
  unit.movedTiles = path.length - 1;
  ui.animPos.delete(unit.id);
}

async function animateLunge(unit, target) {
  const from = tileCenter(unit.x, unit.y);
  const to = tileCenter(target.x, target.y);
  const dx = (to.px - from.px) * 0.35, dy = (to.py - from.py) * 0.35;
  ui.animPos.set(unit.id, { px: from.px + dx, py: from.py + dy });
  await sleep(130);
  ui.animPos.delete(unit.id);
}

function checkEnd() {
  if (state.gameOver) return true;
  const heroes = state.units.some((u) => u.alive && u.team === 'hero');
  const enemies = state.units.some((u) => u.alive && u.team === 'enemy');
  if (!enemies) {
    state.gameOver = 'win';
    state.gameOverText = mapIndex < 2 ? 'The paddies are safe — for now. The next terrace awaits.' : 'The Old Buffalo is driven off. Every terrace is safe.';
    beep(660, 0.15); setTimeout(() => beep(880, 0.2), 140);
  } else if (!heroes) {
    state.gameOver = 'lose';
    state.gameOverText = 'Every hero is down. Rework the flood plan and try again.';
    beep(180, 0.3, 'sawtooth', 0.04);
  }
  if (state.gameOver) { ui.reachable = null; ui.rangeTiles = null; ui.targetIds = new Set(); }
  refreshButtons();
  return !!state.gameOver;
}

function damage(unit, amount, source) {
  unit.hp -= amount;
  if (unit.hp <= 0 && unit.alive) {
    unit.alive = false;
    unit.hp = 0;
    floater(unit.x, unit.y, 'DRIVEN OFF!', '#f5d67b', 17);
    log(`${typeOf(unit).name} is driven off the terraces.`);
    if (unit.team === 'enemy') state.stats.kills++;
    beep(140, 0.2, 'square', 0.04);
  }
  return source;
}

async function resolveAttack(attacker, defender, opts = {}) {
  const f = forecastAttack(state, attacker, defender, opts);
  await animateLunge(attacker, defender);
  const roll = rng() * 100;
  if (roll <= f.hit) {
    damage(defender, f.dmg);
    floater(defender.x, defender.y, `-${f.dmg}`, defender.team === 'enemy' ? '#ffd166' : '#ff8a7a', 24);
    log(`${typeOf(attacker).name} hits ${typeOf(defender).name} for ${f.dmg} (${f.hit}% forecast).`);
    beep(defender.team === 'enemy' ? 520 : 300, 0.1, 'triangle', 0.06);
    const push = opts.push ?? typeOf(attacker).pushOnHit ?? 0;
    if (push && defender.alive) {
      const dx = Math.sign(defender.x - attacker.x), dy = Math.sign(defender.y - attacker.y);
      const dest = pushDestination(state, defender, dx, dy, push);
      if (dest.moved) {
        await animateMove(defender, [{ x: defender.x, y: defender.y }, { x: dest.x, y: dest.y }]);
        log(`${typeOf(defender).name} is shoved ${dest.moved} tile${dest.moved > 1 ? 's' : ''}${floodsAtRoundEnd(state, dest.x, dest.y) ? ' — into the flood basin!' : '.'}`);
      }
      if (dest.slammed && defender.alive) {
        damage(defender, 2);
        floater(defender.x, defender.y, 'SLAM -2', '#ffb35c', 16);
        log(`${typeOf(defender).name} slams into an obstacle: +2 dmg.`);
      }
    }
    if (opts.root && defender.alive) {
      defender.rooted = true;
      floater(defender.x, defender.y, 'PINNED', '#ffd1e8', 16);
      log(`${typeOf(defender).name} is pinned and cannot move next turn.`);
    }
  } else {
    const why = f.notes.find((n) => n.includes('cover')) ? 'MISS — banana grove cover!' :
      f.notes.find((n) => n.includes('Uphill')) ? 'MISS — uphill shot!' : 'MISS!';
    floater(defender.x, defender.y, why, '#ffffff', 17);
    log(`${typeOf(attacker).name} misses ${typeOf(defender).name} (${f.hit}% forecast).`);
    beep(200, 0.12, 'sine', 0.04);
  }
  await sleep(220);
}

async function endUnitTurn(unit) {
  unit.acted = true;
  if (unit.rooted) unit.rooted = false;
  ui.forecast = null;
  if (checkEnd()) return;
  await nextTurn();
}

async function nextTurn() {
  if (checkEnd()) return;
  const next = turnOrder(state).find((u) => !u.acted);
  if (!next) { await floodPhase(); return; }
  ui.active = next;
  ui.inspect = next;
  ui.mode = 'move';
  next.movedTiles = 0;
  setActiveOverlays();
  refreshButtons();
  if (next.team === 'enemy') {
    busy = true;
    refreshButtons();
    await sleep(420);
    await enemyTurn(next);
    busy = false;
    await endUnitTurn(next);
  } else {
    log(`${typeOf(next).name}'s turn.`);
    beep(440, 0.06, 'sine', 0.03);
    refreshButtons();
  }
}

async function enemyTurn(unit) {
  if (!unit.alive || state.gameOver) return;
  const plan = planEnemyTurn(state, unit);
  if (plan && plan.node.path.length > 1) {
    await animateMove(unit, plan.node.path);
  } else {
    unit.movedTiles = 0;
  }
  const target = plan && plan.target && plan.target.alive && inRange(state, unit, plan.target)
    ? plan.target
    : state.units.filter((u) => u.alive && u.team === 'hero' && inRange(state, unit, u))
        .sort((a, b) => a.hp - b.hp)[0];
  if (target) await resolveAttack(unit, target);
  else log(`${typeOf(unit).name} repositions${floodsAtRoundEnd(state, unit.x, unit.y) ? ' — and is standing in the flood!' : '.'}`);
}

async function floodPhase() {
  busy = true;
  ui.active = null;
  ui.reachable = null; ui.rangeTiles = null; ui.targetIds = new Set();
  const gate = state.openGate;
  ui.banner = { title: `≈ THE ${gate.toUpperCase()} BASIN FLOODS ≈`, sub: 'Everything standing in the blue takes 4 dmg and is swept downstream.' };
  ui.floodActive = true;
  beep(160, 0.5, 'sine', 0.07);
  refreshButtons();
  await sleep(1000);
  const dx = gate === 'west' ? 1 : -1;
  const victims = state.units.filter((u) => u.alive && floodsAtRoundEnd(state, u.x, u.y));
  for (const u of victims) {
    damage(u, 4);
    if (u.team === 'enemy') state.stats.floodDamage += 4;
    floater(u.x, u.y, 'FLOOD -4', '#bfe9ff', 22);
    log(`Floodwater hits ${typeOf(u).name} for 4.`);
    if (u.alive) {
      const dest = pushDestination(state, u, dx, 0, 1);
      if (dest.moved) await animateMove(u, [{ x: u.x, y: u.y }, { x: dest.x, y: dest.y }]);
      if (dest.slammed && u.alive) { damage(u, 2); floater(u.x, u.y, 'SLAM -2', '#ffb35c', 15); }
    }
  }
  if (!victims.length) log('The flood rushes through an empty basin. Nobody drowns.');
  await sleep(700);
  ui.banner = null;
  ui.floodActive = false;
  busy = false;
  if (checkEnd()) return;
  state.round++;
  for (const u of state.units) {
    u.acted = false;
    if (u.cd > 0) u.cd--;
  }
  log(`Round ${state.round}. The ${state.openGate} basin will flood at round end.`);
  await nextTurn();
}

async function heroAttack(defender, opts = {}) {
  busy = true;
  refreshButtons();
  await resolveAttack(ui.active, defender, opts);
  busy = false;
  await endUnitTurn(ui.active);
}

async function useAbility() {
  const u = ui.active;
  if (!u || u.team !== 'hero' || u.cd > 0 || busy || state.gameOver) return;
  const ability = typeOf(u).ability;
  if (ability.instant && u.type === 'irrigator') {
    busy = true;
    state.openGate = state.openGate === 'west' ? 'east' : 'west';
    u.cd = ability.cooldown;
    ui.banner = { title: `SLUICE SWAPPED — ${state.openGate.toUpperCase()} GATE OPEN`, sub: `Now the ${state.openGate} basin floods at round end.` };
    log(`Irrigator cranks the sluice wheel: the ${state.openGate} basin floods next.`);
    beep(340, 0.15, 'triangle', 0.06);
    refreshButtons();
    await sleep(900);
    ui.banner = null;
    busy = false;
    await endUnitTurn(u);
    return;
  }
  if (ability.instant && u.type === 'scarecrow') {
    busy = true;
    u.cd = ability.cooldown;
    floater(u.x, u.y, 'STRAW BURST!', '#f5d67b', 20);
    for (const e of state.units.filter((e) => e.alive && e.team === 'enemy' && manhattan(u, e) === 1)) {
      damage(e, ability.dmg);
      floater(e.x, e.y, `-${ability.dmg}`, '#ffd166', 20);
    }
    log('Scarecrow bursts: every adjacent pest takes 3.');
    beep(280, 0.18, 'square', 0.05);
    await sleep(500);
    busy = false;
    await endUnitTurn(u);
    return;
  }
  ui.mode = ability.line ? 'ability-line' : 'ability';
  setActiveOverlays();
  if (ability.line) ui.rangeTiles = null;
  refreshButtons();
}

async function stampede(dx, dy) {
  const u = ui.active;
  const ability = typeOf(u).ability;
  busy = true;
  u.cd = ability.cooldown;
  const tiles = [];
  for (let i = 1; i <= ability.line; i++) tiles.push({ x: u.x + dx * i, y: u.y + dy * i });
  ui.lineTiles = tiles.filter((t) => t.x >= 0 && t.y >= 0 && t.x < COLS && t.y < ROWS);
  floater(u.x, u.y, 'DUCK STAMPEDE!', '#ffffff', 20);
  beep(700, 0.12, 'square', 0.04);
  await sleep(450);
  const victims = tiles.map((t) => unitAt(state, t.x, t.y)).filter((e) => e && e.team === 'enemy');
  for (const e of victims) {
    damage(e, ability.dmg);
    floater(e.x, e.y, `-${ability.dmg}`, '#ffd166', 20);
    if (e.alive) {
      const dest = pushDestination(state, e, dx, dy, ability.push);
      if (dest.moved) await animateMove(e, [{ x: e.x, y: e.y }, { x: dest.x, y: dest.y }]);
    }
  }
  log(victims.length ? `The duck stampede tramples ${victims.length} pest${victims.length > 1 ? 's' : ''}.` : 'The ducks charge through empty paddy.');
  ui.lineTiles = null;
  busy = false;
  await endUnitTurn(u);
}

async function boardClick(x, y) {
  if (busy || state.gameOver) return;
  const u = ui.active;
  const clicked = unitAt(state, x, y);
  if (clicked) ui.inspect = clicked;
  if (!u || u.team !== 'hero') { refreshButtons(); return; }
  if (ui.mode === 'ability-line') {
    const dx = Math.sign(x - u.x), dy = Math.sign(y - u.y);
    if ((dx === 0) === (dy === 0)) return;
    await stampede(dx, dy);
    return;
  }
  if (ui.mode === 'ability') {
    if (clicked && clicked.team === 'enemy' && ui.targetIds.has(clicked.id)) {
      const ability = typeOf(u).ability;
      u.cd = ability.cooldown;
      await heroAttack(clicked, { dmg: ability.dmg, push: ability.push || 0, root: !!ability.root });
    }
    return;
  }
  if (clicked && clicked.team === 'enemy' && ui.targetIds.has(clicked.id)) {
    await heroAttack(clicked);
    return;
  }
  if (ui.mode === 'move' && ui.reachable && ui.reachable.has(x + ',' + y)) {
    const node = ui.reachable.get(x + ',' + y);
    if (node.path.length > 1) {
      busy = true;
      refreshButtons();
      await animateMove(u, node.path);
      busy = false;
    }
    ui.mode = 'action';
    setActiveOverlays();
    refreshButtons();
    return;
  }
  refreshButtons();
}

function boardHover(x, y) {
  ui.hover = { x, y };
  ui.path = null;
  ui.forecast = null;
  const u = ui.active;
  const hovered = unitAt(state, x, y);
  if (hovered) ui.inspect = hovered;
  else if (u) ui.inspect = u;
  if (u && u.team === 'hero' && !busy) {
    if (ui.mode === 'move' && ui.reachable && ui.reachable.has(x + ',' + y)) {
      ui.path = ui.reachable.get(x + ',' + y).path;
    }
    if (ui.mode === 'ability-line') {
      const dx = Math.sign(x - u.x), dy = Math.sign(y - u.y);
      if ((dx === 0) !== (dy === 0)) {
        ui.lineTiles = [1, 2, 3].map((i) => ({ x: u.x + dx * i, y: u.y + dy * i }))
          .filter((t) => t.x >= 0 && t.y >= 0 && t.x < COLS && t.y < ROWS);
      }
    }
    if (hovered && hovered.team === 'enemy' && ui.targetIds.has(hovered.id)) {
      const opts = ui.mode === 'ability'
        ? { dmg: typeOf(u).ability.dmg, push: typeOf(u).ability.push || 0, root: !!typeOf(u).ability.root }
        : {};
      ui.forecast = { attacker: u, defender: hovered, f: forecastAttack(state, u, hovered, opts) };
    }
  }
}

function pointerTile(event) {
  const rect = canvas.getBoundingClientRect();
  const px = (event.clientX - rect.left) * VIEW.W / rect.width;
  const py = (event.clientY - rect.top) * VIEW.H / rect.height;
  return { px, py };
}

canvas.addEventListener('pointermove', (event) => {
  const { px, py } = pointerTile(event);
  const x = Math.floor((px - VIEW.boardX) / VIEW.tile);
  const y = Math.floor((py - VIEW.boardY) / VIEW.tile);
  if (x >= 0 && y >= 0 && x < COLS && y < ROWS) boardHover(x, y);
  else { ui.hover = null; ui.path = null; }
});
canvas.addEventListener('pointerdown', (event) => {
  userGestured = true;
  const { px, py } = pointerTile(event);
  const button = ui.buttons.find((b) => !b.disabled && px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
  if (button) { pressButton(button.id); return; }
  const x = Math.floor((px - VIEW.boardX) / VIEW.tile);
  const y = Math.floor((py - VIEW.boardY) / VIEW.tile);
  if (x >= 0 && y >= 0 && x < COLS && y < ROWS) boardClick(x, y);
});

function pressButton(id) {
  if (id === 'ability') useAbility();
  else if (id === 'wait' && ui.active && ui.active.team === 'hero' && !busy) {
    log(`${typeOf(ui.active).name} waits.`);
    endUnitTurn(ui.active);
  } else if (id === 'map1') startMap(0);
  else if (id === 'map2') startMap(1);
  else if (id === 'map3') startMap(2);
  else if (id === 'restart') startMap(mapIndex);
  else if (id === 'sound') { muted = !muted; refreshButtons(); }
}

document.addEventListener('keydown', (event) => {
  userGestured = true;
  const k = event.key.toLowerCase();
  const cursor = ui.hover || { x: ui.active ? ui.active.x : 0, y: ui.active ? ui.active.y : 0 };
  if (k === 'arrowleft' || k === 'a') boardHover(Math.max(0, cursor.x - 1), cursor.y);
  else if (k === 'arrowright' || k === 'd') boardHover(Math.min(COLS - 1, cursor.x + 1), cursor.y);
  else if (k === 'arrowup' || k === 'w') boardHover(cursor.x, Math.max(0, cursor.y - 1));
  else if (k === 'arrowdown' || k === 's') boardHover(cursor.x, Math.min(ROWS - 1, cursor.y + 1));
  else if (k === 'enter') {
    if (state.gameOver === 'win' && mapIndex < 2) startMap(mapIndex + 1);
    else boardClick(cursor.x, cursor.y);
  }
  else if (k === 'q') useAbility();
  else if (k === ' ') { event.preventDefault(); pressButton('wait'); }
  else if (k === 'escape') { ui.mode = ui.active && ui.active.movedTiles ? 'action' : 'move'; ui.lineTiles = null; setActiveOverlays(); refreshButtons(); }
  else if (k === 'tab') {
    event.preventDefault();
    const heroes = state.units.filter((u) => u.alive && u.team === 'hero');
    const i = heroes.findIndex((u) => ui.inspect && u.id === ui.inspect.id);
    ui.inspect = heroes[(i + 1) % heroes.length];
  }
  else if (k === '1') startMap(0);
  else if (k === '2') startMap(1);
  else if (k === '3') startMap(2);
  else if (k === 'r') startMap(mapIndex);
  else if (k === 'm') { muted = !muted; refreshButtons(); }
});

// Deterministic screenshot states: the same rendering and rules, posed mid-battle.
function setupShot(name) {
  const place = (type, x, y, hp, acted = false) => {
    const u = state.units.find((v) => v.type === type && v.alive && !v.placed);
    u.x = x; u.y = y; if (hp) u.hp = hp; u.acted = acted; u.placed = true;
    return u;
  };
  if (name === 'cover') {
    state.round = 3;
    const kite = place('kite', 2, 2);
    place('herder', 3, 4, 11, true);
    place('farmer', 4, 6, 15, true);
    place('irrigator', 2, 7);
    const heron = place('heron', 6, 2, 8);
    place('boar', 7, 4, 12);
    place('rat', 8, 3);
    place('monkey', 9, 6, 9);
    place('boar', 8, 7, 16);
    ui.active = kite; ui.inspect = kite; ui.mode = 'move';
    setActiveOverlays();
    boardHover(heron.x, heron.y);
    log('Round 3. Kite Flyer holds the high terrace — the heron is standing in the flood basin.');
    log('Forecast: high ground, long range, and 4 flood damage at round end.');
  } else if (name === 'play') {
    state.round = 2;
    const herder = place('herder', 4, 4, 14);
    place('kite', 2, 1, 12, true);
    place('farmer', 3, 6, 18);
    place('irrigator', 2, 7, 10);
    place('boar', 6, 4, 13);
    place('rat', 7, 4, 8);
    place('heron', 9, 2, 11);
    place('monkey', 9, 6, 12);
    place('boar', 8, 7, 9);
    ui.active = herder; ui.inspect = herder; ui.mode = 'ability-line';
    ui.lineTiles = [{ x: 5, y: 4 }, { x: 6, y: 4 }, { x: 7, y: 4 }];
    log('Duck Herder lines up the stampede: boar and rat in one row, flood basin behind them.');
    log('One ability pushes both pests deeper into the water.');
  } else if (name === 'flood') {
    // Rebuild on map 2 so both basins show; east gate open and flooding.
    mapIndex = 1; ui.mapIndex = 1;
    const map = MAPS[1];
    state.mapName = map.name; state.objective = map.objective; state.openGate = 'east';
    state.terrain = map.terrain.map((r) => r.split(''));
    state.heights = map.heights.map((r) => r.split('').map(Number));
    state.units = makeUnits(map);
    state.round = 4;
    const irrigator = place('irrigator', 2, 4, 13, true);
    place('kite', 1, 2, 9, true);
    place('farmer', 2, 6, 14, true);
    place('herder', 1, 6, 11, true);
    place('boar', 8, 4, 10, true);
    place('monkey', 9, 3, 8, true);
    place('rat', 9, 6, 5, true);
    place('heron', 10, 1, 11, true);
    place('boar', 7, 7, 16, true);
    place('rat', 5, 1, 8, true);
    place('monkey', 5, 7, 12, true);
    ui.active = irrigator; ui.inspect = irrigator;
    ui.floodActive = true;
    ui.banner = { title: '≈ THE EAST BASIN FLOODS ≈', sub: 'The Irrigator swapped the sluice — the pests drown, the heroes stay dry.' };
    floater(8, 4, 'FLOOD -4', '#bfe9ff', 24, 34);
    floater(9, 6, 'FLOOD -4', '#bfe9ff', 22, 10);
    log('Irrigator cranks the sluice wheel: the east basin floods next.');
    log('Floodwater hits Wild Boar, Macaque and Paddy Rat for 4 each.');
  } else if (name === 'end') {
    mapIndex = 2; ui.mapIndex = 2;
    const map = MAPS[2];
    state.mapName = map.name; state.objective = map.objective; state.openGate = 'west';
    state.terrain = map.terrain.map((r) => r.split(''));
    state.heights = map.heights.map((r) => r.split('').map(Number));
    state.units = makeUnits(map);
    state.round = 6;
    place('kite', 8, 2, 9, true);
    place('farmer', 6, 4, 11, true);
    place('scarecrow', 5, 4, 17, true);
    place('herder', 7, 6, 8, true);
    const irrigator = place('irrigator', 9, 7, 13, true);
    for (const e of state.units.filter((u) => u.team === 'enemy')) { e.alive = false; e.hp = 0; }
    state.stats = { kills: 8, floodDamage: 20 };
    state.gameOver = 'win';
    state.gameOverText = 'The Old Buffalo is driven off. Every terrace is safe.';
    ui.active = irrigator; ui.inspect = irrigator;
    log('The Old Buffalo is driven off the terraces.');
    log('Flood damage dealt this map: 20. The sluice did half the work.');
  }
  refreshButtons();
}

let last = performance.now();
function frame(now) {
  ui.time = now;
  const dt = now - last;
  last = now;
  if (!shot) {
    for (const f of ui.floaters) f.age += dt;
    ui.floaters = ui.floaters.filter((f) => f.age < 1400);
  }
  drawGame(ctx, state, ui);
  requestAnimationFrame(frame);
}

startMap(shot === 'flood' ? 1 : shot === 'end' ? 2 : 0);
requestAnimationFrame(frame);
