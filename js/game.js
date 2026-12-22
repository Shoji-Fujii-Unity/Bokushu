'use strict';
// Bokushu (墨守) - Tactical Siege Defense Engine & Renderer
(function () {
  const SAVE_KEY = 'bokushu.save.v1';
  const LEGACY_SAVE_KEY = 'crystalbastion.save.v1';
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const W = 1280, H = 576;
  const CW = W / COLS, CH = H / ROWS;
  const CELL = Math.min(CW, CH);

  // Offscreen static terrain cache (HiDPI, rebuilt on stage load or DPR change)
  const terrainCv = document.createElement('canvas');
  const tctx = terrainCv.getContext('2d');

  let dpr = 1;
  function setupCanvasDpr() {
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    dpr = nextDpr;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    terrainCv.width = Math.round(W * dpr);
    terrainCv.height = Math.round(H * dpr);
    if (stage) renderStaticTerrain();
  }

  // ---------- State ----------
  let save = loadSave();
  let screen = 'menu';          // menu | play | end
  let howtoReturnTo = 'menu';   // menu | pause
  let stageIdx = 0, stage = null, grid = [];
  let towers = [], towerMap = {};
  let enemies = [], projs = [], parts = [], beams = [], rings = [], floats = [], scars = [];
  let ambientMotes = [], menuEmbers = [];
  let basePath = null;
  let wave = 0, totalWaves = 0;
  let phase = 'prep', prepT = 0, spawnQ = [], spawnT = 0;
  let gold = 0, lives = 0, score = 0, kills = 0;
  let timeScale = 1, paused = false;
  let selBuild = null, selTower = null;
  let hoverCell = null;
  let hoverCheckCache = null;   // { key, res }
  let shakeT = 0, coreFlashT = 0, gameTime = 0, menuTime = 0;
  let lastTime = 0;
  let hudCache = {};

  setupCanvasDpr();
  initMenuEmbers();

  // ---------- DOM ----------
  const $ = id => document.getElementById(id);
  const hudStageNum = $('hudStageNum'), hudStage = $('hudStage'), hudWave = $('hudWave'),
        hudGold = $('hudGold'), hudLives = $('hudLives'), hudScore = $('hudScore'),
        pillLives = $('pillLives');
  const btnSpeed = $('btnSpeed'), btnPause = $('btnPause'), btnSound = $('btnSound'),
        btnMenuSound = $('btnMenuSound'), selLang = $('selLang'), btnMenu = $('btnMenu');
  const bannerEl = $('banner'), toastEl = $('toast'), towerPanel = $('towerPanel'),
        bossBar = $('bossBar'), bossName = $('bossName'), bossHpText = $('bossHpText'), bossFill = $('bossFill');
  const towerBtns = $('towerBtns'), btnSend = $('btnSend'), btnCancel = $('btnCancel'),
        wavePreview = $('wavePreview');
  const menuScreen = $('menuScreen'), stageCards = $('stageCards'),
        btnHowto = $('btnHowto'), menuLangBtns = $('menuLangBtns');
  const howtoScreen = $('howtoScreen'), howtoList = $('howtoList'),
        enemyGuideList = $('enemyGuideList'), btnHowBack = $('btnHowBack');
  const pauseScreen = $('pauseScreen'), btnResume = $('btnResume'),
        btnPauseHowto = $('btnPauseHowto'), btnPauseRestart = $('btnPauseRestart'), btnPauseMenu = $('btnPauseMenu');
  const endScreen = $('endScreen'), endTitle = $('endTitle'), endStars = $('endStars'),
        endNewBest = $('endNewBest'), endStats = $('endStats'),
        btnNextStage = $('btnNextStage'), btnRetry = $('btnRetry'), btnEndMenu = $('btnEndMenu');
  const rotateOverlay = $('rotateOverlay');
  const app = $('app');

  const SVG_SOUND_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5.5a9.5 9.5 0 0 1 0 13"/></svg>';
  const SVG_SOUND_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';

  // ---------- Save (defensive validation + legacy key migration) ----------
  function parseSaveRaw(str) {
    if (!str) return null;
    const raw = JSON.parse(str);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const unlocked = Number.isFinite(raw.unlocked)
      ? Math.max(1, Math.min(STAGES.length, Math.floor(raw.unlocked)))
      : 1;
    const stages = {};
    if (raw.stages && typeof raw.stages === 'object' && !Array.isArray(raw.stages)) {
      STAGES.forEach((_, i) => {
        const rec = raw.stages[i];
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return;
        stages[i] = {
          cleared: rec.cleared === true,
          bestWave: Number.isFinite(rec.bestWave) ? Math.max(0, Math.floor(rec.bestWave)) : 0,
          bestScore: Number.isFinite(rec.bestScore) ? Math.max(0, Math.floor(rec.bestScore)) : 0,
          bestStars: Number.isFinite(rec.bestStars) ? Math.max(0, Math.min(3, Math.floor(rec.bestStars))) : 0
        };
      });
    }
    return {
      sound: raw.sound !== false,
      lang: typeof raw.lang === 'string' && I18N[raw.lang] ? raw.lang : null,
      unlocked,
      stages
    };
  }

  function loadSave() {
    const def = { sound: true, lang: null, unlocked: 1, stages: {} };
    try {
      const primary = parseSaveRaw(localStorage.getItem(SAVE_KEY));
      if (primary) return primary;
      const legacy = parseSaveRaw(localStorage.getItem(LEGACY_SAVE_KEY));
      if (legacy) {
        try { localStorage.setItem(SAVE_KEY, JSON.stringify(legacy)); } catch (e) { /* noop */ }
        return legacy;
      }
    } catch (e) { /* noop */ }
    return def;
  }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* noop */ }
  }

  // Deterministic tile hash in [0, 1)
  function tileHash(a, b, seed) {
    let h = Math.imul(a * 374761393 + b * 668265263 + (seed || 0) * 1442695041, 1274126177);
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967296;
  }

  // ---------- i18n & Sound Controls ----------
  function setLang(code) {
    if (!I18N[code]) return;
    Lang.code = code;
    save.lang = code;
    persist();
    document.documentElement.lang = code;
    applyStaticI18n();
    rebuildDynamicUI();
  }

  function applyStaticI18n() {
    document.title = Lang.t('title');
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = Lang.t(el.getAttribute('data-i18n'));
    });
    selLang.value = Lang.code;
    selLang.title = Lang.t('language');
    btnSpeed.title = Lang.t('speed');
    btnPause.title = Lang.t('pause');
    btnMenu.title = Lang.t('menu');
    updateSoundButtons();
    menuLangBtns.querySelectorAll('button').forEach(b => {
      b.classList.toggle('active', b.dataset.lang === Lang.code);
    });
  }

  function updateSoundButtons() {
    const on = AudioSys.enabled;
    const svg = on ? SVG_SOUND_ON : SVG_SOUND_OFF;
    const label = on ? Lang.t('soundOn') : Lang.t('soundOff');
    btnSound.innerHTML = svg;
    btnSound.title = label;
    btnSound.classList.toggle('muted', !on);
    btnMenuSound.innerHTML = svg + '<span>' + label + '</span>';
    btnMenuSound.title = label;
    btnMenuSound.classList.toggle('muted', !on);
  }

  function setSound(on) {
    AudioSys.setEnabled(on);
    save.sound = !!on;
    persist();
    updateSoundButtons();
  }

  // ---------- Distinct Serious Fortification Artwork (all 10 towers) ----------
  function drawTowerGlyph(c2, type, lvl, aim, recoil, time, R) {
    const d = TOWERS[type];
    const col = d.color;
    const acc = d.accent;
    const kind = d.kind;
    const trimCol = lvl === 3 ? '#e3bd68' : lvl === 2 ? '#98b4c4' : '#4d5463';

    c2.save();

    // Armored octagonal iron-stone bunker plinth
    c2.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(a) * R;
      const py = Math.sin(a) * R;
      if (i === 0) c2.moveTo(px, py); else c2.lineTo(px, py);
    }
    c2.closePath();
    const baseGrad = c2.createRadialGradient(-R * 0.25, -R * 0.3, R * 0.1, 0, 0, R * 1.08);
    baseGrad.addColorStop(0, '#323845');
    baseGrad.addColorStop(0.62, '#1b1f29');
    baseGrad.addColorStop(1, '#0e1017');
    c2.fillStyle = baseGrad;
    c2.fill();
    c2.lineWidth = lvl === 3 ? 2.1 : 1.5;
    c2.strokeStyle = trimCol;
    c2.stroke();

    // Corner iron rivets on high-tier plinths
    if (lvl >= 2) {
      c2.fillStyle = trimCol;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5 + Math.PI * 0.25;
        c2.beginPath();
        c2.arc(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78, Math.max(1.0, R * 0.08), 0, Math.PI * 2);
        c2.fill();
      }
    }

    // Subtle recessed energy ring
    c2.strokeStyle = col;
    c2.globalAlpha = 0.38 + 0.14 * lvl;
    c2.lineWidth = 1.25;
    c2.beginPath();
    c2.arc(0, 0, R * 0.64, 0, Math.PI * 2);
    c2.stroke();
    c2.globalAlpha = 1;

    // Turret / Mechanism Assembly
    c2.save();
    if (kind === 'shot' || kind === 'shell' || kind === 'rail') {
      c2.rotate(aim);
      const kick = (recoil || 0) * R * 0.30;
      c2.translate(-kick, 0);
    }

    if (type === 'bolt') {
      // Twin-limb iron repeating ballista / autocannon
      c2.strokeStyle = '#8b99ab';
      c2.lineWidth = Math.max(1.5, R * 0.13);
      c2.beginPath();
      c2.moveTo(-R * 0.12, -R * 0.44);
      c2.lineTo(R * 0.45, -R * 0.22);
      c2.moveTo(-R * 0.12, R * 0.44);
      c2.lineTo(R * 0.45, R * 0.22);
      c2.stroke();
      // Receiver housing
      c2.fillStyle = '#2a303d';
      c2.fillRect(-R * 0.32, -R * 0.20, R * 0.60, R * 0.40);
      // Barrel + bolt tip
      c2.fillStyle = col;
      c2.fillRect(-R * 0.15, -R * 0.10, R * 1.12, R * 0.20);
      c2.fillStyle = acc;
      c2.fillRect(R * 0.38, -R * 0.045, R * 0.60, R * 0.09);
      c2.fillStyle = '#d4b06a';
      c2.beginPath(); c2.arc(-R * 0.08, 0, R * 0.18, 0, Math.PI * 2); c2.fill();
    } else if (type === 'cannon') {
      // Heavy cast-iron howitzer barrel
      c2.fillStyle = '#2d323d';
      c2.strokeStyle = '#6c7585';
      c2.lineWidth = 1.3;
      c2.fillRect(-R * 0.42, -R * 0.30, R * 1.24, R * 0.60);
      c2.strokeRect(-R * 0.42, -R * 0.30, R * 1.24, R * 0.60);
      // Copper recoil band & dark bore
      c2.fillStyle = col;
      c2.fillRect(R * 0.50, -R * 0.32, R * 0.24, R * 0.64);
      c2.fillStyle = '#12151c';
      c2.fillRect(R * 0.74, -R * 0.22, R * 0.12, R * 0.44);
      // Breech cap
      c2.fillStyle = '#484f5e';
      c2.beginPath(); c2.arc(-R * 0.16, 0, R * 0.26, 0, Math.PI * 2); c2.fill();
      c2.fillStyle = acc;
      c2.beginPath(); c2.arc(-R * 0.16, 0, R * 0.10, 0, Math.PI * 2); c2.fill();
    } else if (type === 'mortar') {
      // Heavy squat siege mortar with blast shield & wide bore ring
      c2.fillStyle = '#332e2c';
      c2.strokeStyle = '#85786c';
      c2.lineWidth = 1.4;
      // Blast shield plate
      c2.fillRect(-R * 0.38, -R * 0.44, R * 0.34, R * 0.88);
      c2.strokeRect(-R * 0.38, -R * 0.44, R * 0.34, R * 0.88);
      // Wide mortar tube
      c2.fillStyle = '#242730';
      c2.fillRect(-R * 0.14, -R * 0.36, R * 0.82, R * 0.72);
      c2.strokeRect(-R * 0.14, -R * 0.36, R * 0.82, R * 0.72);
      // Brass reinforcement collar + dark shell mouth
      c2.fillStyle = col;
      c2.fillRect(R * 0.46, -R * 0.38, R * 0.24, R * 0.76);
      c2.fillStyle = '#0d0f14';
      c2.beginPath(); c2.ellipse(R * 0.68, 0, R * 0.13, R * 0.28, 0, 0, Math.PI * 2); c2.fill();
    } else if (type === 'frost') {
      // Rotating hexagonal glacial obelisk
      c2.rotate(time * 0.7);
      c2.strokeStyle = col;
      c2.lineWidth = Math.max(1.4, R * 0.11);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        c2.beginPath();
        c2.moveTo(0, 0);
        c2.lineTo(Math.cos(a) * R * 0.72, Math.sin(a) * R * 0.72);
        c2.stroke();
      }
      c2.fillStyle = col;
      c2.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * R * 0.42, py = Math.sin(a) * R * 0.42;
        if (i === 0) c2.moveTo(px, py); else c2.lineTo(px, py);
      }
      c2.closePath(); c2.fill();
      c2.fillStyle = acc;
      c2.beginPath(); c2.arc(0, 0, R * 0.18, 0, Math.PI * 2); c2.fill();
    } else if (type === 'cryo') {
      // Tri-pillar industrial cryo monolith with counter-rotating frost halo
      c2.strokeStyle = col;
      c2.lineWidth = 1.6;
      c2.beginPath(); c2.arc(0, 0, R * 0.56, 0, Math.PI * 2); c2.stroke();
      c2.rotate(-time * 0.9);
      for (let i = 0; i < 3; i++) {
        const a = i * ((Math.PI * 2) / 3);
        const px = Math.cos(a) * R * 0.52, py = Math.sin(a) * R * 0.52;
        c2.fillStyle = '#253542';
        c2.strokeStyle = acc;
        c2.lineWidth = 1.2;
        c2.beginPath(); c2.arc(px, py, R * 0.21, 0, Math.PI * 2); c2.fill(); c2.stroke();
      }
      // Central diamond cryo reactor
      c2.rotate(time * 1.8);
      c2.fillStyle = acc;
      c2.beginPath();
      c2.moveTo(0, -R * 0.34); c2.lineTo(R * 0.26, 0); c2.lineTo(0, R * 0.34); c2.lineTo(-R * 0.26, 0);
      c2.closePath(); c2.fill();
    } else if (type === 'tesla') {
      // Copper-wound high-voltage arc spire
      c2.strokeStyle = '#9c7852';
      c2.lineWidth = Math.max(1.6, R * 0.15);
      c2.beginPath(); c2.arc(0, 0, R * 0.54, 0, Math.PI * 2); c2.stroke();
      c2.strokeStyle = col;
      c2.lineWidth = Math.max(1.2, R * 0.09);
      for (let i = 0; i < 3; i++) {
        const a = time * 3.8 + i * ((Math.PI * 2) / 3);
        const mx = Math.cos(a + 0.24) * R * 0.48;
        const my = Math.sin(a + 0.24) * R * 0.48;
        c2.beginPath();
        c2.moveTo(Math.cos(a) * R * 0.20, Math.sin(a) * R * 0.20);
        c2.lineTo(mx, my);
        c2.lineTo(Math.cos(a - 0.15) * R * 0.74, Math.sin(a - 0.15) * R * 0.74);
        c2.stroke();
      }
      const orbG = c2.createRadialGradient(0, 0, 1, 0, 0, R * 0.32);
      orbG.addColorStop(0, '#ffffff');
      orbG.addColorStop(0.55, col);
      orbG.addColorStop(1, 'rgba(168,132,217,0)');
      c2.fillStyle = orbG;
      c2.beginPath(); c2.arc(0, 0, R * 0.32, 0, Math.PI * 2); c2.fill();
    } else if (type === 'prism') {
      // Obsidian faceted prism refractor with 4 directional emitters
      c2.rotate(time * 0.65);
      c2.strokeStyle = '#5c5385';
      c2.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        c2.fillStyle = '#252138';
        c2.beginPath();
        c2.moveTo(Math.cos(a - 0.22) * R * 0.32, Math.sin(a - 0.22) * R * 0.32);
        c2.lineTo(Math.cos(a) * R * 0.80, Math.sin(a) * R * 0.80);
        c2.lineTo(Math.cos(a + 0.22) * R * 0.32, Math.sin(a + 0.22) * R * 0.32);
        c2.closePath(); c2.fill(); c2.stroke();
      }
      c2.fillStyle = col;
      c2.beginPath();
      c2.moveTo(0, -R * 0.42); c2.lineTo(R * 0.42, 0); c2.lineTo(0, R * 0.42); c2.lineTo(-R * 0.42, 0);
      c2.closePath(); c2.fill();
      c2.fillStyle = acc;
      c2.beginPath(); c2.arc(0, 0, R * 0.17, 0, Math.PI * 2); c2.fill();
    } else if (type === 'poison') {
      // Sealed iron alchemical chimney with toxic miasma vents
      const vatG = c2.createRadialGradient(0, 0, R * 0.08, 0, 0, R * 0.56);
      vatG.addColorStop(0, acc);
      vatG.addColorStop(0.55, col);
      vatG.addColorStop(1, '#1a3820');
      c2.fillStyle = vatG;
      c2.beginPath(); c2.arc(0, 0, R * 0.54, 0, Math.PI * 2); c2.fill();
      // Iron grate crossbars
      c2.strokeStyle = '#2b332d';
      c2.lineWidth = 2.2;
      c2.stroke();
      c2.beginPath();
      c2.moveTo(-R * 0.5, 0); c2.lineTo(R * 0.5, 0);
      c2.moveTo(0, -R * 0.5); c2.lineTo(0, R * 0.5);
      c2.stroke();
      // Rising miasma wisps
      for (let i = 0; i < 3; i++) {
        const ph = (time * 1.1 + i * 0.33) % 1;
        const ang = i * 2.1 + time * 0.45;
        const dist = R * (0.14 + ph * 0.32);
        c2.fillStyle = acc;
        c2.globalAlpha = (1 - ph) * 0.72;
        c2.beginPath();
        c2.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, R * (0.08 + 0.05 * (1 - ph)), 0, Math.PI * 2);
        c2.fill();
      }
      c2.globalAlpha = 1;
    } else if (type === 'rail') {
      // Dual-rail electromagnetic accelerator with brass capacitor coils
      c2.fillStyle = '#2d323e';
      c2.fillRect(-R * 0.46, -R * 0.28, R * 0.74, R * 0.56);
      c2.fillStyle = '#aeb8c7';
      c2.fillRect(R * 0.04, -R * 0.24, R * 1.12, R * 0.12);
      c2.fillRect(R * 0.04, R * 0.12, R * 1.12, R * 0.12);
      c2.fillStyle = col;
      c2.fillRect(-R * 0.20, -R * 0.08, R * 1.22, R * 0.16);
      c2.fillStyle = acc;
      c2.fillRect(R * 0.12, -R * 0.035, R * 0.94, R * 0.07);
      c2.strokeStyle = col;
      c2.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) {
        const cx = R * (0.28 + k * 0.27);
        c2.beginPath(); c2.moveTo(cx, -R * 0.27); c2.lineTo(cx, R * 0.27); c2.stroke();
      }
    } else if (type === 'sniper') {
      // Anti-materiel long-barrel precision rifle turret with crimson optics
      c2.fillStyle = '#262933';
      c2.strokeStyle = '#636a7a';
      c2.lineWidth = 1.2;
      c2.fillRect(-R * 0.44, -R * 0.22, R * 0.68, R * 0.44);
      c2.strokeRect(-R * 0.44, -R * 0.22, R * 0.68, R * 0.44);
      // Ultra-long dark steel barrel + muzzle brake
      c2.fillStyle = '#8b93a3';
      c2.fillRect(R * 0.20, -R * 0.065, R * 1.10, R * 0.13);
      c2.fillStyle = '#d4dbe6';
      c2.fillRect(R * 1.18, -R * 0.12, R * 0.16, R * 0.24);
      // Crimson scope & laser emitter
      c2.fillStyle = col;
      c2.fillRect(-R * 0.22, -R * 0.30, R * 0.56, R * 0.10);
      c2.fillStyle = acc;
      c2.beginPath(); c2.arc(R * 0.34, -R * 0.25, R * 0.07, 0, Math.PI * 2); c2.fill();
    }

    c2.restore();
    c2.restore();
  }

  function drawTowerIcon(c2, type, s) {
    c2.clearRect(0, 0, s, s);
    c2.save();
    c2.translate(s * 0.48, s * 0.52);
    drawTowerGlyph(c2, type, 2, -0.35, 0, 0.8, s * 0.35);
    c2.restore();
  }

  // Native 32x16 mini biome preview on stage selection cards
  function drawStagePreview(c2, stIdx) {
    const st = STAGES[stIdx];
    const pal = PALETTES[stIdx];
    const pw = c2.canvas.width, ph = c2.canvas.height;
    const cw = pw / COLS, ch = ph / ROWS;
    c2.fillStyle = pal.g[0];
    c2.fillRect(0, 0, pw, ph);
    c2.fillStyle = pal.g[1];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if ((c + r) % 2 === 1) c2.fillRect(c * cw, r * ch, cw, ch);
      }
    }
    st.features.forEach(f => {
      if (f.t === 'R') c2.fillStyle = pal.blockTop;
      else if (f.t === 'W') c2.fillStyle = pal.waterLight;
      else if (f.t === 'L') c2.fillStyle = pal.lavaGlow;
      else if (f.t === 'C') c2.fillStyle = '#6db5c7';
      else if (f.t === 'M') c2.fillStyle = '#d9b462';
      c2.fillRect(f.x * cw, f.y * ch, f.w * cw, f.h * ch);
    });
    // Spawn (crimson rift) & Core (brass-teal bastion)
    c2.fillStyle = '#d94854';
    c2.beginPath();
    c2.arc((st.spawn[0] + 0.5) * cw, (st.spawn[1] + 0.5) * ch, 3.2, 0, Math.PI * 2);
    c2.fill();
    c2.fillStyle = '#e8cf8e';
    c2.beginPath();
    c2.arc((st.core[0] + 0.5) * cw, (st.core[1] + 0.5) * ch, 3.4, 0, Math.PI * 2);
    c2.fill();
  }

  // ---------- UI Builders ----------
  function buildTowerButtons() {
    towerBtns.innerHTML = '';
    TOWER_ORDER.forEach((type, i) => {
      const d = TOWERS[type];
      const b = document.createElement('button');
      b.className = 'tbtn' + (selBuild === type ? ' active' : '');
      b.dataset.type = type;

      const icon = document.createElement('canvas');
      icon.width = 68; icon.height = 68; icon.className = 'ticon';
      drawTowerIcon(icon.getContext('2d'), type, 68);

      const nm = document.createElement('span');
      nm.className = 'tname';
      nm.textContent = Lang.t('tower.' + type + '.name');

      const cost = document.createElement('span');
      cost.className = 'tcost';
      cost.textContent = d.cost + 'G';

      const key = document.createElement('span');
      key.className = 'tkey';
      key.textContent = i === 9 ? '0' : String(i + 1);

      b.appendChild(icon);
      b.appendChild(nm);
      b.appendChild(cost);
      b.appendChild(key);
      b.title = '[' + key.textContent + '] ' + Lang.t('tower.' + type + '.name') + ' — ' + Lang.t('tower.' + type + '.desc') + ' (' + d.cost + 'G)';
      b.addEventListener('click', () => selectBuild(type));
      towerBtns.appendChild(b);
    });
    updateAffordability();
  }

  function updateAffordability() {
    towerBtns.querySelectorAll('.tbtn').forEach(b => {
      const d = TOWERS[b.dataset.type];
      if (d) b.classList.toggle('cant-afford', gold < d.cost);
    });
    if (selTower && !towerPanel.classList.contains('hidden')) {
      const upBtn = towerPanel.querySelector('[data-role="upgrade"]');
      if (upBtn && selTower.lvl < 3) {
        const cost = TOWERS[selTower.type].up[selTower.lvl - 1];
        upBtn.disabled = gold < cost;
      }
    }
  }

  function renderStarsHtml(count) {
    let html = '';
    for (let i = 0; i < 3; i++) {
      html += i < count ? '<span>★</span>' : '<span class="off">★</span>';
    }
    return html;
  }

  function buildMenu() {
    stageCards.innerHTML = '';
    STAGES.forEach((st, i) => {
      const unlocked = i < save.unlocked;
      const rec = save.stages[i];
      const card = document.createElement('button');
      card.className = 'scard' + (unlocked ? '' : ' locked');

      const top = document.createElement('div');
      top.className = 'scard-top';
      const mini = document.createElement('canvas');
      mini.width = 168; mini.height = 84; mini.className = 'scard-mini';
      drawStagePreview(mini.getContext('2d'), i);

      const info = document.createElement('div');
      info.className = 'scard-info';
      const num = document.createElement('div');
      num.className = 'scard-num';
      num.textContent = 'FRONT 0' + (i + 1);
      const nm = document.createElement('div');
      nm.className = 'scard-name';
      nm.textContent = Lang.t('stage.' + st.nameKey);
      const wv = document.createElement('div');
      wv.className = 'scard-waves';
      wv.textContent = Lang.t('waveCount', { n: st.waves.length });
      info.appendChild(num); info.appendChild(nm); info.appendChild(wv);
      top.appendChild(mini); top.appendChild(info);

      const foot = document.createElement('div');
      foot.className = 'scard-foot';
      if (!unlocked) {
        const lk = document.createElement('span');
        lk.className = 'scard-locked';
        lk.textContent = '— ' + Lang.t('locked');
        foot.appendChild(lk);
      } else {
        const stars = document.createElement('span');
        stars.className = 'scard-stars';
        const earned = rec && rec.cleared ? (rec.bestStars || 1) : 0;
        stars.innerHTML = renderStarsHtml(earned);
        const sc = document.createElement('span');
        sc.className = 'scard-score';
        sc.textContent = Lang.t('best') + ' ' + (rec ? rec.bestScore : 0);
        foot.appendChild(stars); foot.appendChild(sc);
      }

      card.appendChild(top); card.appendChild(foot);
      if (unlocked) {
        card.addEventListener('click', () => {
          AudioSys.unlock();
          AudioSys.play('click');
          startStage(i);
        });
      }
      stageCards.appendChild(card);
    });
  }

  function buildHowto() {
    howtoList.innerHTML = '';
    const lines = Lang.t('howtoBody');
    if (Array.isArray(lines)) {
      lines.forEach(line => {
        const li = document.createElement('li');
        li.textContent = line;
        howtoList.appendChild(li);
      });
    }
    enemyGuideList.innerHTML = '';
    ENEMY_ORDER.forEach(key => {
      const d = ENEMIES[key];
      const row = document.createElement('div');
      row.className = 'eg-row';
      const dot = document.createElement('span');
      dot.className = 'eg-dot';
      dot.style.background = d.color;
      const nm = document.createElement('span');
      nm.className = 'eg-name';
      nm.textContent = Lang.t('enemy.' + key);
      const desc = document.createElement('span');
      desc.className = 'eg-desc';
      desc.textContent = Lang.t('enemyGuide.' + key);
      row.appendChild(dot); row.appendChild(nm); row.appendChild(desc);
      enemyGuideList.appendChild(row);
    });
  }

  function rebuildDynamicUI() {
    hudCache = {};
    buildTowerButtons();
    buildMenu();
    buildHowto();
    if (selTower) showTowerPanel(selTower);
    updateSendButton();
    updateHud(true);
  }

  // ---------- Stage Setup & Serious HiDPI Biome Terrain ----------
  function buildGrid(st) {
    grid = [];
    for (let r = 0; r < ROWS; r++) grid.push(new Array(COLS).fill('G'));
    st.features.forEach(f => {
      for (let y = f.y; y < f.y + f.h; y++)
        for (let x = f.x; x < f.x + f.w; x++)
          if (y >= 0 && y < ROWS && x >= 0 && x < COLS) grid[y][x] = f.t;
    });
    grid[st.spawn[1]][st.spawn[0]] = 'G';
    grid[st.core[1]][st.core[0]] = 'G';
  }

  function tileRect(c, r) {
    const x0 = Math.floor(c * CW);
    const y0 = Math.floor(r * CH);
    const x1 = Math.floor((c + 1) * CW);
    const y1 = Math.floor((r + 1) * CH);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function renderStaticTerrain() {
    const pal = PALETTES[stageIdx];
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.clearRect(0, 0, W, H);

    // 1. Base tiles & serious biome micro-details
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = grid[r][c];
        const { x, y, w, h } = tileRect(c, r);

        if (t === 'G' || t === 'C' || t === 'M') {
          tctx.fillStyle = pal.g[(c + r) % 2];
          tctx.fillRect(x, y, w, h);

          if (t === 'G') {
            const h1 = tileHash(c, r, stageIdx * 11 + 1);
            const h2 = tileHash(c, r, stageIdx * 11 + 2);
            const h3 = tileHash(c, r, stageIdx * 11 + 3);
            if (pal.biome === 'meadow') {
              // Overcast moorland tufts & weathered pebbles
              if (h1 > 0.42) {
                tctx.strokeStyle = pal.speck;
                tctx.lineWidth = 1.2;
                const gx = x + w * (0.2 + h2 * 0.6), gy = y + h * (0.4 + h3 * 0.45);
                tctx.beginPath();
                tctx.moveTo(gx, gy); tctx.lineTo(gx - 2.5, gy - 5);
                tctx.moveTo(gx + 1, gy); tctx.lineTo(gx + 3.5, gy - 4);
                tctx.stroke();
              }
              if (h1 > 0.80) {
                tctx.fillStyle = 'rgba(130,136,142,0.22)';
                tctx.beginPath();
                tctx.ellipse(x + w * (0.25 + h3 * 0.5), y + h * (0.25 + h2 * 0.5), 3.2, 1.8, h1 * 2, 0, Math.PI * 2);
                tctx.fill();
              }
            } else if (pal.biome === 'canyon') {
              if (h1 > 0.42) {
                tctx.strokeStyle = 'rgba(20, 14, 10, 0.34)';
                tctx.lineWidth = 1.1;
                const cx = x + w * (0.18 + h2 * 0.45), cy = y + h * (0.3 + h3 * 0.4);
                tctx.beginPath();
                tctx.moveTo(cx, cy); tctx.lineTo(cx + 8, cy + 3); tctx.lineTo(cx + 14, cy - 2);
                tctx.stroke();
              }
            } else if (pal.biome === 'forest') {
              if (h1 > 0.38) {
                tctx.fillStyle = pal.speck;
                tctx.globalAlpha = 0.48;
                tctx.beginPath();
                tctx.ellipse(x + w * (0.25 + h2 * 0.5), y + h * (0.25 + h3 * 0.5), 5, 2.2, h1 * 3, 0, Math.PI * 2);
                tctx.fill();
                tctx.globalAlpha = 1;
              }
            } else if (pal.biome === 'frozen') {
              if (h1 > 0.45) {
                tctx.strokeStyle = 'rgba(205, 232, 248, 0.20)';
                tctx.lineWidth = 1;
                const sx = x + w * (0.2 + h2 * 0.5), sy = y + h * (0.25 + h3 * 0.5);
                tctx.beginPath();
                tctx.moveTo(sx, sy); tctx.lineTo(sx + 9, sy + 4);
                tctx.moveTo(sx + 4, sy + 2); tctx.lineTo(sx + 7, sy - 4);
                tctx.stroke();
              }
            } else if (pal.biome === 'volcano') {
              if (h1 > 0.52) {
                tctx.strokeStyle = 'rgba(235, 96, 38, 0.24)';
                tctx.lineWidth = 1.1;
                const vx = x + w * (0.18 + h2 * 0.45), vy = y + h * (0.3 + h3 * 0.4);
                tctx.beginPath();
                tctx.moveTo(vx, vy); tctx.lineTo(vx + 8, vy + 3.5); tctx.lineTo(vx + 15, vy + 0.5);
                tctx.stroke();
              }
            } else if (pal.biome === 'fortress') {
              tctx.strokeStyle = 'rgba(135, 145, 175, 0.10)';
              tctx.lineWidth = 1;
              tctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
              if (h1 > 0.78) {
                tctx.strokeStyle = 'rgba(10, 12, 18, 0.40)';
                tctx.beginPath();
                tctx.moveTo(x + 5, y + h * h2); tctx.lineTo(x + w - 6, y + h * h3);
                tctx.stroke();
              }
            } else if (pal.biome === 'swamp') {
              // Murky bog reeds & dark water puddles
              if (h1 > 0.58) {
                tctx.fillStyle = 'rgba(16, 34, 28, 0.48)';
                tctx.beginPath();
                tctx.ellipse(x + w * (0.3 + h2 * 0.4), y + h * (0.35 + h3 * 0.35), 7, 3.5, h1, 0, Math.PI * 2);
                tctx.fill();
              } else if (h1 < 0.28) {
                tctx.strokeStyle = pal.speck;
                tctx.lineWidth = 1.2;
                const rx = x + w * (0.25 + h2 * 0.5), ry = y + h * (0.55 + h3 * 0.3);
                tctx.beginPath();
                tctx.moveTo(rx, ry); tctx.lineTo(rx - 2, ry - 7);
                tctx.moveTo(rx + 3, ry); tctx.lineTo(rx + 4, ry - 6);
                tctx.stroke();
              }
            } else if (pal.biome === 'infernal') {
              // Charred iron flagstones & smoldering slag veins
              tctx.strokeStyle = 'rgba(18, 10, 9, 0.45)';
              tctx.lineWidth = 1;
              tctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
              if (h1 > 0.58) {
                tctx.strokeStyle = 'rgba(245, 112, 42, 0.28)';
                tctx.lineWidth = 1.2;
                const ix = x + w * (0.2 + h2 * 0.45), iy = y + h * (0.25 + h3 * 0.45);
                tctx.beginPath();
                tctx.moveTo(ix, iy); tctx.lineTo(ix + 10, iy + 4);
                tctx.stroke();
              }
            }
          }

          // Restrained tactical grid hairline + intersection tick
          tctx.strokeStyle = pal.gridLine;
          tctx.lineWidth = 1;
          tctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        } else if (t === 'W') {
          tctx.fillStyle = pal.water;
          tctx.fillRect(x, y, w, h);
        } else if (t === 'L') {
          tctx.fillStyle = pal.lava;
          tctx.fillRect(x, y, w, h);
        }
      }
    }

    // 2. Water / Lava beveled embankments
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = grid[r][c];
        if (t !== 'W' && t !== 'L') continue;
        const { x, y, w, h } = tileRect(c, r);
        const rimCol = t === 'W' ? 'rgba(130, 185, 215, 0.22)' : 'rgba(245, 160, 58, 0.45)';
        const depthCol = t === 'W' ? 'rgba(6, 14, 24, 0.52)' : 'rgba(28, 6, 4, 0.58)';
        tctx.fillStyle = depthCol;
        if (r > 0 && grid[r - 1][c] !== t) tctx.fillRect(x, y, w, 5);
        if (c > 0 && grid[r][c - 1] !== t) tctx.fillRect(x, y, 5, h);
        tctx.fillStyle = rimCol;
        if (r < ROWS - 1 && grid[r + 1][c] !== t) tctx.fillRect(x, y + h - 2.5, w, 2.5);
        if (c < COLS - 1 && grid[r][c + 1] !== t) tctx.fillRect(x + w - 2.5, y, 2.5, h);
      }
    }

    // 3. Elevated Obstacles (Rocks / Dark Cedar Canopies / Obsidian Fortifications)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c] !== 'R') continue;
        const { x, y, w, h } = tileRect(c, r);

        // Deep cast drop shadow onto south/east neighbors
        tctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        if (r < ROWS - 1 && grid[r + 1][c] !== 'R') tctx.fillRect(x + 4, y + h, w, 8);
        if (c < COLS - 1 && grid[r][c + 1] !== 'R') tctx.fillRect(x + w, y + 4, 7, h);

        if (pal.biome === 'forest') {
          tctx.fillStyle = pal.g[(c + r) % 2];
          tctx.fillRect(x, y, w, h);
          tctx.fillStyle = pal.blockSide;
          tctx.beginPath(); tctx.arc(x + w * 0.54, y + h * 0.58, CELL * 0.46, 0, Math.PI * 2); tctx.fill();
          tctx.fillStyle = pal.block;
          tctx.beginPath(); tctx.arc(x + w * 0.50, y + h * 0.48, CELL * 0.43, 0, Math.PI * 2); tctx.fill();
          tctx.fillStyle = pal.blockTop;
          tctx.beginPath(); tctx.arc(x + w * 0.42, y + h * 0.39, CELL * 0.27, 0, Math.PI * 2); tctx.fill();
        } else {
          tctx.fillStyle = pal.blockSide;
          tctx.fillRect(x, y, w, h);
          tctx.fillStyle = pal.block;
          tctx.fillRect(x + 2, y + 2, w - 4, h - 6);
          tctx.fillStyle = pal.blockTop;
          tctx.fillRect(x + 3, y + 3, w - 6, Math.round(h * 0.34));
          tctx.fillStyle = 'rgba(255,255,255,0.08)';
          tctx.fillRect(x + 3, y + 3, w - 6, 2);
          if (pal.biome === 'fortress' || pal.biome === 'infernal') {
            tctx.strokeStyle = pal.biome === 'infernal'
              ? 'rgba(215, 92, 52, 0.34)'
              : 'rgba(190, 165, 115, 0.26)';
            tctx.lineWidth = 1.1;
            tctx.strokeRect(x + 6, y + 6, w - 12, h - 12);
          }
        }
      }
    }

    // 4. Dramatic battle-theatre vignette baked onto terrain
    const vig = tctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.30, W * 0.5, H * 0.5, W * 0.66);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4, 5, 9, 0.48)');
    tctx.fillStyle = vig;
    tctx.fillRect(0, 0, W, H);
  }

  function initAmbientMotes() {
    ambientMotes = [];
    for (let i = 0; i < 28; i++) {
      ambientMotes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 16,
        vy: -5 - Math.random() * 14,
        r: 1.0 + Math.random() * 2.0,
        ph: Math.random() * Math.PI * 2
      });
    }
  }

  function initMenuEmbers() {
    menuEmbers = [];
    for (let i = 0; i < 42; i++) {
      menuEmbers.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.35) * 18,
        vy: -10 - Math.random() * 22,
        r: 1.0 + Math.random() * 2.2,
        ph: Math.random() * Math.PI * 2,
        hot: Math.random() > 0.35
      });
    }
  }

  function startStage(i) {
    stageIdx = i;
    stage = STAGES[i];
    totalWaves = stage.waves.length;
    buildGrid(stage);
    renderStaticTerrain();
    initAmbientMotes();

    towers = []; towerMap = {};
    enemies = []; projs = []; parts = []; beams = []; rings = []; floats = []; scars = [];
    wave = 0; gold = stage.gold; lives = stage.lives; score = 0; kills = 0;
    phase = 'prep'; prepT = 8; spawnQ = []; spawnT = 0;
    selBuild = null; selTower = null; hoverCell = null; hoverCheckCache = null;
    shakeT = 0; coreFlashT = 0;
    paused = false;
    timeScale = 1;
    btnSpeed.textContent = '1x';
    btnSpeed.classList.remove('fast');
    bossBar.classList.add('hidden');
    screen = 'play';

    updateBasePath();
    hideAllOverlays();
    AudioSys.startBgm(stage.bgm);
    rebuildDynamicUI();
    towerPanel.classList.add('hidden');
  }

  function hideAllOverlays() {
    menuScreen.classList.add('hidden');
    howtoScreen.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    endScreen.classList.add('hidden');
  }

  function openHowto(from) {
    howtoReturnTo = from;
    menuScreen.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    howtoScreen.classList.remove('hidden');
  }

  function closeHowto() {
    howtoScreen.classList.add('hidden');
    if (howtoReturnTo === 'pause' && screen === 'play') {
      pauseScreen.classList.remove('hidden');
    } else {
      menuScreen.classList.remove('hidden');
    }
  }

  function toMenu() {
    screen = 'menu';
    paused = false;
    selBuild = null;
    selTower = null;
    towerPanel.classList.add('hidden');
    bossBar.classList.add('hidden');
    AudioSys.setBgmDucked(false);
    AudioSys.startBgm('menu');
    hideAllOverlays();
    menuScreen.classList.remove('hidden');
    buildMenu();
  }

  // ---------- Pathfinding ----------
  function walkable(c, r, extraBlocked, startCell) {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
    const t = grid[r][c];
    if (t === 'R' || t === 'W' || t === 'L') return false;
    if (startCell && startCell[0] === c && startCell[1] === r) return true;
    if (extraBlocked && extraBlocked[0] === c && extraBlocked[1] === r) return false;
    if (towerMap[r * COLS + c]) return false;
    return true;
  }

  function bfsFromCore(extraBlocked, startCell) {
    const dist = new Int16Array(COLS * ROWS).fill(-1);
    const prev = new Int16Array(COLS * ROWS).fill(-1);
    const cc = stage.core[0], cr = stage.core[1];
    const q = [cr * COLS + cc];
    dist[cr * COLS + cc] = 0;
    let head = 0;
    while (head < q.length) {
      const idx = q[head++];
      const c = idx % COLS, r = (idx / COLS) | 0;
      const nb = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
      for (let k = 0; k < 4; k++) {
        const nc = nb[k][0], nr = nb[k][1];
        if (!walkable(nc, nr, extraBlocked, startCell)) continue;
        const ni = nr * COLS + nc;
        if (dist[ni] === -1) {
          dist[ni] = dist[idx] + 1;
          prev[ni] = idx;
          q.push(ni);
        }
      }
    }
    return { dist, prev };
  }

  function extractPathFromPrev(prev, sc, sr) {
    const cells = [];
    let idx = sr * COLS + sc;
    let guard = 0;
    while (idx !== -1 && guard++ < COLS * ROWS + 2) {
      cells.push([idx % COLS, (idx / COLS) | 0]);
      idx = prev[idx];
    }
    return cells;
  }

  function pathCells(sc, sr, extraBlocked, startCell) {
    const { dist, prev } = bfsFromCore(extraBlocked, startCell);
    if (dist[sr * COLS + sc] === -1) return null;
    return extractPathFromPrev(prev, sc, sr);
  }

  function updateBasePath() {
    if (!stage) { basePath = null; return; }
    basePath = pathCells(stage.spawn[0], stage.spawn[1], null, null);
    hoverCheckCache = null;
  }

  function centerOf(c, r) { return { x: (c + 0.5) * CW, y: (r + 0.5) * CH }; }

  // Remaining pixel distance along an enemy's current path to the Bastion Core
  function computePathRemaining(e) {
    if (!e.path || e.wp >= e.path.length) return 0;
    let total = Math.hypot(e.path[e.wp].x - e.x, e.path[e.wp].y - e.y);
    for (let i = e.wp; i < e.path.length - 1; i++) {
      total += Math.hypot(e.path[i + 1].x - e.path[i].x, e.path[i + 1].y - e.path[i].y);
    }
    return total;
  }

  // ---------- Placement & Towers ----------
  function placementCheck(type, c, r) {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return { ok: false, msg: 'noBuild' };
    const t = grid[r][c];
    if (t === 'R' || t === 'W' || t === 'L') return { ok: false, msg: 'noBuild' };
    if (towerMap[r * COLS + c]) return { ok: false, msg: 'noBuild' };
    if (c === stage.spawn[0] && r === stage.spawn[1]) return { ok: false, msg: 'noBuild' };
    if (c === stage.core[0] && r === stage.core[1]) return { ok: false, msg: 'noBuild' };
    if (gold < TOWERS[type].cost) return { ok: false, msg: 'notGold' };

    for (const e of enemies) {
      if (e.dead || e.flying) continue;
      const ec = Math.min(COLS - 1, Math.max(0, Math.floor(e.x / CW)));
      const er = Math.min(ROWS - 1, Math.max(0, Math.floor(e.y / CH)));
      if (ec === c && er === r) return { ok: false, msg: 'enemyOnTile' };
    }

    const bfs = bfsFromCore([c, r], null);
    if (bfs.dist[stage.spawn[1] * COLS + stage.spawn[0]] === -1) {
      return { ok: false, msg: 'blocked' };
    }
    for (const e of enemies) {
      if (e.dead || e.flying) continue;
      const ec = Math.min(COLS - 1, Math.max(0, Math.floor(e.x / CW)));
      const er = Math.min(ROWS - 1, Math.max(0, Math.floor(e.y / CH)));
      if (bfs.dist[er * COLS + ec] === -1) return { ok: false, msg: 'blocked' };
    }

    const previewPath = extractPathFromPrev(bfs.prev, stage.spawn[0], stage.spawn[1]);
    return { ok: true, previewPath };
  }

  function placeTower(type, c, r) {
    const chk = placementCheck(type, c, r);
    if (!chk.ok) {
      toast(Lang.t(chk.msg));
      AudioSys.play('error');
      return false;
    }
    const terr = grid[r][c];
    const t = {
      type, c, r, lvl: 1,
      x: (c + 0.5) * CW, y: (r + 0.5) * CH,
      cd: 0, invested: TOWERS[type].cost,
      rangeMul: terr === 'C' ? 1.15 : 1,
      rateMul: terr === 'M' ? 1.2 : 1,
      aim: Math.atan2(stage.core[1] - r, stage.core[0] - c),
      recoil: 0, muzzle: 0
    };
    towers.push(t);
    towerMap[r * COLS + c] = t;
    gold -= TOWERS[type].cost;
    AudioSys.play('place');
    rings.push({ x: t.x, y: t.y, r: 8, maxR: CELL * 0.95, life: 0.34, maxLife: 0.34, col: '#d4b06a', lw: 2.6 });
    spawnBurst(t.x, t.y, '#c8beb0', 7, 82, true);
    updateBasePath();
    recomputeEnemyPaths();
    updateAffordability();
    return true;
  }

  function towerStatsForLevel(t, lvl) {
    const d = TOWERS[t.type];
    const lv = lvl - 1;
    return {
      dmg: d.dmg ? d.dmg[lv] : 0,
      range: d.range[lv] * t.rangeMul,
      rate: d.rate ? d.rate[lv] * t.rateMul : 0,
      splash: d.splash ? d.splash[lv] * CW : 0,
      splashFalloff: d.splashFalloff || 0.65,
      slow: d.slow ? d.slow[lv] : 0,
      chain: d.chain ? d.chain[lv] : 0,
      dps: d.dps ? Math.round(d.dps[lv] * t.rateMul * 10) / 10 : 0,
      armorPierce: !!d.armorPierce
    };
  }
  function towerStats(t) { return towerStatsForLevel(t, t.lvl); }

  function upgradeTower(t) {
    if (t.lvl >= 3) return;
    const cost = TOWERS[t.type].up[t.lvl - 1];
    if (gold < cost) {
      toast(Lang.t('notGold'));
      AudioSys.play('error');
      return;
    }
    gold -= cost;
    t.lvl++;
    t.invested += cost;
    AudioSys.play('upgrade');
    rings.push({ x: t.x, y: t.y, r: 10, maxR: CELL * 1.25, life: 0.42, maxLife: 0.42, col: '#e8c474', lw: 3.2 });
    spawnBurst(t.x, t.y, '#f0d399', 12, 120, false);
    showTowerPanel(t);
    updateAffordability();
  }

  function sellTower(t) {
    const refund = Math.floor(t.invested * 0.6);
    gold += refund;
    towers = towers.filter(x => x !== t);
    delete towerMap[t.r * COLS + t.c];
    AudioSys.play('sell');
    floats.push({ x: t.x, y: t.y - 10, text: '+' + refund + 'G', col: '#e8c474', life: 0.9, maxLife: 0.9 });
    spawnBurst(t.x, t.y, '#9c968c', 8, 85, true);
    selTower = null;
    towerPanel.classList.add('hidden');
    updateBasePath();
    recomputeEnemyPaths();
    updateAffordability();
  }

  function recomputeEnemyPaths() {
    const { dist, prev } = bfsFromCore(null, null);
    for (const e of enemies) {
      if (e.dead || e.flying) continue;
      const c = Math.min(COLS - 1, Math.max(0, Math.floor(e.x / CW)));
      const r = Math.min(ROWS - 1, Math.max(0, Math.floor(e.y / CH)));
      if (dist[r * COLS + c] !== -1) {
        const cells = extractPathFromPrev(prev, c, r);
        const pts = [{ x: e.x, y: e.y }];
        for (let i = 1; i < cells.length; i++) pts.push(centerOf(cells[i][0], cells[i][1]));
        e.path = pts;
        e.wp = 1;
        e.remDist = computePathRemaining(e);
      }
    }
  }

  // ---------- Particles & Scorch Scars ----------
  function spawnBurst(x, y, col, count, speed, smoky) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.30 + Math.random() * 0.70) * speed;
      parts.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - (smoky ? 14 : 0),
        life: (smoky ? 0.45 : 0.30) + Math.random() * 0.28,
        maxLife: smoky ? 0.72 : 0.56,
        col,
        r: (smoky ? 3.2 : 1.6) + Math.random() * (smoky ? 3.4 : 2.4),
        smoke: !!smoky
      });
    }
  }

  function addScorch(x, y, rad) {
    scars.push({ x, y, r: rad, life: 14, maxLife: 14 });
    if (scars.length > 28) scars.shift();
  }

  // ---------- Waves ----------
  function hpMul() {
    return (1 + 0.18 * stageIdx) * (1 + 0.07 * (wave - 1));
  }

  function startWave() {
    wave++;
    phase = 'active';
    spawnT = 0;
    spawnQ = [];
    let cursor = 0;
    const spec = stage.waves[wave - 1];
    let hasBoss = false;
    for (const [type, count, gap] of spec) {
      for (let i = 0; i < count; i++) {
        spawnQ.push({ type, t: cursor });
        cursor += gap;
        if (type === 'boss') hasBoss = true;
      }
      cursor += 0.8;
    }
    AudioSys.play('horn');
    if (hasBoss) {
      AudioSys.play('roar');
      banner(Lang.t('bossBanner'), true);
      toast(Lang.t('bossIn'));
      shakeT = Math.max(shakeT, 0.45);
    } else {
      banner(Lang.t('waveFormat', { cur: wave, total: totalWaves }), false);
    }
    updateSendButton();
  }

  function manualSend() {
    if (phase !== 'prep' || screen !== 'play' || paused) return;
    gold += 10;
    const sp = centerOf(stage.spawn[0], stage.spawn[1]);
    floats.push({ x: sp.x + 28, y: sp.y - 14, text: '+10G', col: '#93cfa3', life: 1.0, maxLife: 1.0 });
    startWave();
    updateAffordability();
  }

  function spawnEnemy(type) {
    const d = ENEMIES[type];
    const hp = Math.round(d.hp * (type === 'boss'
      ? (1 + 0.12 * stageIdx) * (1 + 0.018 * (wave - 1))
      : hpMul()));
    const sc = stage.spawn[0], sr = stage.spawn[1];
    const pos = centerOf(sc, sr);
    const e = {
      type, hp, maxHp: hp,
      spd: d.spd, reward: d.reward, cd: d.cd, pts: d.pts,
      armor: d.armor || 0, slowRes: d.slowRes || 0,
      heal: d.heal || 0, flying: !!d.flying, explosive: !!d.explosive,
      x: pos.x + (Math.random() - 0.5) * 14,
      y: pos.y + (Math.random() - 0.5) * 14,
      dist: 0, remDist: 99999, wp: 1, path: null,
      slowT: 0, slowAmt: 0, poisonT: 0, poisonDps: 0,
      healPulseT: 0, flash: 0, angle: 0, bobPh: Math.random() * Math.PI * 2,
      dead: false
    };
    if (e.flying) {
      const core = centerOf(stage.core[0], stage.core[1]);
      e.path = [{ x: e.x, y: e.y }, core];
    } else {
      const cells = basePath || pathCells(sc, sr, null, null);
      const pts = [{ x: e.x, y: e.y }];
      if (cells) for (let i = 1; i < cells.length; i++) pts.push(centerOf(cells[i][0], cells[i][1]));
      else pts.push(centerOf(stage.core[0], stage.core[1]));
      e.path = pts;
    }
    e.remDist = computePathRemaining(e);
    enemies.push(e);
  }

  // ---------- Combat ----------
  function applyDamage(e, amt, armorPierce) {
    if (e.dead) return;
    const red = armorPierce ? Math.max(1, amt) : Math.max(1, amt - e.armor);
    e.hp -= red;
    e.flash = 0.12;
    if (e.hp <= 0 && !e.dead) killEnemy(e);
  }

  function killEnemy(e) {
    e.dead = true;
    gold += e.reward;
    score += e.pts;
    kills++;
    const d = ENEMIES[e.type];
    if (e.explosive) {
      AudioSys.play('boom', 0.65);
      rings.push({ x: e.x, y: e.y, r: 6, maxR: CELL * 1.35, life: 0.36, maxLife: 0.36, col: '#e88b3a', lw: 3 });
      spawnBurst(e.x, e.y, '#282220', 8, 90, true);
      spawnBurst(e.x, e.y, '#f2a44b', 12, 165, false);
      addScorch(e.x, e.y, CELL * 0.55);
    } else {
      AudioSys.play('pop');
      const count = e.type === 'boss' ? 26 : 9;
      spawnBurst(e.x, e.y, '#262326', Math.ceil(count * 0.6), 70, true);
      spawnBurst(e.x, e.y, d.color, count, e.type === 'boss' ? 220 : 135, false);
      spawnBurst(e.x, e.y, d.accent, Math.ceil(count * 0.45), 95, false);
    }
    if (e.type === 'boss') {
      rings.push({ x: e.x, y: e.y, r: 10, maxR: CELL * 2.6, life: 0.65, maxLife: 0.65, col: '#e6b85c', lw: 4 });
      addScorch(e.x, e.y, CELL * 0.95);
      shakeT = Math.max(shakeT, 0.55);
    }
    floats.push({
      x: e.x, y: e.y - d.r * CELL - 4,
      text: '+' + e.reward + 'G',
      col: '#ebd08e',
      life: 0.8, maxLife: 0.8
    });
    updateAffordability();
  }

  // Prioritize the hostile genuinely closest to breaching the Bastion Core (handles flyers & ground fairly!)
  function pickTarget(t, rangePx) {
    let best = null, bestRem = Infinity;
    const r2 = rangePx * rangePx;
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - t.x, dy = e.y - t.y;
      if (dx * dx + dy * dy <= r2 && e.remDist < bestRem) {
        best = e; bestRem = e.remDist;
      }
    }
    return best;
  }

  function buildLightningPts(x1, y1, x2, y2) {
    const pts = [{ x: x1, y: y1 }];
    const dx = x2 - x1, dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const segs = Math.max(3, Math.min(7, Math.floor(dist / 22)));
    const nx = -dy / (dist || 1), ny = dx / (dist || 1);
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const jitter = (Math.random() - 0.5) * 18;
      pts.push({ x: x1 + dx * f + nx * jitter, y: y1 + dy * f + ny * jitter });
    }
    pts.push({ x: x2, y: y2 });
    return pts;
  }

  function fire(t, e, st) {
    t.aim = Math.atan2(e.y - t.y, e.x - t.x);
    t.recoil = 1.0;
    t.muzzle = 0.09;
    const kind = TOWERS[t.type].kind;
    const muzzleX = t.x + Math.cos(t.aim) * CELL * 0.42;
    const muzzleY = t.y + Math.sin(t.aim) * CELL * 0.42;

    if (kind === 'shot') {
      projs.push({
        x: muzzleX, y: muzzleY, px: muzzleX, py: muzzleY,
        tx: e.x, ty: e.y, target: e, spd: 940, dmg: st.dmg,
        kind: 'shot', color: TOWERS[t.type].color, accent: TOWERS[t.type].accent, done: false
      });
      AudioSys.play('shoot');
    } else if (kind === 'shell') {
      projs.push({
        x: muzzleX, y: muzzleY, px: muzzleX, py: muzzleY,
        tx: e.x, ty: e.y, target: e, spd: t.type === 'mortar' ? 390 : 450,
        dmg: st.dmg, splash: st.splash, splashFalloff: st.splashFalloff,
        kind: 'shell', color: TOWERS[t.type].color, accent: TOWERS[t.type].accent, done: false
      });
      spawnBurst(muzzleX, muzzleY, '#3a3735', 4, 48, true);
      spawnBurst(muzzleX, muzzleY, '#ebbf7a', 4, 72, false);
      AudioSys.play(t.type === 'mortar' ? 'mortar' : 'cannon');
    } else if (kind === 'chain') {
      const hit = [e];
      let cur = e;
      for (let i = 0; i < st.chain; i++) {
        let next = null, nd = 2.35 * CW;
        for (const o of enemies) {
          if (o.dead || hit.includes(o)) continue;
          const d = Math.hypot(o.x - cur.x, o.y - cur.y);
          if (d < nd) { nd = d; next = o; }
        }
        if (!next) break;
        hit.push(next); cur = next;
      }
      let px = t.x, py = t.y;
      for (const h of hit) {
        beams.push({
          pts: buildLightningPts(px, py, h.x, h.y),
          life: 0.20, maxLife: 0.20,
          color: TOWERS[t.type].color, width: 2.5, style: 'lightning'
        });
        px = h.x; py = h.y;
        applyDamage(h, st.dmg, false);
        spawnBurst(h.x, h.y, TOWERS[t.type].accent, 3, 72, false);
      }
      AudioSys.play('zap');
    } else if (kind === 'rail') {
      const isSniper = t.type === 'sniper';
      beams.push({
        pts: [{ x: muzzleX, y: muzzleY }, { x: e.x, y: e.y }],
        life: isSniper ? 0.22 : 0.28, maxLife: isSniper ? 0.22 : 0.28,
        color: TOWERS[t.type].color, width: isSniper ? 3.2 : 4.6, style: 'rail'
      });
      rings.push({ x: e.x, y: e.y, r: 4, maxR: isSniper ? 22 : 28, life: 0.24, maxLife: 0.24, col: TOWERS[t.type].accent, lw: 2.4 });
      spawnBurst(muzzleX, muzzleY, '#3a3538', 3, 45, true);
      spawnBurst(e.x, e.y, TOWERS[t.type].accent, 8, 155, false);
      applyDamage(e, st.dmg, st.armorPierce);
      AudioSys.play(isSniper ? 'sniper' : 'rail');
    }
  }

  // ---------- Update Loop ----------
  function update(dt) {
    gameTime += dt;
    shakeT = Math.max(0, shakeT - dt);
    coreFlashT = Math.max(0, coreFlashT - dt);

    for (const m of ambientMotes) {
      m.x += (m.vx + Math.sin(gameTime + m.ph) * 6) * dt;
      m.y += m.vy * dt;
      if (m.y < -6) { m.y = H + 6; m.x = Math.random() * W; }
      if (m.x < -6) m.x = W + 6;
      if (m.x > W + 6) m.x = -6;
    }

    if (phase === 'active') {
      spawnT += dt;
      while (spawnQ.length && spawnQ[0].t <= spawnT) spawnEnemy(spawnQ.shift().type);
    } else if (phase === 'prep') {
      prepT -= dt;
      if (prepT <= 0) startWave();
    }

    // Enemies
    for (const e of enemies) {
      if (e.dead) continue;

      if (e.poisonT > 0) {
        e.poisonT -= dt;
        e.hp -= e.poisonDps * dt;
        if (Math.random() < dt * 5) {
          parts.push({ x: e.x + (Math.random() - 0.5) * 14, y: e.y, vx: 0, vy: -22, life: 0.38, maxLife: 0.38, col: '#7ec77e', r: 2.2, smoke: true });
        }
        if (e.poisonT <= 0) { e.poisonT = 0; e.poisonDps = 0; }
        if (e.hp <= 0) { killEnemy(e); continue; }
      }

      if (e.heal) {
        let healedAny = false;
        const r2 = (2 * CW) * (2 * CW);
        for (const o of enemies) {
          if (o.dead || o === e) continue;
          const dx = o.x - e.x, dy = o.y - e.y;
          if (dx * dx + dy * dy <= r2 && o.hp < o.maxHp) {
            o.hp = Math.min(o.maxHp, o.hp + e.heal * dt);
            healedAny = true;
          }
        }
        e.healPulseT -= dt;
        if (healedAny && e.healPulseT <= 0) {
          e.healPulseT = 0.85;
          rings.push({ x: e.x, y: e.y, r: 8, maxR: 2 * CW, life: 0.5, maxLife: 0.5, col: 'rgba(201,111,143,0.62)', lw: 1.8 });
        }
      }

      const slow = e.slowT > 0 ? (1 - e.slowAmt) : 1;
      if (e.slowT > 0) {
        e.slowT -= dt;
        if (e.slowT <= 0) { e.slowT = 0; e.slowAmt = 0; }
      }

      let remaining = e.spd * slow * dt * CW;
      let guard = 0;
      while (remaining > 0 && guard++ < 8) {
        const wp = e.path[e.wp];
        if (!wp) { reachCore(e); break; }
        const dx = wp.x - e.x, dy = wp.y - e.y;
        const d = Math.hypot(dx, dy);
        e.angle = Math.atan2(dy, dx);
        if (d <= remaining) {
          e.x = wp.x; e.y = wp.y; e.dist += d; remaining -= d; e.wp++;
          if (e.wp >= e.path.length) { reachCore(e); break; }
        } else {
          e.x += (dx / d) * remaining; e.y += (dy / d) * remaining;
          e.dist += remaining; remaining = 0;
        }
      }
      if (screen !== 'play') return;
      e.remDist = computePathRemaining(e);
      e.flash = Math.max(0, e.flash - dt);
    }

    // Towers
    let frostAffected = false;
    let poisonAffected = false;
    for (const t of towers) {
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 6);
      if (t.muzzle > 0) t.muzzle = Math.max(0, t.muzzle - dt);

      const st = towerStats(t);
      const kind = TOWERS[t.type].kind;
      const rangePx = st.range * CW;
      const r2 = rangePx * rangePx;

      if (kind === 'slow') {
        for (const e of enemies) {
          if (e.dead) continue;
          const dx = e.x - t.x, dy = e.y - t.y;
          if (dx * dx + dy * dy <= r2) {
            const eff = st.slow * (1 - e.slowRes);
            // Smoothly hand off even when transitioning from stronger to weaker slow aura
            if (eff >= e.slowAmt || e.slowT < 0.16) {
              e.slowAmt = eff;
              e.slowT = 0.72;
            }
            frostAffected = true;
          }
        }
      } else if (kind === 'poison') {
        for (const e of enemies) {
          if (e.dead) continue;
          const dx = e.x - t.x, dy = e.y - t.y;
          if (dx * dx + dy * dy <= r2) {
            if (st.dps >= e.poisonDps || e.poisonT < 0.18) {
              e.poisonDps = st.dps;
              e.poisonT = 0.92;
            }
            poisonAffected = true;
          }
        }
      } else {
        t.cd -= dt;
        if (t.cd <= 0) {
          const tgt = pickTarget(t, rangePx);
          if (tgt) { fire(t, tgt, st); t.cd = 1 / st.rate; }
          else t.cd = 0;
        }
      }
    }
    if (frostAffected) AudioSys.play('frost', 0.24);
    if (poisonAffected) AudioSys.play('poison', 0.22);

    // Projectiles
    for (const p of projs) {
      if (p.done) continue;
      p.px = p.x; p.py = p.y;
      if (p.target && !p.target.dead) { p.tx = p.target.x; p.ty = p.target.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.spd * dt;
      if (d <= step) {
        p.done = true;
        if (p.kind === 'shell') {
          AudioSys.play('boom');
          rings.push({ x: p.tx, y: p.ty, r: 6, maxR: p.splash, life: 0.36, maxLife: 0.36, col: '#e89948', lw: 3 });
          spawnBurst(p.tx, p.ty, '#26211f', 10, 88, true);
          spawnBurst(p.tx, p.ty, '#d97838', 13, 175, false);
          spawnBurst(p.tx, p.ty, '#fae1a5', 6, 115, false);
          addScorch(p.tx, p.ty, Math.min(CELL * 0.85, p.splash * 0.42));
          const s2 = p.splash * p.splash;
          const coreR2 = (p.splash * 0.45) * (p.splash * 0.45);
          for (const e of enemies) {
            if (e.dead) continue;
            const ex = e.x - p.tx, ey = e.y - p.ty;
            const d2 = ex * ex + ey * ey;
            if (d2 <= s2) {
              const full = (e === p.target) || (d2 <= coreR2);
              applyDamage(e, full ? p.dmg : Math.round(p.dmg * (p.splashFalloff || 0.65)), false);
            }
          }
        } else {
          if (p.target && !p.target.dead) {
            applyDamage(p.target, p.dmg, false);
            AudioSys.play('hit', 0.55);
          }
          spawnBurst(p.tx, p.ty, p.accent, 4, 80, false);
        }
      } else {
        p.x += (dx / d) * step; p.y += (dy / d) * step;
        if (p.kind === 'shell' && Math.random() < dt * 40) {
          parts.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 14, vy: -8 + (Math.random() - 0.5) * 10, life: 0.28, maxLife: 0.28, col: '#4a423e', r: 2.8, smoke: true });
        }
      }
    }

    for (const b of beams) b.life -= dt;
    for (const pt of parts) {
      pt.life -= dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vx *= pt.smoke ? 0.96 : 0.93;
      pt.vy *= pt.smoke ? 0.96 : 0.93;
      if (pt.smoke) pt.r += dt * 4.5;
    }
    for (const rg of rings) {
      rg.life -= dt;
      const t = 1 - Math.max(0, rg.life / rg.maxLife);
      rg.r = rg.maxR * (0.18 + 0.82 * (1 - Math.pow(1 - t, 2)));
    }
    for (const fl of floats) {
      fl.life -= dt;
      fl.y -= 28 * dt;
    }
    for (const sc of scars) sc.life -= dt;

    enemies = enemies.filter(e => !e.dead);
    projs = projs.filter(p => !p.done);
    beams = beams.filter(b => b.life > 0);
    parts = parts.filter(p => p.life > 0);
    rings = rings.filter(r => r.life > 0);
    floats = floats.filter(f => f.life > 0);
    scars = scars.filter(s => s.life > 0);

    if (screen === 'play' && phase === 'active' && spawnQ.length === 0 && enemies.length === 0) {
      const waveBonus = 15 + 5 * wave;
      gold += waveBonus;
      score += 25 * wave;
      updateAffordability();
      if (wave >= totalWaves) {
        gameOver(true);
        return;
      }
      AudioSys.play('waveclear');
      banner(Lang.t('waveCleared'), false);
      phase = 'prep';
      prepT = 6;
      updateSendButton();
    }
  }

  function reachCore(e) {
    e.dead = true;
    lives = Math.max(0, lives - e.cd);
    shakeT = 0.55;
    coreFlashT = 0.52;
    AudioSys.play('corehit');
    const core = centerOf(stage.core[0], stage.core[1]);
    rings.push({ x: core.x, y: core.y, r: 8, maxR: CELL * 1.75, life: 0.48, maxLife: 0.48, col: '#d93d4a', lw: 3.8 });
    spawnBurst(core.x, core.y, '#ef5b67', 16, 175, false);
    spawnBurst(core.x, core.y, '#26181a', 8, 70, true);
    floats.push({ x: core.x, y: core.y - 24, text: '-' + e.cd, col: '#ef5b67', life: 1.0, maxLife: 1.0 });
    if (lives <= 0) {
      gameOver(false);
    }
  }

  function gameOver(win) {
    if (screen === 'end') return;
    screen = 'end';
    paused = false;
    selBuild = null;
    selTower = null;
    towerPanel.classList.add('hidden');
    bossBar.classList.add('hidden');
    AudioSys.stopBgm();

    let stars = 0;
    if (win) {
      score += lives * 50;
      stars = lives >= stage.lives ? 3 : lives >= Math.ceil(stage.lives * 0.5) ? 2 : 1;
      AudioSys.play('win');
    } else {
      AudioSys.play('lose');
    }

    const rec = save.stages[stageIdx] || (save.stages[stageIdx] = { cleared: false, bestWave: 0, bestScore: 0, bestStars: 0 });
    const isNewBest = score > (rec.bestScore || 0);
    rec.bestWave = Math.max(rec.bestWave || 0, wave);
    rec.bestScore = Math.max(rec.bestScore || 0, score);
    if (win) {
      rec.cleared = true;
      rec.bestStars = Math.max(rec.bestStars || 0, stars);
      save.unlocked = Math.min(STAGES.length, Math.max(save.unlocked, stageIdx + 2));
    }
    persist();

    endTitle.textContent = win ? Lang.t('victory') : Lang.t('defeat');
    endTitle.classList.toggle('win', win);
    endStars.innerHTML = win ? renderStarsHtml(stars) : '';
    endStars.classList.toggle('hidden', !win);
    endNewBest.classList.toggle('hidden', !isNewBest || score <= 0);
    btnNextStage.classList.toggle('hidden', !(win && stageIdx + 1 < STAGES.length));

    endStats.innerHTML =
      '<div class="estat"><span class="estat-lbl">' + Lang.t('waveReached') + '</span><span class="estat-val">' + wave + ' / ' + totalWaves + '</span></div>' +
      '<div class="estat"><span class="estat-lbl">' + Lang.t('livesLeft') + '</span><span class="estat-val">' + lives + ' / ' + stage.lives + '</span></div>' +
      '<div class="estat"><span class="estat-lbl">' + Lang.t('kills') + '</span><span class="estat-val">' + kills + '</span></div>' +
      '<div class="estat"><span class="estat-lbl">' + Lang.t('score') + '</span><span class="estat-val" style="color:#f0d399;">' + score + '</span></div>';

    hideAllOverlays();
    endScreen.classList.remove('hidden');
  }

  // ---------- Canvas Rendering ----------
  function drawMenuBackdrop(dt) {
    menuTime += dt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.3, 40, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, '#191618');
    bg.addColorStop(0.55, '#0e1015');
    bg.addColorStop(1, '#07080b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle tactical war-map coordinate lines
    ctx.strokeStyle = 'rgba(212, 176, 106, 0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // Drifting ash and crimson embers
    for (const em of menuEmbers) {
      em.x += (em.vx + Math.sin(menuTime * 0.8 + em.ph) * 8) * dt;
      em.y += em.vy * dt;
      if (em.y < -8) { em.y = H + 8; em.x = Math.random() * W; }
      if (em.x < -8) em.x = W + 8;
      if (em.x > W + 8) em.x = -8;
      const a = 0.22 + 0.28 * (0.5 + 0.5 * Math.sin(menuTime * 3 + em.ph));
      ctx.fillStyle = em.hot ? 'rgba(225, 118, 62, ' + a + ')' : 'rgba(195, 185, 168, ' + (a * 0.5) + ')';
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function draw(dt) {
    if (screen === 'menu' || !stage) {
      drawMenuBackdrop(dt || 0.016);
      return;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    ctx.save();
    if (shakeT > 0) {
      const mag = 12 * shakeT;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    ctx.drawImage(terrainCv, 0, 0, W, H);
    drawAnimatedTiles();
    drawScars();
    drawPathGuide();
    drawSpawnCore();
    drawTowers();
    drawEnemies();
    drawProjs();
    drawBeams();
    drawRings();
    drawParticles();
    drawAmbientMotes();
    drawGhost();
    drawFloats();

    ctx.restore();

    // Crimson edge damage pulse when Bastion Core is hit
    if (coreFlashT > 0) {
      const a = Math.min(0.45, coreFlashT * 0.85);
      const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.25, W * 0.5, H * 0.5, W * 0.65);
      vg.addColorStop(0, 'rgba(180, 22, 34, 0)');
      vg.addColorStop(1, 'rgba(205, 34, 46, ' + a + ')');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawScars() {
    if (!scars.length) return;
    ctx.save();
    for (const sc of scars) {
      const a = Math.min(1, sc.life / 4) * 0.36;
      const g = ctx.createRadialGradient(sc.x, sc.y, 2, sc.x, sc.y, sc.r);
      g.addColorStop(0, 'rgba(8, 7, 7, ' + a + ')');
      g.addColorStop(0.65, 'rgba(24, 17, 14, ' + (a * 0.65) + ')');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, sc.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawAnimatedTiles() {
    const pal = PALETTES[stageIdx];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = grid[r][c];
        if (t === 'G' || t === 'R') continue;
        const { x, y, w, h } = tileRect(c, r);
        const cx = x + w * 0.5, cy = y + h * 0.5;

        if (t === 'C') {
          // Leyline Vein (desaturated steel-teal rune inlay)
          const pulse = 0.5 + 0.5 * Math.sin(gameTime * 2.4 + c * 0.7 + r);
          const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.65);
          g.addColorStop(0, 'rgba(115, 195, 212, ' + (0.34 + 0.16 * pulse) + ')');
          g.addColorStop(1, 'rgba(28, 74, 88, 0.36)');
          ctx.fillStyle = g;
          ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
          ctx.strokeStyle = 'rgba(128, 198, 215, ' + (0.38 + 0.25 * pulse) + ')';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
          ctx.fillStyle = 'rgba(195, 236, 244, ' + (0.45 + 0.25 * pulse) + ')';
          ctx.beginPath();
          ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 7, cy);
          ctx.lineTo(cx, cy + 8); ctx.lineTo(cx - 7, cy);
          ctx.closePath(); ctx.fill();
        } else if (t === 'M') {
          // Ore Vein (tarnished brass-amber seam inlay)
          const pulse = 0.5 + 0.5 * Math.sin(gameTime * 2.2 + c * 1.1 + r * 0.5);
          const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.65);
          g.addColorStop(0, 'rgba(218, 178, 96, ' + (0.34 + 0.16 * pulse) + ')');
          g.addColorStop(1, 'rgba(98, 70, 26, 0.36)');
          ctx.fillStyle = g;
          ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
          ctx.strokeStyle = 'rgba(222, 184, 106, ' + (0.38 + 0.24 * pulse) + ')';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
          ctx.fillStyle = 'rgba(242, 215, 148, ' + (0.55 + 0.25 * pulse) + ')';
          ctx.beginPath();
          ctx.moveTo(cx - 7, cy + 4); ctx.lineTo(cx - 1, cy - 6); ctx.lineTo(cx + 5, cy + 4);
          ctx.closePath(); ctx.fill();
          ctx.beginPath();
          ctx.arc(cx + 6.5, cy - 4.5, 2.1, 0, Math.PI * 2); ctx.fill();
        } else if (t === 'W') {
          const waveOff = Math.sin(gameTime * 1.9 + c * 1.3 + r * 0.9);
          ctx.fillStyle = pal.waterLight;
          ctx.globalAlpha = 0.14 + 0.10 * (0.5 + 0.5 * waveOff);
          ctx.fillRect(x + 6 + waveOff * 3, y + h * 0.34, w * 0.52, 2);
          ctx.fillRect(x + 12 - waveOff * 3, y + h * 0.68, w * 0.44, 1.8);
          ctx.globalAlpha = 1;
        } else if (t === 'L') {
          const glow = 0.5 + 0.5 * Math.sin(gameTime * 3.8 + c * 1.9 + r * 1.3);
          const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.6);
          g.addColorStop(0, 'rgba(245, 178, 66, ' + (0.40 + 0.30 * glow) + ')');
          g.addColorStop(1, 'rgba(165, 36, 12, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, w, h);
          ctx.fillStyle = 'rgba(255, 224, 130, ' + (0.38 + 0.35 * glow) + ')';
          ctx.beginPath();
          ctx.arc(cx + Math.sin(gameTime * 1.8 + r) * 5, cy + Math.cos(gameTime * 1.8 + c) * 4.5, 2.1 + glow * 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawPathPolyline(cells, strokeStyle, dashOffset, lineWidth) {
    if (!cells || cells.length < 2) return;
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([7, 11]);
    ctx.lineDashOffset = -dashOffset;
    ctx.beginPath();
    const p0 = centerOf(cells[0][0], cells[0][1]);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < cells.length; i++) {
      const p = centerOf(cells[i][0], cells[i][1]);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawPathGuide() {
    if (!basePath) return;
    const alpha = phase === 'prep' ? 0.34 : 0.13;
    drawPathPolyline(basePath, 'rgba(218, 184, 118, ' + alpha + ')', gameTime * 32, 2.4);
  }

  function drawSpawnCore() {
    // 1. Ominous Crimson-Void Breach Portal
    const sp = centerOf(stage.spawn[0], stage.spawn[1]);
    const spPulse = 1 + 0.08 * Math.sin(gameTime * 3.6);
    const spGlow = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, CELL * 0.78 * spPulse);
    spGlow.addColorStop(0, 'rgba(14, 6, 10, 0.96)');
    spGlow.addColorStop(0.50, 'rgba(165, 38, 52, 0.52)');
    spGlow.addColorStop(1, 'rgba(120, 22, 36, 0)');
    ctx.fillStyle = spGlow;
    ctx.beginPath(); ctx.arc(sp.x, sp.y, CELL * 0.78 * spPulse, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.rotate(-gameTime * 1.6);
    ctx.strokeStyle = 'rgba(218, 78, 88, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([10, 7]);
    ctx.beginPath(); ctx.arc(0, 0, CELL * 0.44, 0, Math.PI * 2); ctx.stroke();
    ctx.rotate(gameTime * 3.1);
    ctx.strokeStyle = 'rgba(235, 178, 112, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 6]);
    ctx.beginPath(); ctx.arc(0, 0, CELL * 0.28, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // 2. Armored Obsidian Bastion Core (要石 / 防衛中枢)
    const co = centerOf(stage.core[0], stage.core[1]);
    const lowHp = lives <= 5;
    const pulse = 1 + 0.09 * Math.sin(gameTime * (lowHp ? 6.5 : 2.6));
    const haloCol = coreFlashT > 0 || lowHp ? '215, 55, 68' : '214, 178, 108';

    const grad = ctx.createRadialGradient(co.x, co.y, 4, co.x, co.y, CELL * 1.15 * pulse);
    grad.addColorStop(0, 'rgba(' + haloCol + ', 0.72)');
    grad.addColorStop(0.48, 'rgba(' + haloCol + ', 0.24)');
    grad.addColorStop(1, 'rgba(' + haloCol + ', 0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(co.x, co.y, CELL * 1.15 * pulse, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(co.x, co.y);

    // Armored hexagonal pedestal
    ctx.fillStyle = '#181c24';
    ctx.strokeStyle = 'rgba(' + haloCol + ', 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = Math.cos(a) * CELL * 0.50, py = Math.sin(a) * CELL * 0.50;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Rotating defense ward nodes
    for (let i = 0; i < 3; i++) {
      const a = gameTime * 1.4 + i * ((Math.PI * 2) / 3);
      ctx.fillStyle = coreFlashT > 0 || lowHp ? '#ff9ea6' : '#f2d9a2';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * CELL * 0.48, Math.sin(a) * CELL * 0.48, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Faceted central keystone crystal
    ctx.rotate(Math.sin(gameTime * 1.0) * 0.10);
    const cr = CELL * 0.36;
    ctx.fillStyle = coreFlashT > 0 || lowHp ? '#d94854' : '#7ec2cf';
    ctx.beginPath();
    ctx.moveTo(0, -cr); ctx.lineTo(cr * 0.70, 0); ctx.lineTo(0, cr); ctx.lineTo(-cr * 0.70, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = coreFlashT > 0 || lowHp ? '#f7b2b8' : '#d2eff5';
    ctx.beginPath();
    ctx.moveTo(0, -cr); ctx.lineTo(0, cr); ctx.lineTo(-cr * 0.70, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f8f5ec';
    ctx.beginPath();
    ctx.moveTo(0, -cr * 0.46); ctx.lineTo(cr * 0.20, 0); ctx.lineTo(0, cr * 0.34); ctx.lineTo(-cr * 0.22, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawTowers() {
    for (const t of towers) {
      const d = TOWERS[t.type];
      const col = d.color;
      const kind = d.kind;
      const st = towerStats(t);
      const rangePx = st.range * CW;

      if (t === selTower) {
        ctx.fillStyle = 'rgba(212, 176, 106, 0.08)';
        ctx.beginPath(); ctx.arc(t.x, t.y, rangePx, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(232, 200, 134, 0.62)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.arc(t.x, t.y, rangePx, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }

      if (kind === 'slow' || kind === 'poison') {
        const pulse = 0.5 + 0.5 * Math.sin(gameTime * 2.4 + t.c);
        const auraG = ctx.createRadialGradient(t.x, t.y, CELL * 0.2, t.x, t.y, rangePx);
        if (kind === 'slow') {
          auraG.addColorStop(0, 'rgba(110, 180, 205, 0.14)');
          auraG.addColorStop(1, 'rgba(110, 180, 205, 0.01)');
        } else {
          auraG.addColorStop(0, 'rgba(100, 165, 100, 0.15)');
          auraG.addColorStop(1, 'rgba(100, 165, 100, 0.01)');
        }
        ctx.fillStyle = auraG;
        ctx.beginPath(); ctx.arc(t.x, t.y, rangePx, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.18 + 0.11 * pulse;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(t.x, t.y, rangePx, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Grounded drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.ellipse(t.x + 2, t.y + 4, CELL * 0.40, CELL * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(t.x, t.y);
      drawTowerGlyph(ctx, t.type, t.lvl, t.aim, t.recoil, gameTime, CELL * 0.39);

      if (t.muzzle > 0 && (kind === 'shot' || kind === 'shell' || kind === 'rail')) {
        ctx.rotate(t.aim);
        const mf = t.muzzle / 0.09;
        ctx.fillStyle = d.accent;
        ctx.globalAlpha = mf;
        ctx.beginPath();
        ctx.arc(CELL * 0.46, 0, CELL * (kind === 'shell' ? 0.22 : 0.13) * mf, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // Tier chevrons/pips neatly tucked at top of plinth
      for (let i = 0; i < t.lvl; i++) {
        const px = t.x + (i - (t.lvl - 1) / 2) * 7.5;
        const py = t.y - CELL * 0.42;
        ctx.fillStyle = t.lvl === 3 ? '#ebd08e' : '#d8d4ca';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
  }

  // ---------- Distinct Serious Hostile Artwork (all 11 enemy types) ----------
  function drawEnemies() {
    for (const e of enemies) {
      const d = ENEMIES[e.type];
      const rad = d.r * CELL;
      const bob = Math.sin(gameTime * (e.spd * 6.5) + e.bobPh) * 1.4;
      const drawY = e.y + (e.flying ? Math.sin(gameTime * 4.5 + e.bobPh) * 3 - 6 : bob);

      // Ground shadow
      ctx.fillStyle = e.flying ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.44)';
      ctx.beginPath();
      ctx.ellipse(e.x + (e.flying ? 4 : 1.5), e.y + (e.flying ? 12 : rad * 0.65),
        rad * (e.flying ? 0.72 : 0.88), rad * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Status aura rings (Frost / Blight)
      if (e.slowT > 0) {
        ctx.strokeStyle = 'rgba(130, 205, 228, 0.85)';
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.arc(e.x, drawY, rad + 3.2, 0, Math.PI * 2); ctx.stroke();
      }
      if (e.poisonT > 0) {
        ctx.fillStyle = 'rgba(92, 175, 92, 0.28)';
        ctx.beginPath(); ctx.arc(e.x, drawY, rad + 2.8, 0, Math.PI * 2); ctx.fill();
      }

      ctx.save();
      ctx.translate(e.x, drawY);

      if (e.type === 'grunt') {
        // Iron-helmed vanguard infantry with directional visor slit & shoulder armor
        ctx.rotate(e.angle);
        ctx.fillStyle = '#262b26';
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        // Pauldrons
        ctx.fillStyle = d.color;
        ctx.strokeStyle = '#141714';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(rad * 0.95, 0);
        ctx.lineTo(rad * 0.15, -rad * 0.92);
        ctx.lineTo(-rad * 0.80, -rad * 0.68);
        ctx.lineTo(-rad * 0.80, rad * 0.68);
        ctx.lineTo(rad * 0.15, rad * 0.92);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Glowing narrow slit visor
        ctx.fillStyle = d.accent;
        ctx.fillRect(rad * 0.18, -rad * 0.36, rad * 0.28, rad * 0.72);
      } else if (e.type === 'runner') {
        // Razor-sharp recon raider chevron
        ctx.rotate(e.angle);
        ctx.fillStyle = d.color;
        ctx.strokeStyle = '#241a0a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rad * 1.28, 0);
        ctx.lineTo(-rad * 0.88, rad * 0.82);
        ctx.lineTo(-rad * 0.42, 0);
        ctx.lineTo(-rad * 0.88, -rad * 0.82);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = d.accent;
        ctx.beginPath();
        ctx.moveTo(rad * 0.92, 0); ctx.lineTo(-rad * 0.18, rad * 0.28); ctx.lineTo(-rad * 0.18, -rad * 0.28);
        ctx.closePath(); ctx.fill();
      } else if (e.type === 'flyer') {
        // Swept-wing dark obsidian interceptor
        ctx.rotate(e.angle);
        const flap = Math.sin(gameTime * 13 + e.bobPh) * rad * 0.45;
        ctx.fillStyle = d.color;
        ctx.strokeStyle = '#12222e';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rad * 0.85, 0);
        ctx.lineTo(-rad * 0.35, -rad * 1.15 - flap * 0.35);
        ctx.lineTo(-rad * 0.78, -rad * 0.16);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(rad * 0.85, 0);
        ctx.lineTo(-rad * 0.35, rad * 1.15 + flap * 0.35);
        ctx.lineTo(-rad * 0.78, rad * 0.16);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#1f2b36';
        ctx.beginPath(); ctx.ellipse(0, 0, rad * 0.75, rad * 0.36, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = d.accent;
        ctx.beginPath(); ctx.arc(rad * 0.22, 0, rad * 0.18, 0, Math.PI * 2); ctx.fill();
      } else if (e.type === 'wisp') {
        // Airborne spectral flame with eerie trailing tail
        ctx.rotate(e.angle);
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, rad * 1.55);
        glow.addColorStop(0, 'rgba(180, 226, 255, 0.72)');
        glow.addColorStop(0.55, 'rgba(95, 165, 212, 0.35)');
        glow.addColorStop(1, 'rgba(95, 165, 212, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(0, 0, rad * 1.55, 0, Math.PI * 2); ctx.fill();
        // Tapered flame silhouette
        const wag = Math.sin(gameTime * 16 + e.bobPh) * rad * 0.35;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.moveTo(rad * 0.95, 0);
        ctx.quadraticCurveTo(0, -rad * 0.85, -rad * 1.35, wag);
        ctx.quadraticCurveTo(0, rad * 0.85, rad * 0.95, 0);
        ctx.fill();
        ctx.fillStyle = d.accent;
        ctx.beginPath(); ctx.arc(rad * 0.22, 0, rad * 0.34, 0, Math.PI * 2); ctx.fill();
      } else if (e.type === 'phantom') {
        // Translucent dark-violet jagged airborne shade with flickering wings
        ctx.rotate(e.angle);
        const flicker = 0.65 + 0.25 * Math.sin(gameTime * 10 + e.bobPh);
        ctx.globalAlpha = flicker;
        ctx.fillStyle = '#332045';
        ctx.strokeStyle = d.accent;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rad * 1.05, 0);
        ctx.lineTo(-rad * 0.15, -rad * 1.12);
        ctx.lineTo(-rad * 0.45, -rad * 0.35);
        ctx.lineTo(-rad * 1.15, 0);
        ctx.lineTo(-rad * 0.45, rad * 0.35);
        ctx.lineTo(-rad * 0.15, rad * 1.12);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = d.color;
        ctx.beginPath(); ctx.arc(rad * 0.18, 0, rad * 0.36, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(rad * 0.32, 0, rad * 0.13, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      } else if (e.type === 'brute') {
        // Heavy horned dark-iron siege juggernaut
        ctx.rotate(e.angle);
        const bodyG = ctx.createRadialGradient(-rad * 0.25, -rad * 0.25, 2, 0, 0, rad);
        bodyG.addColorStop(0, d.accent);
        bodyG.addColorStop(0.55, d.color);
        bodyG.addColorStop(1, '#261010');
        ctx.fillStyle = bodyG;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#170a0a'; ctx.lineWidth = 1.6; ctx.stroke();
        // Iron war-horns facing forward
        ctx.fillStyle = '#e8d9c5';
        ctx.beginPath();
        ctx.moveTo(rad * 0.4, -rad * 0.52); ctx.lineTo(rad * 1.18, -rad * 0.85); ctx.lineTo(rad * 0.65, -rad * 0.18);
        ctx.moveTo(rad * 0.4, rad * 0.52); ctx.lineTo(rad * 1.18, rad * 0.85); ctx.lineTo(rad * 0.65, rad * 0.18);
        ctx.fill();
        // Heavy chest plate ring
        ctx.strokeStyle = 'rgba(235, 190, 175, 0.58)';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(0, 0, rad * 0.54, 0, Math.PI * 2); ctx.stroke();
      } else if (e.type === 'shield') {
        // Heavy armored phalanx with curved steel tower-shield
        ctx.rotate(e.angle);
        const bodyG = ctx.createRadialGradient(-rad * 0.2, -rad * 0.2, 2, 0, 0, rad * 0.92);
        bodyG.addColorStop(0, d.accent);
        bodyG.addColorStop(0.6, d.color);
        bodyG.addColorStop(1, '#252b33');
        ctx.fillStyle = bodyG;
        ctx.beginPath(); ctx.arc(0, 0, rad * 0.88, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#141820'; ctx.lineWidth = 1.4; ctx.stroke();
        // Thick directional tower-shield
        ctx.strokeStyle = '#dce5ee';
        ctx.lineWidth = 4.4;
        ctx.lineCap = 'square';
        ctx.beginPath(); ctx.arc(0, 0, rad + 2.6, -1.0, 1.0); ctx.stroke();
        ctx.strokeStyle = '#6f8ea8';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, 0, rad + 2.6, -0.85, 0.85); ctx.stroke();
      } else if (e.type === 'healer') {
        // Ritual field-mender with rotating cross ring
        const bodyG = ctx.createRadialGradient(-rad * 0.2, -rad * 0.2, 2, 0, 0, rad);
        bodyG.addColorStop(0, d.accent);
        bodyG.addColorStop(0.55, d.color);
        bodyG.addColorStop(1, '#331521');
        ctx.fillStyle = bodyG;
        ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(242, 202, 216, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.strokeStyle = '#fff3f7';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'square';
        ctx.beginPath();
        ctx.moveTo(-rad * 0.45, 0); ctx.lineTo(rad * 0.45, 0);
        ctx.moveTo(0, -rad * 0.45); ctx.lineTo(0, rad * 0.45);
        ctx.stroke();
      } else if (e.type === 'bomber') {
        // Armored sapper carrying pulsing volatile siege charge
        ctx.rotate(e.angle);
        ctx.fillStyle = '#2d2724';
        ctx.strokeStyle = '#73655b';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-rad * 0.88, -rad * 0.78, rad * 1.76, rad * 1.56);
        ctx.strokeRect(-rad * 0.88, -rad * 0.78, rad * 1.76, rad * 1.56);
        // Volatile molten charge core
        const pulse = 0.55 + 0.45 * Math.sin(gameTime * 11 + e.bobPh);
        const cg = ctx.createRadialGradient(0, 0, 1, 0, 0, rad * 0.62);
        cg.addColorStop(0, '#fff3c4');
        cg.addColorStop(0.5, d.color);
        cg.addColorStop(1, 'rgba(180, 62, 18, 0.1)');
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.arc(0, 0, rad * (0.48 + 0.14 * pulse), 0, Math.PI * 2); ctx.fill();
      } else if (e.type === 'regenerator') {
        // Bulky bio-armored regenerating hulk with pulsing emerald conduits
        ctx.rotate(e.angle);
        const bodyG = ctx.createRadialGradient(-rad * 0.2, -rad * 0.2, 2, 0, 0, rad);
        bodyG.addColorStop(0, d.accent);
        bodyG.addColorStop(0.55, d.color);
        bodyG.addColorStop(1, '#142b1f');
        ctx.fillStyle = bodyG;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          const rr = i % 2 === 0 ? rad : rad * 0.86;
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#0d1f15'; ctx.lineWidth = 1.6; ctx.stroke();
        // Pulsing vitality cross-core
        const vp = 0.6 + 0.4 * Math.sin(gameTime * 5 + e.bobPh);
        ctx.strokeStyle = 'rgba(205, 252, 224, ' + vp + ')';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-rad * 0.42, 0); ctx.lineTo(rad * 0.42, 0);
        ctx.moveTo(0, -rad * 0.42); ctx.lineTo(0, rad * 0.42);
        ctx.stroke();
      } else if (e.type === 'boss') {
        // Colossal Dread Overlord: crimson-obsidian war carapace, brass crown, ominous sigil ring
        const aura = ctx.createRadialGradient(0, 0, rad * 0.4, 0, 0, rad * 1.65);
        aura.addColorStop(0, 'rgba(165, 36, 56, 0.48)');
        aura.addColorStop(1, 'rgba(120, 20, 36, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath(); ctx.arc(0, 0, rad * 1.65, 0, Math.PI * 2); ctx.fill();

        // Rotating dark command ring
        ctx.save();
        ctx.rotate(gameTime * 1.1);
        ctx.strokeStyle = 'rgba(230, 184, 92, 0.48)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.arc(0, 0, rad * 1.24, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();

        const bodyG = ctx.createRadialGradient(-rad * 0.25, -rad * 0.25, 3, 0, 0, rad);
        bodyG.addColorStop(0, '#c2526a');
        bodyG.addColorStop(0.55, d.color);
        bodyG.addColorStop(1, '#260b14');
        ctx.fillStyle = bodyG;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#e6b85c'; ctx.lineWidth = 2.4; ctx.stroke();

        // Jagged war crown spikes
        ctx.fillStyle = '#e6b85c';
        for (let i = 0; i < 5; i++) {
          const a = -Math.PI * 0.5 + (i - 2) * 0.42;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a - 0.14) * rad * 0.86, Math.sin(a - 0.14) * rad * 0.86);
          ctx.lineTo(Math.cos(a) * (rad + 10), Math.sin(a) * (rad + 10));
          ctx.lineTo(Math.cos(a + 0.14) * rad * 0.86, Math.sin(a + 0.14) * rad * 0.86);
          ctx.closePath(); ctx.fill();
        }

        // Burning crimson-gold eyes facing movement direction
        const ex = Math.cos(e.angle) * rad * 0.26, ey = Math.sin(e.angle) * rad * 0.26;
        ctx.fillStyle = '#ffe99c';
        ctx.beginPath();
        ctx.arc(ex - 5, ey - 2, 3.0, 0, Math.PI * 2);
        ctx.arc(ex + 5, ey - 2, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (e.flash > 0) {
        ctx.fillStyle = 'rgba(255, 248, 238, ' + Math.min(0.82, e.flash * 5.8) + ')';
        ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Tactical HP bar
      const bw = Math.max(22, rad * 2.1);
      const ratio = Math.max(0, e.hp / e.maxHp);
      const bx = e.x - bw / 2, by = drawY - rad - 10;
      ctx.fillStyle = 'rgba(8, 10, 14, 0.82)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, 5.5);
      ctx.fillStyle = ratio > 0.5 ? '#74b87e' : ratio > 0.25 ? '#d9b150' : '#d64550';
      ctx.fillRect(bx, by, bw * ratio, 3.5);
    }
  }

  function drawProjs() {
    for (const p of projs) {
      const dx = p.x - p.px, dy = p.y - p.py;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.kind === 'shell' ? 4.8 : 2.4;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(p.x - dx * 1.8, p.y - dy * 1.8);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.kind === 'shell' ? 4.8 : 2.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.accent || '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.kind === 'shell' ? 2.1 : 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBeams() {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const b of beams) {
      const a = Math.max(0, b.life / (b.maxLife || 0.2));
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = a * 0.42;
      ctx.lineWidth = b.width * 3.0;
      ctx.beginPath();
      ctx.moveTo(b.pts[0].x, b.pts[0].y);
      for (let i = 1; i < b.pts.length; i++) ctx.lineTo(b.pts[i].x, b.pts[i].y);
      ctx.stroke();

      ctx.globalAlpha = a * 0.90;
      ctx.lineWidth = b.width;
      ctx.stroke();

      ctx.strokeStyle = '#fff7ec';
      ctx.globalAlpha = a;
      ctx.lineWidth = Math.max(1.1, b.width * 0.40);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRings() {
    ctx.save();
    for (const rg of rings) {
      const a = Math.max(0, rg.life / rg.maxLife);
      ctx.strokeStyle = rg.col;
      ctx.globalAlpha = a * 0.82;
      ctx.lineWidth = rg.lw * (0.4 + 0.6 * a);
      ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    for (const p of parts) {
      const ratio = Math.max(0, p.life / (p.maxLife || 0.5));
      ctx.globalAlpha = p.smoke ? ratio * 0.48 : ratio;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawAmbientMotes() {
    const pal = PALETTES[stageIdx];
    ctx.save();
    ctx.fillStyle = pal.mote || '#d4c8b4';
    for (const m of ambientMotes) {
      ctx.globalAlpha = 0.12 + 0.14 * Math.sin(gameTime * 2 + m.ph);
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawGhost() {
    if (!hoverCell || screen !== 'play' || paused) return;
    const { c, r } = hoverCell;
    const { x, y, w, h } = tileRect(c, r);

    if (selBuild) {
      const tick = enemies.length > 0 ? Math.floor(gameTime * 6) : 0;
      const cacheKey = selBuild + ':' + c + ':' + r + ':' + gold + ':' + enemies.length + ':' + tick;
      let chk;
      if (hoverCheckCache && hoverCheckCache.key === cacheKey) {
        chk = hoverCheckCache.res;
      } else {
        chk = placementCheck(selBuild, c, r);
        hoverCheckCache = { key: cacheKey, res: chk };
      }

      if (chk.ok && chk.previewPath) {
        drawPathPolyline(chk.previewPath, 'rgba(147, 207, 163, 0.72)', gameTime * 50, 3.0);
      }

      ctx.fillStyle = chk.ok ? 'rgba(111, 174, 128, 0.22)' : 'rgba(196, 57, 67, 0.30)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = chk.ok ? 'rgba(160, 218, 174, 0.85)' : 'rgba(235, 92, 102, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      if (chk.ok) {
        const cx = (c + 0.5) * CW, cy = (r + 0.5) * CH;
        const rng = TOWERS[selBuild].range[0] * CW * (grid[r][c] === 'C' ? 1.15 : 1);
        ctx.fillStyle = 'rgba(212, 176, 106, 0.08)';
        ctx.beginPath(); ctx.arc(cx, cy, rng, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(238, 212, 152, 0.58)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.arc(cx, cy, rng, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);

        ctx.save();
        ctx.globalAlpha = 0.78;
        ctx.translate(cx, cy);
        drawTowerGlyph(ctx, selBuild, 1, 0, 0, gameTime, CELL * 0.39);
        ctx.restore();

        if (grid[r][c] === 'C' || grid[r][c] === 'M') {
          const isC = grid[r][c] === 'C';
          const tag = isC ? Lang.t('rangeBonus') : Lang.t('rateBonus');
          ctx.save();
          ctx.font = '700 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          const tw = ctx.measureText(tag).width + 12;
          const tx = cx - tw / 2, ty = y - 22 < 4 ? y + h + 4 : y - 22;
          ctx.fillStyle = 'rgba(12, 14, 20, 0.92)';
          ctx.fillRect(tx, ty, tw, 18);
          ctx.strokeStyle = isC ? '#7fb5c4' : '#d4b06a';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(tx, ty, tw, 18);
          ctx.fillStyle = isC ? '#b8e0eb' : '#f0d399';
          ctx.fillText(tag, cx, ty + 13);
          ctx.restore();
        }
      }
    } else {
      ctx.strokeStyle = 'rgba(212, 176, 106, 0.32)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    }
  }

  function drawFloats() {
    ctx.save();
    ctx.font = '800 12.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const fl of floats) {
      const a = Math.max(0, fl.life / fl.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillText(fl.text, fl.x + 1, fl.y + 1);
      ctx.fillStyle = fl.col;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.restore();
  }

  // ---------- HUD ----------
  function updateHud(force) {
    if (!stage) return;
    const stageName = Lang.t('stage.' + stage.nameKey);
    const curWaveNum = Math.min(totalWaves, Math.max(1, phase === 'prep' ? wave + 1 : wave));
    const waveText = Lang.t('waveFormat', { cur: curWaveNum, total: totalWaves });
    const prepSec = phase === 'prep' ? Math.max(1, Math.ceil(prepT)) : 0;

    if (force || hudCache.stageIdx !== stageIdx) {
      hudStageNum.textContent = String(stageIdx + 1);
      hudCache.stageIdx = stageIdx;
    }
    if (force || hudCache.stageName !== stageName) {
      hudStage.textContent = stageName;
      hudCache.stageName = stageName;
    }
    if (force || hudCache.waveText !== waveText) {
      hudWave.textContent = waveText;
      hudCache.waveText = waveText;
    }
    if (force || hudCache.gold !== gold) {
      hudGold.textContent = String(gold);
      hudCache.gold = gold;
    }
    if (force || hudCache.lives !== lives) {
      hudLives.textContent = String(lives);
      pillLives.classList.toggle('low', lives <= 5);
      hudCache.lives = lives;
    }
    if (force || hudCache.score !== score) {
      hudScore.textContent = String(score);
      hudCache.score = score;
    }

    const wpKey = phase + ':' + wave + ':' + prepSec + ':' + Lang.code;
    if (force || hudCache.wpKey !== wpKey) {
      hudCache.wpKey = wpKey;
      wavePreview.innerHTML = '';
      if (phase === 'prep' && stage.waves[wave]) {
        const timerSpan = document.createElement('span');
        timerSpan.className = 'wp-timer';
        timerSpan.textContent = Lang.t('prepTimer', { s: prepSec });
        wavePreview.appendChild(timerSpan);

        const counts = {};
        for (const [type, count] of stage.waves[wave]) {
          counts[type] = (counts[type] || 0) + count;
        }
        for (const k of Object.keys(counts)) {
          const chip = document.createElement('span');
          chip.className = 'wp-chip';
          const dot = document.createElement('span');
          dot.className = 'wp-dot';
          dot.style.background = ENEMIES[k].color;
          chip.appendChild(dot);
          chip.appendChild(document.createTextNode(counts[k] + '× ' + Lang.t('enemy.' + k)));
          wavePreview.appendChild(chip);
        }
      }
    }

    let bossHp = 0, bossMax = 0, bossCount = 0;
    for (const e of enemies) {
      if (!e.dead && e.type === 'boss') {
        bossHp += Math.max(0, e.hp);
        bossMax += e.maxHp;
        bossCount++;
      }
    }
    if (bossMax > 0) {
      bossBar.classList.remove('hidden');
      const bText = Math.ceil(bossHp) + ' / ' + bossMax;
      const bKey = bossCount + ':' + bText + ':' + Lang.code;
      if (hudCache.bossKey !== bKey) {
        bossName.textContent = Lang.t('enemy.boss') + (bossCount > 1 ? ' ×' + bossCount : '');
        bossHpText.textContent = bText;
        bossFill.style.width = Math.max(0, Math.min(100, (bossHp / bossMax) * 100)) + '%';
        hudCache.bossKey = bKey;
      }
    } else if (hudCache.bossKey !== '') {
      bossBar.classList.add('hidden');
      hudCache.bossKey = '';
    }
  }

  function updateSendButton() {
    if (phase === 'prep' && stage && wave < totalWaves) {
      btnSend.disabled = false;
      btnSend.textContent = Lang.t('sendWaveBtn', { n: wave + 1, g: 10 });
    } else {
      btnSend.disabled = true;
      btnSend.textContent = Lang.t('sendWave');
    }
  }

  // ---------- Toasts & Banners ----------
  let toastTimer = null, bannerTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2100);
  }
  function banner(msg, isBoss) {
    bannerEl.textContent = msg;
    bannerEl.classList.toggle('boss', !!isBoss);
    bannerEl.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => bannerEl.classList.remove('show'), isBoss ? 2200 : 1600);
  }

  // ---------- Tower Inspector Panel ----------
  function buildStatRows(t) {
    const cur = towerStatsForLevel(t, t.lvl);
    const nxt = t.lvl < 3 ? towerStatsForLevel(t, t.lvl + 1) : null;
    const rows = [];
    if (cur.dmg) rows.push([Lang.t('dmg'), cur.dmg, nxt ? nxt.dmg : null, '']);
    rows.push([Lang.t('range'), cur.range.toFixed(1), nxt ? nxt.range.toFixed(1) : null, '']);
    if (cur.rate) rows.push([Lang.t('rate'), cur.rate.toFixed(2), nxt ? nxt.rate.toFixed(2) : null, Lang.t('rateUnit')]);
    if (cur.splash) rows.push([Lang.t('splash'), (cur.splash / CW).toFixed(1), nxt ? (nxt.splash / CW).toFixed(1) : null, '']);
    if (cur.slow) rows.push([Lang.t('slow'), Math.round(cur.slow * 100) + '%', nxt ? Math.round(nxt.slow * 100) + '%' : null, '']);
    if (cur.chain) rows.push([Lang.t('chain'), cur.chain, nxt ? nxt.chain : null, '']);
    if (cur.dps) rows.push([Lang.t('dps'), cur.dps, nxt ? nxt.dps : null, Lang.t('dpsUnit')]);
    if (cur.armorPierce) rows.push([Lang.t('trait'), Lang.t('armorPierceVal'), null, '']);
    return rows;
  }

  function showTowerPanel(t) {
    selTower = t;
    const d = TOWERS[t.type];
    towerPanel.innerHTML = '';

    const headRow = document.createElement('div');
    headRow.className = 'tp-head-row';
    const head = document.createElement('div');
    head.className = 'tp-head';
    head.textContent = Lang.t('tower.' + t.type + '.name');
    const lvlBadge = document.createElement('span');
    lvlBadge.className = 'tp-lvl';
    lvlBadge.textContent = Lang.t('level') + t.lvl + ' / 3';
    headRow.appendChild(head); headRow.appendChild(lvlBadge);
    towerPanel.appendChild(headRow);

    if (t.rangeMul > 1 || t.rateMul > 1) {
      const bonuses = document.createElement('div');
      bonuses.className = 'tp-bonuses';
      if (t.rangeMul > 1) {
        const b = document.createElement('span');
        b.className = 'tp-bonus crystal';
        b.textContent = '◆ ' + Lang.t('rangeBonus');
        bonuses.appendChild(b);
      }
      if (t.rateMul > 1) {
        const b = document.createElement('span');
        b.className = 'tp-bonus mine';
        b.textContent = '▲ ' + Lang.t('rateBonus');
        bonuses.appendChild(b);
      }
      towerPanel.appendChild(bonuses);
    }

    buildStatRows(t).forEach(([label, val, nextVal, unit]) => {
      const div = document.createElement('div');
      div.className = 'tp-stat';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const right = document.createElement('span');
      const vSpan = document.createElement('span');
      vSpan.className = 'tp-stat-val';
      vSpan.textContent = String(val) + unit;
      right.appendChild(vSpan);
      if (nextVal !== null && String(nextVal) !== String(val)) {
        const nSpan = document.createElement('span');
        nSpan.className = 'tp-stat-next';
        nSpan.textContent = '→ ' + nextVal + unit;
        right.appendChild(nSpan);
      }
      div.appendChild(lbl); div.appendChild(right);
      towerPanel.appendChild(div);
    });

    const btnRow = document.createElement('div');
    btnRow.className = 'tp-btns';
    if (t.lvl < 3) {
      const cost = d.up[t.lvl - 1];
      const up = document.createElement('button');
      up.className = 'btn-emerald';
      up.dataset.role = 'upgrade';
      up.textContent = Lang.t('upgrade') + ' (' + cost + 'G)';
      up.disabled = gold < cost;
      up.addEventListener('click', () => upgradeTower(t));
      btnRow.appendChild(up);
    } else {
      const max = document.createElement('button');
      max.textContent = Lang.t('maxLevel');
      max.disabled = true;
      btnRow.appendChild(max);
    }
    const sell = document.createElement('button');
    sell.className = 'btn-danger';
    sell.textContent = Lang.t('sell') + ' (+' + Math.floor(t.invested * 0.6) + 'G)';
    sell.addEventListener('click', () => sellTower(t));
    btnRow.appendChild(sell);
    towerPanel.appendChild(btnRow);

    towerPanel.classList.remove('hidden');

    const pw = towerPanel.offsetWidth || 248;
    const ph = towerPanel.offsetHeight || 170;
    let left = t.x - pw / 2;
    if (left < 8) left = 8;
    if (left + pw > W - 8) left = W - pw - 8;
    let top = t.y - ph - CELL * 0.62;
    if (top < 8) top = t.y + CELL * 0.62;
    if (top + ph > H - 8) top = H - ph - 8;
    towerPanel.style.left = Math.round(left) + 'px';
    towerPanel.style.top = Math.round(top) + 'px';
  }

  // ---------- Input ----------
  function selectBuild(type) {
    if (paused) return;
    selBuild = selBuild === type ? null : type;
    selTower = null;
    hoverCheckCache = null;
    towerPanel.classList.add('hidden');
    towerBtns.querySelectorAll('.tbtn').forEach(b =>
      b.classList.toggle('active', b.dataset.type === selBuild));
    AudioSys.play('click');
  }

  function cancelBuild() {
    selBuild = null;
    selTower = null;
    hoverCheckCache = null;
    towerPanel.classList.add('hidden');
    towerBtns.querySelectorAll('.tbtn').forEach(b => b.classList.remove('active'));
  }

  function cellFromEvent(e) {
    const rect = cv.getBoundingClientRect();
    const x = (e.clientX - rect.left) * W / rect.width;
    const y = (e.clientY - rect.top) * H / rect.height;
    return {
      c: Math.min(COLS - 1, Math.max(0, Math.floor(x / CW))),
      r: Math.min(ROWS - 1, Math.max(0, Math.floor(y / CH)))
    };
  }

  cv.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (screen !== 'play' || paused) return;
    if (selBuild || selTower) {
      cancelBuild();
      AudioSys.play('click');
    }
  });

  cv.addEventListener('pointerdown', e => {
    AudioSys.unlock();
    if (e.button === 2) return; // Handled by contextmenu
    if (screen !== 'play' || paused) return;
    const { c, r } = cellFromEvent(e);
    hoverCell = { c, r };
    if (selBuild) {
      const placed = placeTower(selBuild, c, r);
      if (placed && !e.shiftKey) cancelBuild();
      if (e.pointerType === 'touch') hoverCell = null;
      return;
    }
    const t = towerMap[r * COLS + c];
    if (t) { showTowerPanel(t); AudioSys.play('click'); }
    else { selTower = null; towerPanel.classList.add('hidden'); }
    if (e.pointerType === 'touch') hoverCell = null;
  });

  cv.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    hoverCell = cellFromEvent(e);
  });
  cv.addEventListener('pointerleave', () => { hoverCell = null; });

  window.addEventListener('keydown', e => {
    AudioSys.unlock();
    if (!howtoScreen.classList.contains('hidden')) {
      if (e.key === 'Escape') { closeHowto(); AudioSys.play('click'); }
      return;
    }
    if (screen !== 'play') return;
    if (document.activeElement && document.activeElement.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); togglePause(); return; }
    if (e.key === 'Escape') {
      if (paused) togglePause();
      else cancelBuild();
      return;
    }
    if (paused) return;
    let n = parseInt(e.key, 10);
    if (e.key === '0') n = 10;
    if (n >= 1 && n <= TOWER_ORDER.length) selectBuild(TOWER_ORDER[n - 1]);
  });

  function togglePause() {
    if (screen !== 'play') return;
    paused = !paused;
    howtoScreen.classList.add('hidden');
    pauseScreen.classList.toggle('hidden', !paused);
    AudioSys.setBgmDucked(paused);
    AudioSys.play('click');
  }

  // ---------- Button Bindings ----------
  btnSpeed.addEventListener('click', () => {
    AudioSys.unlock();
    timeScale = timeScale === 1 ? 2 : 1;
    btnSpeed.textContent = timeScale === 1 ? '1x' : '2x';
    btnSpeed.classList.toggle('fast', timeScale === 2);
    AudioSys.play('click');
  });
  btnPause.addEventListener('click', () => { AudioSys.unlock(); togglePause(); });
  btnSound.addEventListener('click', () => { AudioSys.unlock(); setSound(!AudioSys.enabled); AudioSys.play('click'); });
  btnMenuSound.addEventListener('click', () => { AudioSys.unlock(); setSound(!AudioSys.enabled); AudioSys.play('click'); });
  selLang.addEventListener('change', () => { AudioSys.unlock(); setLang(selLang.value); AudioSys.play('click'); });
  btnMenu.addEventListener('click', () => { AudioSys.unlock(); togglePause(); });
  btnSend.addEventListener('click', () => { AudioSys.unlock(); manualSend(); });
  btnCancel.addEventListener('click', () => { AudioSys.unlock(); cancelBuild(); AudioSys.play('click'); });
  btnResume.addEventListener('click', () => { togglePause(); });
  btnPauseHowto.addEventListener('click', () => { AudioSys.play('click'); openHowto('pause'); });
  btnPauseRestart.addEventListener('click', () => { AudioSys.play('click'); startStage(stageIdx); });
  btnPauseMenu.addEventListener('click', () => { AudioSys.play('click'); toast(Lang.t('abandoned')); toMenu(); });
  btnHowto.addEventListener('click', () => { AudioSys.unlock(); AudioSys.play('click'); openHowto('menu'); });
  btnHowBack.addEventListener('click', () => { AudioSys.play('click'); closeHowto(); });
  btnNextStage.addEventListener('click', () => {
    AudioSys.play('click');
    if (stageIdx + 1 < STAGES.length) startStage(stageIdx + 1);
  });
  btnRetry.addEventListener('click', () => { AudioSys.play('click'); startStage(stageIdx); });
  btnEndMenu.addEventListener('click', () => { AudioSys.play('click'); toMenu(); });
  menuLangBtns.querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => { AudioSys.unlock(); setLang(b.dataset.lang); AudioSys.play('click'); });
  });

  document.addEventListener('pointerdown', () => AudioSys.unlock(), { passive: true });
  document.addEventListener('keydown', () => AudioSys.unlock(), { passive: true });

  // ---------- App Scaling / Orientation ----------
  function fitApp() {
    const s = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
    app.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
    const portrait = window.innerHeight > window.innerWidth;
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    rotateOverlay.classList.toggle('hidden', !(portrait && touch));
  }
  window.addEventListener('resize', () => { setupCanvasDpr(); fitApp(); });
  window.addEventListener('orientationchange', () => { setTimeout(() => { setupCanvasDpr(); fitApp(); }, 100); });

  // ---------- Main Loop ----------
  function loop(ts) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (ts - lastTime) / 1000 || 0);
    lastTime = ts;
    if (screen === 'play' && !paused) update(dt * timeScale);
    draw(dt);
    updateHud(false);
  }

  // ---------- Init ----------
  Lang.code = save.lang || Lang.detect();
  document.documentElement.lang = Lang.code;
  setSound(save.sound !== false);
  applyStaticI18n();
  rebuildDynamicUI();
  fitApp();
  AudioSys.startBgm('menu');
  menuScreen.classList.remove('hidden');
  requestAnimationFrame(loop);

  // ---------- Debug Hooks ----------
  const api = {
    state() {
      return {
        screen, stageIdx, wave, totalWaves, gold, lives, score, kills,
        towers: towers.length, enemies: enemies.length, phase, paused,
        timeScale, soundOn: AudioSys.enabled, lang: Lang.code,
        unlocked: save.unlocked, ready: AudioSys.ready,
        gameTime: Math.round(gameTime * 10) / 10,
        enemy0: enemies[0] ? { x: Math.round(enemies[0].x), y: Math.round(enemies[0].y), hp: enemies[0].hp } : null
      };
    },
    startStage, placeTower, manualSend, setLang, setSound, toMenu,
    save() { return save; }
  };
  window.__BOKUSHU = api;
  window.__CB = api;
})();
