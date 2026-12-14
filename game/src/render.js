// render.js — all canvas drawing: terraces, flood preview, unit silhouettes, HUD.
// Layout: header, turn-order strip, 12x9 board (64px tiles), right panel, log strip.

import { COLS, ROWS, UNIT_TYPES } from './data.js';
import { floodsAtRoundEnd, heightAt, terrainAt, turnOrder, typeOf } from './engine.js';

export const VIEW = { W: 1280, H: 800, boardX: 24, boardY: 132, tile: 64, panelX: 816, panelW: 440 };
export const tileCenter = (x, y) => ({
  px: VIEW.boardX + x * VIEW.tile + VIEW.tile / 2,
  py: VIEW.boardY + y * VIEW.tile + VIEW.tile / 2,
});

const HEIGHT_COLOURS = ['#9cc184', '#74b45c', '#4f9a44', '#33763c'];
const INK = '#12241a';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function text(ctx, s, x, y, size, colour, align = 'left', weight = '700') {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}
function wrap(ctx, s, x, y, maxW, size, colour, lineH = size + 5, weight = '500') {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  const words = s.split(' ');
  let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) {
      text(ctx, line.trim(), x, yy, size, colour, 'left', weight);
      line = ''; yy += lineH;
    }
    line += w + ' ';
  }
  if (line.trim()) text(ctx, line.trim(), x, yy, size, colour, 'left', weight);
  return yy + lineH;
}
const seedRand = (x, y, n) => {
  let v = Math.sin(x * 127.1 + y * 311.7 + n * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

export function drawGame(ctx, state, ui) {
  const { W, H } = VIEW;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#1d3a2a');
  grad.addColorStop(1, '#10231a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  drawHeader(ctx, state, ui);
  drawTurnStrip(ctx, state, ui);
  drawBoard(ctx, state, ui);
  drawPanel(ctx, state, ui);
  drawLog(ctx, state, ui);
  if (ui.banner) drawBanner(ctx, ui.banner);
  if (state.gameOver) drawGameOver(ctx, state, ui);
  for (const f of ui.floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1400);
    ctx.font = `900 ${f.size || 20}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(8,24,16,0.9)'; ctx.lineWidth = 5;
    ctx.strokeText(f.text, f.px, f.py - f.age / 28);
    text(ctx, f.text, f.px, f.py - f.age / 28, f.size || 20, f.colour, 'center', '900');
    ctx.globalAlpha = 1;
  }
}

function drawHeader(ctx, state, ui) {
  text(ctx, 'TERASERING', 24, 28, 30, '#f5d67b', 'left', '900');
  text(ctx, 'Floodgate Tactics', 252, 30, 19, '#cfe8c8', 'left', '600');
  text(ctx, state.mapName, 24, 52, 14, '#9fc7a4');
  const gate = state.openGate.toUpperCase();
  rr(ctx, 560, 8, 460, 44, 10);
  ctx.fillStyle = '#14486b';
  ctx.fill();
  ctx.strokeStyle = '#5ec8e8';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, `≈ ${gate} SLUICE OPEN — ${state.openGate} basin floods at round end`, 790, 30, 16, '#dff4ff', 'center', '800');
  text(ctx, `Round ${state.round}`, 1256, 30, 20, '#f5d67b', 'right', '900');
}

function drawTurnStrip(ctx, state, ui) {
  text(ctx, 'TURN ORDER', 24, 76, 12, '#9fc7a4', 'left', '800');
  const order = turnOrder(state);
  const chipW = Math.min(86, (VIEW.W - 150) / (order.length + 1));
  order.forEach((u, i) => {
    const x = 24 + i * (chipW + 4), y = 88, h = 38;
    const active = ui.active && u.id === ui.active.id;
    rr(ctx, x, y, chipW, h, 8);
    ctx.fillStyle = active ? '#f5d67b' : u.acted ? '#26382c' : u.team === 'hero' ? '#274d63' : '#5e2f2f';
    ctx.fill();
    if (active) { ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 3; ctx.stroke(); }
    const ink = active ? INK : u.acted ? '#7d9484' : '#ffffff';
    drawUnitShape(ctx, u.type, x + 15, y + 19, 0.42, u.team);
    text(ctx, typeOf(u).name.split(' ').pop(), x + 30, y + 13, 11, ink, 'left', '800');
    text(ctx, `${u.hp}/${u.maxHp} HP${u.rooted ? ' · pinned' : ''}`, x + 30, y + 28, 10, ink, 'left', '600');
    if (active) text(ctx, '▼ NOW', x + chipW / 2, y - 7, 11, '#f5d67b', 'center', '900');
  });
  const fx = 24 + order.length * (chipW + 4);
  rr(ctx, fx, 88, chipW + 26, 38, 8);
  ctx.fillStyle = '#14486b';
  ctx.fill();
  ctx.strokeStyle = '#5ec8e8';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, '≈ FLOOD', fx + (chipW + 26) / 2, 101, 13, '#dff4ff', 'center', '900');
  text(ctx, 'round end', fx + (chipW + 26) / 2, 117, 10, '#9fd4ee', 'center', '600');
}

function drawBoard(ctx, state, ui) {
  const { boardX, boardY, tile } = VIEW;
  rr(ctx, boardX - 6, boardY - 6, COLS * tile + 12, ROWS * tile + 12, 12);
  ctx.fillStyle = '#0b1a12';
  ctx.fill();
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(ctx, state, ui, x, y);
  drawOverlays(ctx, state, ui);
  const units = state.units.filter((u) => u.alive).sort((a, b) => a.y - b.y);
  for (const u of units) drawUnit(ctx, state, ui, u);
  if (ui.hover && ui.hover.x >= 0) {
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 3;
    ctx.strokeRect(boardX + ui.hover.x * tile + 2, boardY + ui.hover.y * tile + 2, tile - 4, tile - 4);
  }
}

function drawTile(ctx, state, ui, x, y) {
  const { boardX, boardY, tile } = VIEW;
  const px = boardX + x * tile, py = boardY + y * tile;
  const h = heightAt(state, x, y);
  const terr = terrainAt(state, x, y);
  ctx.fillStyle = HEIGHT_COLOURS[h];
  ctx.fillRect(px, py, tile, tile);
  // Rice sprouts, deterministic per tile.
  ctx.strokeStyle = 'rgba(20,70,30,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const sx = px + 10 + seedRand(x, y, i) * 44;
    const sy = py + 14 + seedRand(y, x, i + 9) * 38;
    ctx.beginPath();
    ctx.moveTo(sx, sy + 6); ctx.lineTo(sx - 3, sy - 4);
    ctx.moveTo(sx, sy + 6); ctx.lineTo(sx + 3, sy - 5);
    ctx.stroke();
  }
  // Terrace lip where this tile drops to a lower neighbour.
  ctx.fillStyle = 'rgba(60,40,18,0.55)';
  if (y + 1 < ROWS && heightAt(state, x, y + 1) < h) ctx.fillRect(px, py + tile - 5, tile, 5);
  if (x + 1 < COLS && heightAt(state, x + 1, y) < h) ctx.fillRect(px + tile - 5, py, 5, tile);
  ctx.strokeStyle = 'rgba(18,36,26,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, tile - 1, tile - 1);
  // Height pips, top-left.
  for (let i = 0; i <= h; i++) {
    ctx.fillStyle = 'rgba(255,255,240,0.85)';
    ctx.fillRect(px + 4 + i * 7, py + 4, 5, 5);
  }
  if (terr.basin || terr.gate) drawBasin(ctx, state, ui, x, y, px, py);
  if (state.terrain[y][x] === 'b' || state.terrain[y][x] === 'B') {
    ctx.fillStyle = '#d9b878';
    rr(ctx, px + 4, py + tile - 16, tile - 8, 10, 5); ctx.fill();
    ctx.fillStyle = '#b28c4a';
    rr(ctx, px + 4, py + tile - 16, tile - 8, 4, 2); ctx.fill();
    text(ctx, 'BUND', px + tile / 2, py + 14, 9, 'rgba(70,50,15,0.9)', 'center', '900');
  }
  if (state.terrain[y][x] === 'm') {
    ctx.fillStyle = 'rgba(101,67,33,0.75)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(px + 16 + seedRand(x, y, i + 20) * 32, py + 20 + seedRand(y, x, i + 30) * 26, 12, 6, 0, 0, 7);
      ctx.fill();
    }
    text(ctx, 'MUD', px + tile / 2, py + 14, 9, 'rgba(60,38,15,0.95)', 'center', '900');
  }
  if (state.terrain[y][x] === 'g') {
    ctx.fillStyle = '#5d4426';
    ctx.fillRect(px + tile / 2 - 3, py + 30, 6, 22);
    for (const [ox, oy, r] of [[-14, 22, 15], [14, 22, 15], [0, 12, 17]]) {
      ctx.fillStyle = '#1f6b35';
      ctx.beginPath(); ctx.arc(px + tile / 2 + ox, py + oy, r, 0, 7); ctx.fill();
      ctx.fillStyle = '#2e8b47';
      ctx.beginPath(); ctx.arc(px + tile / 2 + ox - 4, py + oy - 4, r * 0.6, 0, 7); ctx.fill();
    }
    text(ctx, 'COVER', px + tile / 2, py + tile - 9, 9, '#eaffea', 'center', '900');
  }
  if (state.terrain[y][x] === 'h') {
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(px + 12, py + 30, 40, 26);
    ctx.fillStyle = '#b5502e';
    ctx.beginPath();
    ctx.moveTo(px + 6, py + 32); ctx.lineTo(px + 32, py + 10); ctx.lineTo(px + 58, py + 32);
    ctx.closePath(); ctx.fill();
  }
  if (state.terrain[y][x] === 'w') {
    ctx.fillStyle = '#2e7fb8';
    ctx.fillRect(px, py, tile, tile);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(px + 14 + i * 18, py + 32, 8, 0.2, 2.6);
      ctx.stroke();
    }
  }
}

function drawBasin(ctx, state, ui, x, y, px, py) {
  const { tile } = VIEW;
  const terr = terrainAt(state, x, y);
  if (terr.gate) {
    const open = state.openGate === terr.gate;
    ctx.fillStyle = '#6e4a22';
    ctx.fillRect(px + 8, py + 8, 8, 48);
    ctx.fillRect(px + tile - 16, py + 8, 8, 48);
    ctx.fillStyle = open ? '#2e7fb8' : '#8a7a5c';
    ctx.fillRect(px + 16, py + (open ? 38 : 16), tile - 32, 12);
    ctx.strokeStyle = '#f5d67b';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px + tile / 2, py + 24, 10, 0, 7); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px + tile / 2 - 10, py + 24); ctx.lineTo(px + tile / 2 + 10, py + 24);
    ctx.moveTo(px + tile / 2, py + 14); ctx.lineTo(px + tile / 2, py + 34);
    ctx.stroke();
    text(ctx, open ? 'OPEN' : 'SHUT', px + tile / 2, py + tile - 8, 10, open ? '#dff4ff' : '#3a2c14', 'center', '900');
    return;
  }
  const flooding = floodsAtRoundEnd(state, x, y);
  const wave = Math.sin(ui.time / 450 + x * 0.9 + y * 0.6) * 3;
  ctx.fillStyle = flooding ? 'rgba(38,130,200,0.52)' : 'rgba(90,160,190,0.22)';
  ctx.fillRect(px, py, tile, tile);
  ctx.strokeStyle = flooding ? 'rgba(220,245,255,0.95)' : 'rgba(200,230,240,0.45)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    for (let s = 0; s <= 4; s++) {
      const wx = px + 6 + s * 13;
      const wy = py + 24 + i * 18 + Math.sin(s * 1.6 + ui.time / 300 + x) * 3 + wave * 0.3;
      if (s === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
  }
  if (flooding) {
    ctx.strokeStyle = '#bfe9ff';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 2, py + 2, tile - 4, tile - 4);
    ctx.setLineDash([]);
    if ((x + y) % 3 === 0) text(ctx, 'FLOOD', px + tile / 2, py + 13, 10, '#ffffff', 'center', '900');
  }
  if (ui.floodActive && flooding) {
    ctx.fillStyle = 'rgba(20,90,170,0.45)';
    ctx.fillRect(px, py + 10 + wave, tile, tile - 10);
  }
}

function drawOverlays(ctx, state, ui) {
  const { boardX, boardY, tile } = VIEW;
  if (ui.rangeTiles) {
    for (const t of ui.rangeTiles) {
      const px = boardX + t.x * tile, py = boardY + t.y * tile;
      ctx.fillStyle = 'rgba(255,70,60,0.10)';
      ctx.fillRect(px + 3, py + 3, tile - 6, tile - 6);
      ctx.strokeStyle = 'rgba(255,60,50,0.9)';
      ctx.lineWidth = 3;
      const c = 13;
      ctx.beginPath();
      ctx.moveTo(px + 3, py + 3 + c); ctx.lineTo(px + 3, py + 3); ctx.lineTo(px + 3 + c, py + 3);
      ctx.moveTo(px + tile - 3 - c, py + 3); ctx.lineTo(px + tile - 3, py + 3); ctx.lineTo(px + tile - 3, py + 3 + c);
      ctx.moveTo(px + tile - 3, py + tile - 3 - c); ctx.lineTo(px + tile - 3, py + tile - 3); ctx.lineTo(px + tile - 3 - c, py + tile - 3);
      ctx.moveTo(px + 3 + c, py + tile - 3); ctx.lineTo(px + 3, py + tile - 3); ctx.lineTo(px + 3, py + tile - 3 - c);
      ctx.stroke();
    }
  }
  if (ui.reachable) {
    for (const node of ui.reachable.values()) {
      if (ui.active && node.x === ui.active.x && node.y === ui.active.y) continue;
      const px = boardX + node.x * tile, py = boardY + node.y * tile;
      ctx.fillStyle = 'rgba(80,170,255,0.30)';
      rr(ctx, px + 6, py + 6, tile - 12, tile - 12, 9); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(px + tile / 2, py + tile / 2, 3.5, 0, 7); ctx.fill();
    }
  }
  if (ui.lineTiles) {
    for (const t of ui.lineTiles) {
      const px = boardX + t.x * tile, py = boardY + t.y * tile;
      ctx.fillStyle = 'rgba(255,210,60,0.5)';
      rr(ctx, px + 3, py + 3, tile - 6, tile - 6, 9); ctx.fill();
      text(ctx, 'DUCKS →', px + tile / 2, py + 14, 10, '#5c4300', 'center', '900');
    }
  }
  if (ui.path && ui.path.length > 1) {
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 5;
    ctx.setLineDash([2, 10]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ui.path.forEach((p, i) => {
      const c = tileCenter(p.x, p.y);
      if (i === 0) ctx.moveTo(c.px, c.py); else ctx.lineTo(c.px, c.py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawUnit(ctx, state, ui, u) {
  const anim = ui.animPos.get(u.id);
  const c = anim || tileCenter(u.x, u.y);
  const t = typeOf(u);
  const active = ui.active && ui.active.id === u.id;
  const targetable = ui.targetIds && ui.targetIds.has(u.id);
  // Shadow + team ring.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(c.px, c.py + 20, 20, 7, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = active ? '#ffe27a' : u.team === 'hero' ? '#57b6ff' : '#ff5a4e';
  ctx.lineWidth = active ? 4 : 3;
  ctx.beginPath(); ctx.ellipse(c.px, c.py + 19, 21, 8, 0, 0, 7); ctx.stroke();
  if (targetable) {
    ctx.strokeStyle = '#ff2e2e';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.arc(c.px, c.py - 2, 27, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, '▼', c.px, c.py - 38, 16, '#ff2e2e', 'center', '900');
  }
  if (u.acted && u.team === 'hero' && !active) ctx.globalAlpha = 0.55;
  drawUnitShape(ctx, u.type, c.px, c.py - 2, t.boss ? 1.25 : 1, u.team);
  ctx.globalAlpha = 1;
  // HP bar + number.
  const w = 44, frac = Math.max(0, u.hp / u.maxHp);
  rr(ctx, c.px - w / 2, c.py + 24, w, 9, 4);
  ctx.fillStyle = 'rgba(10,20,14,0.85)'; ctx.fill();
  rr(ctx, c.px - w / 2 + 1, c.py + 25, (w - 2) * frac, 7, 3);
  ctx.fillStyle = u.team === 'hero' ? '#57d977' : '#ff7a5c'; ctx.fill();
  text(ctx, `${u.hp}`, c.px, c.py + 29, 9, '#ffffff', 'center', '900');
  if (u.rooted) text(ctx, 'PINNED', c.px, c.py - 34, 10, '#ffd1e8', 'center', '900');
  if (floodsAtRoundEnd(state, u.x, u.y)) {
    rr(ctx, c.px - 24, c.py - 46, 48, 14, 7);
    ctx.fillStyle = '#14486b'; ctx.fill();
    text(ctx, '≈ FLOOD', c.px, c.py - 39, 9, '#dff4ff', 'center', '900');
  }
}

// Distinct silhouettes per class — drawn with plain shapes, no images.
export function drawUnitShape(ctx, type, px, py, s = 1, team = 'hero') {
  const t = UNIT_TYPES[type];
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(s, s);
  const body = t.colour, dark = t.dark;
  const skin = '#c98a5a';
  if (type === 'farmer' || type === 'herder' || type === 'irrigator' || type === 'kite' || type === 'scarecrow') {
    // Legs + tunic body.
    ctx.strokeStyle = dark; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(-7, 20); ctx.moveTo(4, 8); ctx.lineTo(7, 20); ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-11, 10); ctx.lineTo(-8, -10); ctx.lineTo(8, -10); ctx.lineTo(11, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(0, -16, 7, 0, 7); ctx.fill();
    if (type === 'farmer') {
      ctx.fillStyle = '#e8cf7a'; // conical hat
      ctx.beginPath(); ctx.moveTo(-15, -19); ctx.lineTo(0, -30); ctx.lineTo(15, -19); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#7a5a30'; ctx.lineWidth = 3; // pitchfork
      ctx.beginPath(); ctx.moveTo(13, 12); ctx.lineTo(17, -16); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(13, -16); ctx.lineTo(13, -24); ctx.moveTo(17, -16); ctx.lineTo(17, -25); ctx.moveTo(21, -16); ctx.lineTo(21, -24);
      ctx.stroke();
    }
    if (type === 'herder') {
      ctx.fillStyle = '#3f7d4e';
      ctx.beginPath(); ctx.arc(0, -21, 8, Math.PI, 0); ctx.fill(); // cap
      ctx.strokeStyle = '#7a5a30'; ctx.lineWidth = 3; // staff
      ctx.beginPath(); ctx.moveTo(14, 14); ctx.lineTo(11, -18); ctx.stroke();
      for (const [ox, oy] of [[-17, 14], [17, 16]]) { // ducks at feet
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.ellipse(ox, oy, 7, 5, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(ox + 6, oy - 5, 3.5, 0, 7); ctx.fill();
        ctx.fillStyle = '#f2a03d';
        ctx.beginPath(); ctx.moveTo(ox + 9, oy - 5); ctx.lineTo(ox + 14, oy - 3); ctx.lineTo(ox + 9, oy - 2); ctx.fill();
      }
    }
    if (type === 'irrigator') {
      ctx.fillStyle = '#1d5f7a';
      ctx.beginPath(); ctx.arc(0, -20, 9, Math.PI, 0); ctx.fill(); // headscarf
      ctx.strokeStyle = '#dff4ff'; ctx.lineWidth = 3; // water jet hose
      ctx.beginPath(); ctx.moveTo(10, -4); ctx.quadraticCurveTo(20, -10, 24, -2); ctx.stroke();
      ctx.fillStyle = '#5ec8e8';
      ctx.beginPath(); ctx.arc(25, 1, 3, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(21, 5, 2.4, 0, 7); ctx.fill();
    }
    if (type === 'kite') {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5; // string to kite
      ctx.beginPath(); ctx.moveTo(9, -8); ctx.lineTo(22, -34); ctx.stroke();
      ctx.fillStyle = '#e86a92'; // diamond kite
      ctx.beginPath();
      ctx.moveTo(22, -46); ctx.lineTo(32, -34); ctx.lineTo(22, -22); ctx.lineTo(12, -34);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.moveTo(22, -46); ctx.lineTo(32, -34); ctx.lineTo(22, -34); ctx.closePath(); ctx.fill();
    }
    if (type === 'scarecrow') {
      ctx.strokeStyle = '#7a5a30'; ctx.lineWidth = 4; // cross pole arms
      ctx.beginPath(); ctx.moveTo(-20, -8); ctx.lineTo(20, -12); ctx.stroke();
      ctx.strokeStyle = '#e8cf7a'; ctx.lineWidth = 2.5; // straw hands
      for (const sx of [-20, 20]) for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(sx, -10); ctx.lineTo(sx + i * 4, -2); ctx.stroke();
      }
      ctx.fillStyle = '#e8cf7a';
      ctx.beginPath(); ctx.moveTo(-14, -20); ctx.lineTo(0, -32); ctx.lineTo(14, -20); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#332211'; // stitched eyes
      ctx.fillRect(-4, -17, 3, 3); ctx.fillRect(2, -17, 3, 3);
    }
  } else if (type === 'boar' || type === 'buffalo') {
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 2, 19, 13, 0, 0, 7); ctx.fill(); // barrel body
    ctx.beginPath(); ctx.ellipse(16, 0, 10, 9, 0, 0, 7); ctx.fill(); // head
    ctx.strokeStyle = dark; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, 12); ctx.lineTo(-10, 20); ctx.moveTo(8, 12); ctx.lineTo(8, 20);
    ctx.stroke();
    if (type === 'boar') {
      ctx.fillStyle = '#ffffff'; // tusks
      ctx.beginPath(); ctx.moveTo(22, 4); ctx.lineTo(29, -2); ctx.lineTo(24, 8); ctx.fill();
      ctx.fillStyle = dark; // bristle ridge
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(-16 + i * 7, -9); ctx.lineTo(-13 + i * 7, -17); ctx.lineTo(-10 + i * 7, -9);
        ctx.fill();
      }
      ctx.fillStyle = '#e8a0a0';
      ctx.beginPath(); ctx.ellipse(24, 2, 4, 5, 0, 0, 7); ctx.fill(); // snout
    } else {
      ctx.strokeStyle = '#e8e0cc'; ctx.lineWidth = 4; // crescent horns
      ctx.beginPath(); ctx.arc(16, -4, 13, Math.PI * 0.9, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(16, -4, 13, -Math.PI * 0.1, Math.PI * 0.6); ctx.stroke();
      ctx.fillStyle = '#c98a5a';
      ctx.beginPath(); ctx.ellipse(24, 4, 5, 6, 0, 0, 7); ctx.fill(); // muzzle
      ctx.strokeStyle = dark; ctx.lineWidth = 3; // tail
      ctx.beginPath(); ctx.moveTo(-19, -2); ctx.quadraticCurveTo(-26, 6, -23, 14); ctx.stroke();
    }
    ctx.fillStyle = '#1a1210';
    ctx.beginPath(); ctx.arc(18, -3, 2.2, 0, 7); ctx.fill(); // eye
  } else if (type === 'rat') {
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 8, 14, 8, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, 4, 7, 5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#d9a0a8'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; // long tail
    ctx.beginPath(); ctx.moveTo(-13, 10); ctx.quadraticCurveTo(-26, 14, -28, 2); ctx.stroke();
    ctx.fillStyle = '#d9a0a8'; // ears
    ctx.beginPath(); ctx.arc(9, -2, 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#1a1210';
    ctx.beginPath(); ctx.arc(16, 2, 2, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1; // whiskers
    ctx.beginPath(); ctx.moveTo(19, 5); ctx.lineTo(27, 3); ctx.moveTo(19, 6); ctx.lineTo(27, 8); ctx.stroke();
  } else if (type === 'heron') {
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(-2, 4, 15, 9, -0.3, 0, 7); ctx.fill(); // body
    ctx.fillStyle = dark; // wing
    ctx.beginPath(); ctx.ellipse(-6, 0, 12, 6, -0.5, 0, 7); ctx.fill();
    ctx.strokeStyle = body; ctx.lineWidth = 5; ctx.lineCap = 'round'; // S neck
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.quadraticCurveTo(16, -8, 13, -16); ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(14, -17, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#f2a03d'; // spear beak
    ctx.beginPath(); ctx.moveTo(18, -18); ctx.lineTo(32, -14); ctx.lineTo(18, -14); ctx.fill();
    ctx.strokeStyle = '#8a7a3a'; ctx.lineWidth = 2.5; // stilt legs
    ctx.beginPath(); ctx.moveTo(-2, 12); ctx.lineTo(-3, 22); ctx.moveTo(4, 12); ctx.lineTo(6, 22); ctx.stroke();
  } else if (type === 'monkey') {
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 4, 11, 13, 0, 0, 7); ctx.fill(); // body
    ctx.beginPath(); ctx.arc(0, -14, 9, 0, 7); ctx.fill(); // head
    ctx.fillStyle = '#e8c39a';
    ctx.beginPath(); ctx.ellipse(0, -12, 6.5, 5.5, 0, 0, 7); ctx.fill(); // face
    ctx.beginPath(); ctx.arc(-10, -15, 4, 0, 7); ctx.arc(10, -15, 4, 0, 7); ctx.fill(); // ears
    ctx.strokeStyle = dark; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; // curled tail
    ctx.beginPath(); ctx.moveTo(-9, 12); ctx.quadraticCurveTo(-24, 8, -20, -8); ctx.stroke();
    ctx.fillStyle = '#6e4a22'; // coconut in hand
    ctx.beginPath(); ctx.arc(15, -4, 6, 0, 7); ctx.fill();
    ctx.strokeStyle = body; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(8, -4); ctx.lineTo(14, -5); ctx.stroke();
  }
  ctx.restore();
}

function drawPanel(ctx, state, ui) {
  const x = VIEW.panelX, w = VIEW.panelW;
  rr(ctx, x, 132, w, 576, 12);
  ctx.fillStyle = 'rgba(16,38,26,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(159,199,164,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  let y = 152;
  text(ctx, 'OBJECTIVE', x + 16, y, 12, '#9fc7a4', 'left', '900');
  y = wrap(ctx, state.objective, x + 16, y + 18, w - 32, 13.5, '#e6f2df', 18) + 4;
  const u = ui.inspect || ui.active;
  if (u) {
    const t = typeOf(u);
    rr(ctx, x + 12, y, w - 24, 118, 10);
    ctx.fillStyle = u.team === 'hero' ? '#1d3d52' : '#4a2626';
    ctx.fill();
    drawUnitShape(ctx, u.type, x + 46, y + 50, 1.25, u.team);
    text(ctx, t.name + (t.boss ? '  ★ BOSS' : ''), x + 96, y + 24, 20, '#ffffff', 'left', '900');
    text(ctx, `${u.team === 'hero' ? 'Your unit' : 'Enemy'} · HP ${u.hp}/${u.maxHp} · Move ${t.move} · range ${t.range[0]}–${t.range[1]}`, x + 96, y + 46, 12.5, '#cfe8c8');
    text(ctx, `${t.weapon} · ${t.atk} dmg`, x + 96, y + 64, 12.5, '#ffe9a8');
    wrap(ctx, t.blurb, x + 96, y + 82, w - 120, 12, '#a9c8ae', 15);
    // HP bar
    rr(ctx, x + 16, y + 96, w - 32, 12, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill();
    rr(ctx, x + 17, y + 97, (w - 34) * Math.max(0, u.hp / u.maxHp), 10, 5);
    ctx.fillStyle = u.team === 'hero' ? '#57d977' : '#ff7a5c'; ctx.fill();
    y += 128;
  }
  // Ability + action buttons (rects shared with input via ui.buttons).
  for (const b of ui.buttons) {
    rr(ctx, b.x, b.y, b.w, b.h, 9);
    ctx.fillStyle = b.disabled ? '#2a3a2f' : b.primary ? '#b8860b' : '#274d3a';
    ctx.fill();
    ctx.strokeStyle = b.disabled ? '#41544a' : '#f5d67b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2, b.size || 14, b.disabled ? '#7d9484' : '#ffffff', 'center', '800');
  }
  if (ui.abilityText) wrap(ctx, ui.abilityText, x + 16, 512, w - 32, 12.5, '#ffe9a8', 16);
  if (ui.forecast) {
    const { attacker, defender, f } = ui.forecast;
    const fy = 560;
    rr(ctx, x + 12, fy, w - 24, 132, 10);
    ctx.fillStyle = '#3d2c14';
    ctx.fill();
    ctx.strokeStyle = '#f5d67b';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, `⚔ ${typeOf(attacker).name} → ${typeOf(defender).name}`, x + 24, fy + 20, 16, '#ffe9a8', 'left', '900');
    text(ctx, `${f.hit}% hit · ${f.dmg} dmg${f.lethal ? ' · LETHAL' : ''} · target HP ${defender.hp}`, x + 24, fy + 44, 15, '#ffffff', 'left', '800');
    let ny = fy + 66;
    for (const n of f.notes.slice(0, 4)) { text(ctx, '• ' + n, x + 24, ny, 12.5, '#e8d9ae'); ny += 17; }
    if (!f.notes.length) text(ctx, '• Clean shot, no modifiers', x + 24, ny, 12.5, '#e8d9ae');
  } else {
    const ly = 566;
    text(ctx, 'HOW TO PLAY', x + 16, ly, 12, '#9fc7a4', 'left', '900');
    wrap(ctx, 'Blue tiles = move. Red tiles = attack range. Click a tile to move, click a red-ringed enemy to attack, Q = ability, Space = wait. Hover an enemy for the damage forecast. Pips = terrace height: high ground hits harder and shoots farther. Blue FLOOD tiles drown for 4 dmg at round end — shove pests in, keep heroes on bunds.', x + 16, ly + 20, w - 32, 12.5, '#c9dfc2', 17);
  }
}

function drawLog(ctx, state, ui) {
  rr(ctx, 24, 716, 768, 72, 10);
  ctx.fillStyle = 'rgba(10,26,17,0.92)';
  ctx.fill();
  ui.log.slice(-3).forEach((line, i) => {
    text(ctx, line, 40, 734 + i * 20, 13.5, i === 2 ? '#ffffff' : '#9fc7a4', 'left', i === 2 ? '700' : '500');
  });
  wrap(ctx, ui.hint || '', VIEW.panelX + 16, 730, VIEW.panelW - 32, 13, '#ffe9a8', 16, '700');
  wrap(ctx, 'Keys: arrows/WASD cursor · Enter select · Tab next hero · Q ability · Space wait · 1–3 maps · R restart · M sound', VIEW.panelX + 16, 758, VIEW.panelW - 32, 11.5, '#9fc7a4', 15);
}

function drawBanner(ctx, banner) {
  const { boardX, boardY, tile } = VIEW;
  rr(ctx, boardX + 90, boardY + 150, COLS * tile - 180, 92, 14);
  ctx.fillStyle = 'rgba(10,40,70,0.92)';
  ctx.fill();
  ctx.strokeStyle = '#5ec8e8';
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, banner.title, boardX + COLS * tile / 2, boardY + 182, 30, '#dff4ff', 'center', '900');
  text(ctx, banner.sub, boardX + COLS * tile / 2, boardY + 216, 15, '#bfe9ff', 'center', '600');
}

function drawGameOver(ctx, state, ui) {
  const { boardX, boardY, tile } = VIEW;
  ctx.fillStyle = 'rgba(6,18,12,0.55)';
  ctx.fillRect(boardX, boardY, COLS * tile, ROWS * tile);
  const cx = boardX + COLS * tile / 2, cy = boardY + ROWS * tile / 2;
  rr(ctx, cx - 300, cy - 150, 600, 300, 16);
  ctx.fillStyle = state.gameOver === 'win' ? '#1d4a2a' : '#4a1d1d';
  ctx.fill();
  ctx.strokeStyle = '#f5d67b';
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, state.gameOver === 'win' ? '★ TERRACES SAVED ★' : 'THE PESTS PREVAIL', cx, cy - 96, 36, '#f5d67b', 'center', '900');
  text(ctx, state.gameOverText, cx, cy - 52, 16, '#ffffff', 'center', '600');
  const s = state.stats;
  text(ctx, `Rounds ${state.round} · Enemies driven off ${s.kills} · Flood damage dealt ${s.floodDamage} · Heroes standing ${state.units.filter((u) => u.alive && u.team === 'hero').length}`, cx, cy - 8, 15, '#cfe8c8', 'center', '700');
  text(ctx, state.gameOver === 'win' && ui.mapIndex < 2 ? 'Press Enter for the next map · R to replay this one' : 'Press R to play again · 1–3 to choose a map', cx, cy + 44, 16, '#ffe9a8', 'center', '800');
  text(ctx, 'Terasering: Floodgate Tactics — 3 maps · 10 unit types · sluice floods you aim', cx, cy + 92, 13, '#9fc7a4', 'center', '600');
}
