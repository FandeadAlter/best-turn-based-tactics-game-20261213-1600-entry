// data.js — unit types, terrain and the three terrace maps of Terasering.
// Heights are digits 0 (lowest paddy) to 3 (top terrace). Terrain chars:
//   . plain   b bund ridge (defence, stays dry)   m mud (slow)   g banana grove (cover)
//   h hut (blocked)   w irrigation channel (blocked)   f west flood basin   F east flood basin
//   B bund inside a basin (dry refuge)   A west sluice gate   Z east sluice gate

export const COLS = 12;
export const ROWS = 9;

export const TERRAIN = {
  '.': { name: 'Paddy terrace', cost: 1 },
  b: { name: 'Bund ridge', cost: 1, defence: 2, dry: true },
  B: { name: 'Bund refuge', cost: 1, defence: 2, dry: true },
  m: { name: 'Mud', cost: 2 },
  g: { name: 'Banana grove', cost: 2, cover: 20 },
  h: { name: 'Field hut', blocked: true },
  w: { name: 'Irrigation channel', blocked: true },
  f: { name: 'West flood basin', cost: 1, basin: 'west' },
  F: { name: 'East flood basin', cost: 1, basin: 'east' },
  A: { name: 'West sluice gate', blocked: true, gate: 'west' },
  Z: { name: 'East sluice gate', blocked: true, gate: 'east' },
};

export const UNIT_TYPES = {
  farmer: {
    name: 'Farmer', team: 'hero', hp: 18, move: 4, atk: 6, range: [1, 1], init: 5,
    weapon: 'Sickle', colour: '#e8b34b', dark: '#8a5a1d',
    ability: { name: 'Pitchfork Shove', key: 'Q', cooldown: 2, range: [1, 1], dmg: 4, push: 2,
      text: 'Melee: 4 dmg and shove the target 2 tiles. Shove boars into the flood.' },
    blurb: 'Sturdy melee. His shove aims the flood for you.',
  },
  herder: {
    name: 'Duck Herder', team: 'hero', hp: 14, move: 5, atk: 4, range: [1, 1], init: 7,
    weapon: 'Herder staff', colour: '#f2e6c9', dark: '#b08d4f',
    ability: { name: 'Duck Stampede', key: 'Q', cooldown: 3, line: 3, dmg: 3, push: 1,
      text: 'A line of ducks charges 3 tiles: 3 dmg and push 1 to every enemy in the line.' },
    blurb: 'Fast. The stampede pushes a whole row at once.',
  },
  irrigator: {
    name: 'Irrigator', team: 'hero', hp: 13, move: 4, atk: 3, range: [1, 2], init: 6,
    weapon: 'Water jet', colour: '#4db6d9', dark: '#1d5f7a', pushOnHit: 1,
    ability: { name: 'Toggle Sluice', key: 'Q', cooldown: 2, instant: true,
      text: 'Swap which sluice gate is open. The other basin floods at round end instead.' },
    blurb: 'Aims the water. Her jet also pushes 1 tile.',
  },
  kite: {
    name: 'Kite Flyer', team: 'hero', hp: 12, move: 5, atk: 5, range: [2, 4], init: 9,
    weapon: 'Glass-string kite', colour: '#e86a92', dark: '#8a2f4d',
    ability: { name: 'Pinning Kite', key: 'Q', cooldown: 3, range: [2, 4], dmg: 3, root: true,
      text: 'Ranged: 3 dmg and the target cannot move next turn. Strand it in the basin.' },
    blurb: 'Long range from high terraces. Pins prey in flood tiles.',
  },
  scarecrow: {
    name: 'Scarecrow', team: 'hero', hp: 24, move: 3, atk: 7, range: [1, 1], init: 3,
    weapon: 'Straw arms', colour: '#c98f4e', dark: '#6e4a22',
    ability: { name: 'Straw Burst', key: 'Q', cooldown: 3, instant: true, dmg: 3,
      text: 'Burst of straw: 3 dmg to every adjacent enemy.' },
    blurb: 'A walking wall of straw. Slow, nearly unkillable.',
  },
  boar: {
    name: 'Wild Boar', team: 'enemy', hp: 16, move: 5, atk: 6, range: [1, 1], init: 6,
    weapon: 'Tusks', colour: '#7a5c48', dark: '#46332a', charge: 3,
    blurb: 'Charges: +3 dmg if it moved 3+ tiles this turn.',
  },
  rat: {
    name: 'Paddy Rat', team: 'enemy', hp: 8, move: 6, atk: 3, range: [1, 1], init: 10,
    weapon: 'Teeth', colour: '#9a8f85', dark: '#5c534b',
    blurb: 'Very fast, very fragile. Acts first.',
  },
  heron: {
    name: 'Grey Heron', team: 'enemy', hp: 11, move: 5, atk: 4, range: [2, 3], init: 8,
    weapon: 'Spear beak', colour: '#b9c6d4', dark: '#5d7086', flying: true,
    blurb: 'Flies over mud and channels. Strikes from range.',
  },
  monkey: {
    name: 'Macaque', team: 'enemy', hp: 12, move: 5, atk: 4, range: [2, 3], init: 7,
    weapon: 'Thrown coconut', colour: '#a9744f', dark: '#5f3d26',
    blurb: 'Lobs coconuts from the grove cover.',
  },
  buffalo: {
    name: 'Old Buffalo', team: 'enemy', hp: 34, move: 4, atk: 9, range: [1, 1], init: 4,
    weapon: 'Horns', colour: '#5b4a5e', dark: '#332936', pushOnHit: 2, boss: true,
    blurb: 'The boss. Horns shove 2 tiles — mind the basin behind you.',
  },
};

export const MAPS = [
  {
    name: 'Map 1 · First Water',
    objective: 'Drive every pest off the terraces. The WEST basin floods at round end — or let the Irrigator swap gates.',
    openGate: 'west',
    heights: [
      '332211000011',
      '332211000011',
      '222111000112',
      '222111000112',
      '111000000111',
      '111000000111',
      '222111000112',
      '332211000011',
      '332211000011',
    ],
    terrain: [
      '..g...ff...g',
      '....b.ff.b..',
      '.b....ff....',
      '....m.ff.FFg',
      'A...m.ffBFFZ',
      '....m.ff.FF.',
      '.g....ff..b.',
      '....b.ff.b..',
      '..g...ff...g',
    ],
    heroes: [['kite', 1, 1], ['herder', 2, 3], ['farmer', 2, 5], ['irrigator', 1, 7]],
    enemies: [['rat', 9, 2], ['boar', 8, 4], ['heron', 10, 1], ['monkey', 9, 6], ['boar', 8, 7]],
  },
  {
    name: 'Map 2 · Two Gates',
    objective: 'Both basins are full of pests. Toggle the sluice each round so the flood always lands on them, not you.',
    openGate: 'east',
    heights: [
      '110000111100',
      '221000111100',
      '332100221100',
      '332100221101',
      '222100111101',
      '332100221101',
      '332100221100',
      '221000111100',
      '110000111100',
    ],
    terrain: [
      '.g..ff..FFg.',
      '....ff.bFF..',
      '..b.ff..FF.m',
      '....ffg.FF..',
      'A.b.ff..FFBZ',
      '....ff..FFg.',
      '..g.ff..FF..',
      '....ff.bFF.m',
      '.g..ff..FF..',
    ],
    heroes: [['kite', 1, 2], ['irrigator', 2, 4], ['farmer', 2, 6], ['herder', 1, 6]],
    enemies: [['rat', 10, 1], ['monkey', 9, 3], ['boar', 7, 4], ['heron', 10, 5], ['boar', 8, 7], ['rat', 5, 1], ['monkey', 5, 7]],
  },
  {
    name: 'Map 3 · The Old Buffalo',
    objective: 'The Old Buffalo holds the top terrace and shoves heroes toward the water. Flood it, pin it, finish it.',
    openGate: 'west',
    heights: [
      '001122333221',
      '001122333221',
      '011222333222',
      '011222333222',
      '000111222111',
      '011222333222',
      '011222333222',
      '001122333221',
      '001122333221',
    ],
    terrain: [
      'ff...b..g...',
      'ff.b....b.g.',
      'ff....m.....',
      'ff.g..m..h..',
      'Af...m......',
      'ff.g..m..b..',
      'ff....m.....',
      'ff.b....b.F.',
      'ff...b..g.FZ',
    ],
    heroes: [['kite', 9, 1], ['farmer', 8, 3], ['scarecrow', 8, 4], ['herder', 9, 6], ['irrigator', 10, 7]],
    enemies: [['buffalo', 4, 4], ['boar', 5, 2], ['boar', 5, 6], ['heron', 3, 1], ['monkey', 3, 7], ['rat', 6, 4], ['rat', 2, 4], ['heron', 6, 7]],
  },
];
