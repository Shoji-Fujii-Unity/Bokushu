'use strict';
// Bokushu (墨守) - Tactical Siege Defense Game Data
const COLS = 32, ROWS = 16;

// kind: shot | shell | slow | chain | poison | rail
const TOWERS = {
  bolt:   { cost: 50,  up: [40, 70],   dmg: [12, 20, 32],   range: [3.5, 3.9, 4.3], rate: [1.7, 2.1, 2.6],    kind: 'shot',   color: '#88c5d6', accent: '#dff4fa' },
  cannon: { cost: 110, up: [90, 140],  dmg: [28, 46, 74],   range: [3.3, 3.6, 3.9], rate: [0.75, 0.85, 0.96], splash: [1.3, 1.5, 1.7], splashFalloff: 0.65, kind: 'shell', color: '#d47c44', accent: '#f5cb94' },
  frost:  { cost: 75,  up: [60, 95],   slow: [0.30, 0.42, 0.55], range: [2.8, 3.1, 3.5], kind: 'slow',  color: '#7ab9cf', accent: '#d8f1fa' },
  tesla:  { cost: 130, up: [100, 150], dmg: [16, 25, 38],   chain: [2, 3, 4], range: [2.9, 3.2, 3.6], rate: [1.2, 1.35, 1.5], kind: 'chain', color: '#a884d9', accent: '#e8dcfa' },
  poison: { cost: 90,  up: [70, 110],  dps: [7, 12, 19],    range: [2.5, 2.8, 3.1], kind: 'poison', color: '#6ba86b', accent: '#c0e3ad' },
  rail:   { cost: 160, up: [120, 180], dmg: [76, 122, 195], range: [6.4, 7.4, 8.4], rate: [0.50, 0.56, 0.62], kind: 'rail',   color: '#d6ae55', accent: '#faebb8' },
  prism:  { cost: 145, up: [115, 175], dmg: [22, 35, 54],   chain: [3, 4, 6], range: [3.4, 3.7, 4.1], rate: [1.0, 1.15, 1.3], kind: 'chain', color: '#8a7ad6', accent: '#dfd9fa' },
  mortar: { cost: 125, up: [95, 150],  dmg: [40, 62, 94],   range: [4.1, 4.5, 5.0], rate: [0.62, 0.72, 0.84], splash: [1.65, 1.95, 2.25], splashFalloff: 0.78, kind: 'shell', color: '#c48a49', accent: '#f2d4a2' },
  cryo:   { cost: 105, up: [80, 125],  slow: [0.38, 0.50, 0.64], range: [3.3, 3.7, 4.1], kind: 'slow',  color: '#58a2c4', accent: '#ccebf8' },
  sniper: { cost: 180, up: [140, 210], dmg: [112, 170, 260], range: [8.0, 9.0, 10.0], rate: [0.38, 0.43, 0.50], armorPierce: true, kind: 'rail', color: '#c95b6c', accent: '#f5c6ce' }
};
const TOWER_ORDER = ['bolt', 'cannon', 'frost', 'tesla', 'poison', 'rail', 'prism', 'mortar', 'cryo', 'sniper'];

const ENEMIES = {
  grunt:       { hp: 55,   spd: 1.00, reward: 8,   cd: 1, pts: 10,  color: '#7c9e68', accent: '#c5dbb7', r: 0.32 },
  runner:      { hp: 32,   spd: 1.90, reward: 6,   cd: 1, pts: 12,  color: '#d4a546', accent: '#f5e0a0', r: 0.27 },
  brute:       { hp: 210,  spd: 0.62, reward: 22,  cd: 2, pts: 30,  armor: 4, color: '#ba4a45', accent: '#eba59b', r: 0.43 },
  flyer:       { hp: 75,   spd: 1.35, reward: 12,  cd: 1, pts: 16,  flying: true, color: '#5c9dc2', accent: '#c4e3f5', r: 0.31 },
  shield:      { hp: 150,  spd: 0.80, reward: 15,  cd: 1, pts: 22,  armor: 7, slowRes: 0.4, color: '#8f9eb0', accent: '#dde5ee', r: 0.36 },
  healer:      { hp: 110,  spd: 0.90, reward: 16,  cd: 1, pts: 24,  heal: 9, color: '#c96f8f', accent: '#f2cad8', r: 0.33 },
  boss:        { hp: 1500, spd: 0.50, reward: 130, cd: 6, pts: 200, armor: 6, color: '#8c334d', accent: '#e6b85c', r: 0.60 },
  wisp:        { hp: 68,   spd: 1.55, reward: 14,  cd: 1, pts: 18,  flying: true, slowRes: 0.25, color: '#7cb5d9', accent: '#e3f4ff', r: 0.28 },
  bomber:      { hp: 125,  spd: 0.95, reward: 18,  cd: 2, pts: 26,  armor: 3, explosive: true, color: '#d17838', accent: '#ffd399', r: 0.38 },
  regenerator: { hp: 180,  spd: 0.72, reward: 26,  cd: 2, pts: 36,  armor: 5, heal: 14, color: '#589e78', accent: '#bae8ce', r: 0.41 },
  phantom:     { hp: 95,   spd: 1.15, reward: 14,  cd: 1, pts: 20,  flying: true, slowRes: 0.75, armor: 2, color: '#9c72bd', accent: '#e1cef2', r: 0.31 }
};
const ENEMY_ORDER = ['grunt', 'runner', 'brute', 'flyer', 'shield', 'healer', 'boss', 'wisp', 'bomber', 'regenerator', 'phantom'];

// Native 32x16 grid terrain definitions:
// G = ground (buildable), R = rock/fortification/canopy, W = water/mire, L = lava, C = crystal(+15% range), M = ore vein(+20% rate/DPS)
const STAGES = [
  {
    id: 1, nameKey: 'st1', bgm: 0, gold: 260, lives: 20,
    spawn: [1, 7], core: [30, 7],
    features: [
      { t: 'R', x: 6,  y: 3,  w: 3, h: 2 },
      { t: 'R', x: 22, y: 3,  w: 3, h: 2 },
      { t: 'R', x: 11, y: 11, w: 3, h: 2 },
      { t: 'R', x: 24, y: 11, w: 3, h: 2 },
      { t: 'C', x: 15, y: 4,  w: 2, h: 2 },
      { t: 'M', x: 19, y: 9,  w: 2, h: 2 }
    ],
    waves: [
      [['grunt', 6, 0.9]],
      [['grunt', 9, 0.75]],
      [['grunt', 7, 0.8], ['runner', 4, 0.7]],
      [['grunt', 10, 0.7], ['runner', 5, 0.6]],
      [['brute', 2, 1.0], ['grunt', 10, 0.7]],
      [['runner', 10, 0.55], ['grunt', 8, 0.6]],
      [['flyer', 4, 0.8], ['grunt', 10, 0.6]],
      [['shield', 3, 0.9], ['grunt', 12, 0.55]],
      [['brute', 4, 0.9], ['runner', 8, 0.55]],
      [['boss', 1, 1.2], ['grunt', 12, 0.6]]
    ]
  },
  {
    id: 2, nameKey: 'st2', bgm: 0, gold: 280, lives: 20,
    spawn: [1, 7], core: [30, 7],
    features: [
      { t: 'W', x: 11, y: 5,  w: 10, h: 6 },
      { t: 'R', x: 0,  y: 1,  w: 14, h: 1 },
      { t: 'R', x: 18, y: 1,  w: 14, h: 1 },
      { t: 'R', x: 0,  y: 14, w: 14, h: 1 },
      { t: 'R', x: 18, y: 14, w: 14, h: 1 },
      { t: 'R', x: 5,  y: 8,  w: 2,  h: 3 },
      { t: 'R', x: 25, y: 8,  w: 2,  h: 3 },
      { t: 'C', x: 15, y: 11, w: 2,  h: 2 },
      { t: 'M', x: 23, y: 3,  w: 2,  h: 2 }
    ],
    waves: [
      [['grunt', 8, 0.8]],
      [['grunt', 10, 0.7], ['runner', 4, 0.6]],
      [['shield', 3, 0.9], ['grunt', 8, 0.65]],
      [['runner', 12, 0.5]],
      [['brute', 3, 1.0], ['grunt', 10, 0.65]],
      [['flyer', 6, 0.7], ['grunt', 8, 0.6]],
      [['healer', 2, 1.0], ['shield', 4, 0.8], ['grunt', 10, 0.55]],
      [['brute', 5, 0.9], ['runner', 10, 0.5]],
      [['flyer', 8, 0.6], ['shield', 5, 0.7]],
      [['brute', 6, 0.85], ['healer', 3, 0.9], ['grunt', 12, 0.5]],
      [['runner', 16, 0.45], ['flyer', 6, 0.6]],
      [['boss', 1, 1.2], ['brute', 4, 0.85], ['shield', 5, 0.7]]
    ]
  },
  {
    id: 3, nameKey: 'st3', bgm: 1, gold: 280, lives: 20,
    spawn: [1, 8], core: [30, 8],
    features: [
      { t: 'R', x: 4,  y: 3,  w: 3, h: 2 },
      { t: 'R', x: 9,  y: 8,  w: 3, h: 3 },
      { t: 'R', x: 15, y: 4,  w: 3, h: 2 },
      { t: 'R', x: 21, y: 10, w: 3, h: 3 },
      { t: 'R', x: 26, y: 5,  w: 2, h: 3 },
      { t: 'R', x: 6,  y: 12, w: 3, h: 2 },
      { t: 'R', x: 18, y: 13, w: 3, h: 2 },
      { t: 'R', x: 24, y: 1,  w: 3, h: 2 },
      { t: 'C', x: 13, y: 6,  w: 2, h: 2 },
      { t: 'C', x: 17, y: 9,  w: 2, h: 2 }
    ],
    waves: [
      [['grunt', 8, 0.8]],
      [['grunt', 10, 0.7], ['runner', 4, 0.6]],
      [['flyer', 5, 0.7], ['grunt', 8, 0.6]],
      [['brute', 3, 0.95], ['shield', 3, 0.8], ['grunt', 8, 0.65]],
      [['runner', 14, 0.45], ['flyer', 5, 0.6]],
      [['healer', 2, 1.0], ['brute', 4, 0.85], ['shield', 4, 0.7]],
      [['grunt', 14, 0.5], ['runner', 10, 0.42]],
      [['flyer', 10, 0.55], ['shield', 5, 0.65]],
      [['brute', 6, 0.8], ['healer', 3, 0.9], ['runner', 10, 0.45]],
      [['shield', 8, 0.6], ['flyer', 8, 0.55]],
      [['brute', 7, 0.8], ['runner', 14, 0.4]],
      [['boss', 1, 1.2], ['flyer', 10, 0.5], ['brute', 4, 0.8]]
    ]
  },
  {
    id: 4, nameKey: 'st4', bgm: 1, gold: 300, lives: 20,
    spawn: [1, 3], core: [30, 12],
    features: [
      { t: 'W', x: 8,  y: 4,  w: 16, h: 8 },
      { t: 'R', x: 3,  y: 10, w: 3,  h: 3 },
      { t: 'R', x: 26, y: 3,  w: 3,  h: 3 },
      { t: 'R', x: 14, y: 13, w: 4,  h: 2 },
      { t: 'M', x: 4,  y: 1,  w: 2,  h: 2 },
      { t: 'M', x: 26, y: 13, w: 2,  h: 2 }
    ],
    waves: [
      [['grunt', 9, 0.8]],
      [['runner', 10, 0.55], ['grunt', 6, 0.65]],
      [['shield', 5, 0.75], ['grunt', 10, 0.6]],
      [['brute', 4, 0.9], ['flyer', 6, 0.65]],
      [['healer', 3, 0.9], ['shield', 6, 0.65], ['runner', 10, 0.5]],
      [['brute', 6, 0.85], ['flyer', 8, 0.55]],
      [['grunt', 16, 0.45], ['runner', 12, 0.4]],
      [['shield', 8, 0.6], ['healer', 3, 0.85], ['brute', 5, 0.8]],
      [['flyer', 12, 0.5], ['brute', 6, 0.8]],
      [['runner', 20, 0.4], ['shield', 6, 0.6]],
      [['brute', 8, 0.75], ['healer', 4, 0.85], ['flyer', 10, 0.5]],
      [['shield', 10, 0.55], ['brute', 7, 0.75], ['runner', 12, 0.42]],
      [['flyer', 14, 0.48], ['brute', 8, 0.75]],
      [['boss', 1, 1.2], ['shield', 8, 0.6], ['brute', 6, 0.75]]
    ]
  },
  {
    id: 5, nameKey: 'st5', bgm: 2, gold: 300, lives: 20,
    spawn: [1, 8], core: [30, 8],
    features: [
      { t: 'L', x: 6,  y: 0,  w: 2, h: 6 },
      { t: 'L', x: 6,  y: 10, w: 2, h: 6 },
      { t: 'L', x: 22, y: 0,  w: 2, h: 6 },
      { t: 'L', x: 22, y: 10, w: 2, h: 6 },
      { t: 'R', x: 12, y: 3,  w: 3, h: 2 },
      { t: 'R', x: 17, y: 11, w: 3, h: 2 },
      { t: 'M', x: 14, y: 7,  w: 2, h: 2 },
      { t: 'M', x: 9,  y: 12, w: 2, h: 2 }
    ],
    waves: [
      [['grunt', 10, 0.75]],
      [['runner', 12, 0.55]],
      [['brute', 4, 0.9], ['shield', 4, 0.75], ['grunt', 10, 0.6]],
      [['flyer', 8, 0.6], ['runner', 10, 0.5]],
      [['healer', 3, 0.9], ['brute', 5, 0.8], ['shield', 6, 0.65]],
      [['brute', 7, 0.8], ['flyer', 10, 0.52]],
      [['runner', 18, 0.4], ['grunt', 14, 0.45]],
      [['shield', 9, 0.55], ['healer', 4, 0.85], ['brute', 6, 0.75]],
      [['flyer', 12, 0.5], ['brute', 8, 0.75], ['runner', 10, 0.45]],
      [['brute', 9, 0.72], ['shield', 8, 0.6], ['healer', 4, 0.85]],
      [['runner', 22, 0.38], ['flyer', 12, 0.45]],
      [['shield', 10, 0.55], ['brute', 9, 0.72], ['healer', 5, 0.8]],
      [['brute', 10, 0.7], ['flyer', 14, 0.45]],
      [['boss', 1, 1.2], ['brute', 8, 0.72], ['shield', 8, 0.6]]
    ]
  },
  {
    id: 6, nameKey: 'st6', bgm: 2, gold: 320, lives: 20,
    spawn: [1, 7], core: [30, 7],
    features: [
      { t: 'R', x: 7,  y: 2,  w: 3, h: 3 },
      { t: 'R', x: 7,  y: 11, w: 3, h: 3 },
      { t: 'R', x: 16, y: 1,  w: 2, h: 3 },
      { t: 'R', x: 16, y: 12, w: 2, h: 3 },
      { t: 'W', x: 21, y: 2,  w: 2, h: 4 },
      { t: 'W', x: 21, y: 10, w: 2, h: 4 },
      { t: 'C', x: 14, y: 7,  w: 2, h: 2 },
      { t: 'M', x: 11, y: 4,  w: 2, h: 2 },
      { t: 'M', x: 11, y: 10, w: 2, h: 2 }
    ],
    waves: [
      [['grunt', 10, 0.7]],
      [['runner', 12, 0.55]],
      [['shield', 5, 0.75], ['brute', 4, 0.85], ['grunt', 10, 0.6]],
      [['flyer', 10, 0.55], ['runner', 12, 0.45]],
      [['healer', 4, 0.85], ['shield', 7, 0.6], ['brute', 5, 0.8]],
      [['brute', 8, 0.75], ['flyer', 10, 0.5]],
      [['runner', 20, 0.42], ['shield', 10, 0.55]],
      [['boss', 1, 1.2], ['brute', 6, 0.75], ['shield', 6, 0.6]],
      [['flyer', 14, 0.48], ['healer', 5, 0.8], ['brute', 8, 0.72]],
      [['brute', 10, 0.7], ['shield', 10, 0.55], ['runner', 16, 0.4]],
      [['healer', 6, 0.8], ['shield', 12, 0.5], ['flyer', 14, 0.45]],
      [['brute', 12, 0.68], ['flyer', 16, 0.42]],
      [['runner', 26, 0.36], ['shield', 12, 0.5]],
      [['brute', 12, 0.68], ['healer', 6, 0.8], ['shield', 10, 0.52]],
      [['flyer', 18, 0.4], ['brute', 12, 0.68], ['shield', 10, 0.52]],
      [['boss', 2, 1.4], ['brute', 10, 0.7], ['shield', 12, 0.52]]
    ]
  },
  {
    id: 7, nameKey: 'st7', bgm: 1, gold: 340, lives: 18,
    spawn: [1, 11], core: [30, 4],
    features: [
      { t: 'R', x: 5,  y: 2,  w: 4, h: 3 },
      { t: 'R', x: 5,  y: 13, w: 4, h: 2 },
      { t: 'W', x: 12, y: 6,  w: 9, h: 4 },
      { t: 'R', x: 23, y: 2,  w: 3, h: 3 },
      { t: 'R', x: 23, y: 11, w: 3, h: 3 },
      { t: 'C', x: 14, y: 11, w: 2, h: 2 },
      { t: 'M', x: 27, y: 7,  w: 2, h: 2 }
    ],
    waves: [
      [['grunt', 12, 0.7], ['wisp', 4, 0.8]],
      [['runner', 14, 0.5], ['bomber', 4, 0.9]],
      [['brute', 6, 0.8], ['shield', 6, 0.65]],
      [['wisp', 10, 0.55], ['phantom', 4, 0.75]],
      [['healer', 5, 0.8], ['regenerator', 3, 1.0], ['grunt', 12, 0.55]],
      [['bomber', 8, 0.7], ['brute', 8, 0.72]],
      [['flyer', 12, 0.5], ['phantom', 8, 0.6]],
      [['regenerator', 5, 0.85], ['shield', 10, 0.55]],
      [['wisp', 16, 0.45], ['runner', 18, 0.38]],
      [['brute', 12, 0.65], ['bomber', 10, 0.65]],
      [['healer', 6, 0.75], ['regenerator', 5, 0.82], ['shield', 12, 0.5]],
      [['phantom', 12, 0.48], ['flyer', 14, 0.44]],
      [['boss', 1, 1.2], ['regenerator', 6, 0.75], ['brute', 10, 0.65]]
    ]
  },
  {
    id: 8, nameKey: 'st8', bgm: 2, gold: 360, lives: 16,
    spawn: [1, 7], core: [30, 7],
    features: [
      { t: 'L', x: 7,  y: 1,  w: 2, h: 5 },
      { t: 'L', x: 7,  y: 10, w: 2, h: 5 },
      { t: 'R', x: 12, y: 4,  w: 3, h: 2 },
      { t: 'R', x: 12, y: 10, w: 3, h: 2 },
      { t: 'L', x: 19, y: 3,  w: 3, h: 10 },
      { t: 'R', x: 25, y: 2,  w: 2, h: 3 },
      { t: 'R', x: 25, y: 11, w: 2, h: 3 },
      { t: 'C', x: 23, y: 7,  w: 2, h: 2 },
      { t: 'M', x: 15, y: 1,  w: 2, h: 2 }
    ],
    waves: [
      [['grunt', 14, 0.65], ['runner', 8, 0.55]],
      [['bomber', 6, 0.8], ['shield', 6, 0.65]],
      [['wisp', 10, 0.55], ['flyer', 8, 0.6]],
      [['brute', 8, 0.72], ['regenerator', 4, 0.9]],
      [['phantom', 10, 0.55], ['bomber', 8, 0.68]],
      [['healer', 6, 0.75], ['shield', 12, 0.52]],
      [['brute', 10, 0.68], ['flyer', 14, 0.45]],
      [['runner', 24, 0.35], ['wisp', 12, 0.45]],
      [['regenerator', 7, 0.72], ['brute', 12, 0.62]],
      [['bomber', 12, 0.58], ['phantom', 12, 0.48]],
      [['shield', 14, 0.48], ['healer', 7, 0.72], ['brute', 10, 0.62]],
      [['wisp', 18, 0.4], ['flyer', 16, 0.42]],
      [['boss', 1, 1.2], ['bomber', 12, 0.55], ['phantom', 10, 0.45]],
      [['brute', 14, 0.58], ['regenerator', 8, 0.68], ['shield', 14, 0.48]],
      [['boss', 2, 1.35], ['wisp', 16, 0.38], ['brute', 12, 0.58]]
    ]
  }
];

// Serious, atmospheric, desaturated war-front biome palettes
const PALETTES = [
  {
    biome: 'meadow',
    g: ['#24332a', '#1f2d25'],
    gridLine: 'rgba(185,205,180,0.06)',
    speck: '#364d3e',
    block: '#363b42', blockTop: '#4c535d', blockSide: '#1d2026',
    water: '#16354d', waterLight: '#2f6588', shore: '#1e2c27',
    lava: '#9c2d17', lavaGlow: '#e88b2e',
    mote: '#c8d6c2'
  },
  {
    biome: 'canyon',
    g: ['#3d3128', '#362b23'],
    gridLine: 'rgba(215,185,150,0.06)',
    speck: '#574639',
    block: '#45352b', blockTop: '#5e493b', blockSide: '#241b15',
    water: '#183c52', waterLight: '#336e8c', shore: '#302720',
    lava: '#9c2d17', lavaGlow: '#e88b2e',
    mote: '#d9bc94'
  },
  {
    biome: 'forest',
    g: ['#192921', '#15231c'],
    gridLine: 'rgba(155,195,170,0.05)',
    speck: '#284234',
    block: '#102118', blockTop: '#1c3829', blockSide: '#09140e',
    water: '#122f3d', waterLight: '#285a6e', shore: '#12241b',
    lava: '#9c2d17', lavaGlow: '#e88b2e',
    mote: '#96c9a8'
  },
  {
    biome: 'frozen',
    g: ['#344554', '#2d3d4a'],
    gridLine: 'rgba(195,220,240,0.07)',
    speck: '#4d6578',
    block: '#273745', blockTop: '#476178', blockSide: '#17222b',
    water: '#132d47', waterLight: '#346a94', shore: '#263847',
    lava: '#9c2d17', lavaGlow: '#e88b2e',
    mote: '#c9e6f5'
  },
  {
    biome: 'volcano',
    g: ['#2b2322', '#241d1c'],
    gridLine: 'rgba(215,135,100,0.06)',
    speck: '#403330',
    block: '#1d1616', blockTop: '#362826', blockSide: '#100c0c',
    water: '#16354d', waterLight: '#2f6588', shore: '#241b19',
    lava: '#9c2510', lavaGlow: '#f09c35',
    mote: '#e88948'
  },
  {
    biome: 'fortress',
    g: ['#222530', '#1d202a'],
    gridLine: 'rgba(165,175,210,0.06)',
    speck: '#33384a',
    block: '#161821', blockTop: '#2b2f40', blockSide: '#0d0e14',
    water: '#15243d', waterLight: '#365280', shore: '#1c1f2b',
    lava: '#9c2510', lavaGlow: '#f09c35',
    mote: '#b3a3d6'
  },
  {
    biome: 'swamp',
    g: ['#253027', '#202921'],
    gridLine: 'rgba(165,195,150,0.06)',
    speck: '#3b4c39',
    block: '#212b20', blockTop: '#364534', blockSide: '#131a13',
    water: '#1d3b34', waterLight: '#3e7866', shore: '#202e23',
    lava: '#9c2510', lavaGlow: '#e88b2e',
    mote: '#9cc48f'
  },
  {
    biome: 'infernal',
    g: ['#2b1e1c', '#241917'],
    gridLine: 'rgba(225,135,105,0.07)',
    speck: '#452c26',
    block: '#1f1514', blockTop: '#3b2623', blockSide: '#120b0a',
    water: '#16354d', waterLight: '#2f6588', shore: '#33201c',
    lava: '#8f1d0d', lavaGlow: '#f5b038',
    mote: '#f2793d'
  }
];
