'use strict';
/* Bilico — gioco, rendering, input e interfaccia (orizzontale, schermo diviso). */

const { Engine, Composite, Body, Query } = Matter;
const SAVE_KEY = 'bilico.v2';
const HOLD_MS = 2000;
const $ = id => document.getElementById(id);

const Save = {
  data: (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || { stars: {} }; } catch { return { stars: {} }; } })(),
  stars(n) { return this.data.stars[n] || 0; },
  set(n, s) { if (s > this.stars(n)) { this.data.stars[n] = s; localStorage.setItem(SAVE_KEY, JSON.stringify(this.data)); } },
  unlocked(n) { return n === 1 || this.stars(n - 1) > 0 || new URLSearchParams(location.search).has('tutti'); },
  worldStars(w) { let s = 0; for (let i = 1; i <= LEVELS_PER_WORLD; i++) s += this.stars(w * LEVELS_PER_WORLD + i); return s; },
};

/* ---------- audio ---------- */
let actx = null;
function beep(freq, dur = 0.08, type = 'sine', vol = 0.12) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch { /* niente audio */ }
}

/* ---------- canvas ---------- */
const canvas = $('c'), ctx = canvas.getContext('2d');
const view = { scale: 1, ox: 0, oy: 0, H: 380, dpr: 1 };
let G = null;

function resizeCanvas() {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  view.dpr = dpr;
  fitView();
}
function fitView() {
  view.scale = Math.min(innerWidth / WORLD_W, innerHeight / view.H);
  view.ox = (innerWidth - WORLD_W * view.scale) / 2;
  view.oy = (innerHeight - view.H * view.scale) / 2;
}

/* ---------- partita ---------- */
function startLevel(n) {
  const L = getLevel(n);
  // altezza del mondo: abbastanza per la torre e per la pila
  view.H = Math.max(320, Math.min(440, WORLD_W * innerHeight / innerWidth));
  fitView();
  const baseY = view.H - 58;
  const engine = Phys.engine(L);
  const base = Phys.addBase(engine, L, DIVIDER + DIVIDER / 2, baseY);
  const shelfX = DIVIDER / 2;
  const shelf = Phys.addShelf(engine, L, shelfX, baseY);
  const bodies = L.pieces.map((p, i) => {
    const s = L.pile[i];
    const b = Phys.bodyFor(p, shelfX + s.x, baseY + s.y, s.a);
    b.plugin.locked = false;
    return b;
  });
  Composite.add(engine.world, bodies);
  G = {
    n, L, engine, base, shelf, shelfX, baseY, bodies, world: WORLDS[L.world],
    drag: null, hold: 0, done: false, acc: 0, last: performance.now(), time: 0, hintUsed: false, hintUntil: 0, sparks: [],
  };
  $('lvl').textContent = `${G.world.name} · ${(n - 1) % LEVELS_PER_WORLD + 1}`;
  hideModal();
  show('game');
  if ((n - 1) % LEVELS_PER_WORLD === 0) toast(G.world.hint);
  if (n < TOTAL_LEVELS) setTimeout(() => getLevel(n + 1), 800); // prepara il prossimo
}

function lockedCount() { return G.bodies.filter(b => b.plugin.locked).length; }

function step(dt) {
  if (!G || G.done) return;
  G.acc += Math.min(dt, 100);
  while (G.acc >= Phys.STEP) {
    driveDrag();
    Engine.update(G.engine, Phys.STEP);
    G.acc -= Phys.STEP;
  }
  // un pezzo spinto a destra conta come consegnato
  for (const b of G.bodies) {
    if (!b.plugin.locked && (!G.drag || G.drag.body !== b) && b.position.x > DIVIDER + 6) lock(b);
    if (b.position.y > view.H + 60) { lose(); return; }
  }
  $('count').textContent = `${lockedCount()} / ${G.bodies.length}`;
  const all = G.bodies.every(b => b.plugin.locked) && !G.drag;
  let still = all;
  if (still) {
    for (const b of G.bodies) {
      if (b.speed > 0.2 || Math.abs(b.angularVelocity) > 0.015 || b.position.y > G.base.limitY) { still = false; break; }
    }
    if (G.base.deck && G.base.deck.speed > 0.2) still = false;
  }
  if (still) {
    const before = G.hold;
    G.hold += dt;
    if (Math.floor(G.hold / 1000) > Math.floor(before / 1000) && G.hold < HOLD_MS) beep(700, 0.07, 'triangle');
    if (G.hold >= HOLD_MS) win();
  } else G.hold = 0;
}

function lock(b) {
  b.plugin.locked = true;
  beep(330, 0.06, 'triangle', 0.08);
}

function driveDrag() {
  const d = G.drag;
  if (!d) return;
  const b = d.body;
  const tx = d.px + d.offX, ty = d.py + d.offY;
  const k = 0.55, lim = 26;
  const vx = Math.max(-lim, Math.min(lim, (tx - b.position.x) * k));
  const vy = Math.max(-lim, Math.min(lim, (ty - b.position.y) * k));
  Body.setVelocity(b, { x: vx, y: vy });
  // il pezzo in mano si raddrizza; sopra la base segue la sua inclinazione
  Body.setAngularVelocity(b, 0);
  Body.setAngle(b, b.angle + angDiff(targetAngle(b), b.angle) * 0.18);
}

function targetAngle(b) {
  if (b.position.x < DIVIDER) return 0;
  return G.base.deck ? G.base.deck.angle : (G.L.base.tilt || 0);
}

function win() {
  G.done = true;
  const secs = G.time / 1000, par = G.bodies.length * 5;
  let stars = secs <= par ? 3 : secs <= par * 2 ? 2 : 1;
  if (G.hintUsed) stars = Math.min(stars, 2);
  Save.set(G.n, stars);
  [660, 880, 1100].forEach((f, i) => setTimeout(() => beep(f, 0.15, 'triangle', 0.1), i * 110));
  const last = G.n >= TOTAL_LEVELS;
  modal(`<div class="stars">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></div>
    <h2>In equilibrio!</h2><p>${Math.round(secs)} secondi${G.hintUsed ? ' · aiuto usato' : ''}</p>
    <div class="row"><button class="ghost" data-act="levels">Livelli</button><button class="ghost" data-act="retry">Rigioca</button>
    ${last ? '' : '<button data-act="next">Avanti ›</button>'}</div>`);
}

function lose() {
  G.done = true;
  beep(200, 0.3, 'sawtooth', 0.06);
  modal(`<h2>Crollato!</h2><p>Un pezzo è caduto nel vuoto.</p>
    <div class="row"><button class="ghost" data-act="levels">Livelli</button><button data-act="retry">Riprova</button></div>`);
}

/* ---------- input ---------- */
function toWorld(e) { return { x: (e.clientX - view.ox) / view.scale, y: (e.clientY - view.oy) / view.scale }; }

function bodyAt(pt) {
  const free = G.bodies.filter(b => !b.plugin.locked);
  const hits = Query.point(free, pt);
  if (hits.length) return hits[hits.length - 1];
  let best = null, bd = 16; // tocco un po' più largo per le dita
  for (const b of free) {
    const dx = Math.max(b.bounds.min.x - pt.x, 0, pt.x - b.bounds.max.x);
    const dy = Math.max(b.bounds.min.y - pt.y, 0, pt.y - b.bounds.max.y);
    const dd = Math.hypot(dx, dy);
    if (dd < bd) { bd = dd; best = b; }
  }
  return best;
}

canvas.addEventListener('pointerdown', e => {
  if (!G || G.done || G.drag) return;
  const pt = toWorld(e), b = bodyAt(pt);
  if (!b) return;
  canvas.setPointerCapture(e.pointerId);
  b.collisionFilter.mask = 0; // in mano non urta nulla
  G.drag = { body: b, id: e.pointerId, offX: b.position.x - pt.x, offY: b.position.y - pt.y, px: pt.x, py: pt.y };
  beep(440, 0.04, 'sine', 0.05);
});
canvas.addEventListener('pointermove', e => {
  const d = G && G.drag;
  if (!d || e.pointerId !== d.id) return;
  const pt = toWorld(e);
  d.px = pt.x; d.py = Math.min(pt.y, view.H - 4);
});
function endDrag(e) {
  const d = G && G.drag;
  if (!d || e.pointerId !== d.id) return;
  G.drag = null;
  const b = d.body;
  // posa il pezzo esattamente sotto il dito, anche con un gesto rapido
  Body.setPosition(b, { x: d.px + d.offX, y: d.py + d.offY });
  Body.setAngle(b, targetAngle(b));
  // se si sovrappone a qualcosa, sollevalo quanto basta
  const others = Composite.allBodies(G.engine.world).filter(o => o !== b);
  for (let i = 0; i < 60; i++) {
    if (!Query.collides(b, others).some(c => (c.depth || 0) > 0.5)) break;
    Body.translate(b, { x: 0, y: -2 });
  }
  b.collisionFilter.mask = 0xFFFFFFFF;
  Body.setVelocity(b, { x: 0, y: 0 });
  Body.setAngularVelocity(b, 0);
  if (b.position.x > DIVIDER) lock(b);
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

/* ---------- disegno ---------- */
function pathPiece(p, x, y, a) {
  ctx.beginPath();
  if (p.type === 'ball') { ctx.arc(x, y, p.r, 0, Math.PI * 2); return; }
  const c = Math.cos(a), s = Math.sin(a);
  p.verts.forEach((v, i) => {
    const X = x + v.x * c - v.y * s, Y = y + v.x * s + v.y * c;
    i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
  });
  ctx.closePath();
}

function drawPiece(p, x, y, a, opt = {}) {
  ctx.save();
  if (opt.lift) { ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 7; }
  pathPiece(p, x, y, a);
  ctx.globalAlpha = opt.alpha ?? (p.ice ? 0.82 : 0.95);
  const gr = ctx.createLinearGradient(x, y - 30, x, y + 30);
  gr.addColorStop(0, opt.dim ? p.color : 'rgba(255,255,255,0.0)');
  ctx.fillStyle = p.color; ctx.fill();
  ctx.shadowColor = 'transparent';
  // lucentezza vetrosa
  ctx.save(); ctx.clip();
  const hl = ctx.createLinearGradient(x, y - 40, x, y + 20);
  hl.addColorStop(0, 'rgba(255,255,255,.45)'); hl.addColorStop(0.45, 'rgba(255,255,255,.08)'); hl.addColorStop(1, 'rgba(0,0,0,.12)');
  ctx.fillStyle = hl; ctx.fillRect(x - 120, y - 120, 240, 240);
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.lineJoin = 'round'; ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(30,30,40,.55)';
  pathPiece(p, x, y, a); ctx.stroke();
  if (p.type === 'ball') {
    ctx.beginPath(); ctx.arc(x - p.r * 0.35, y - p.r * 0.35, p.r * 0.28, 0, 7);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill();
  }
  if (p.ice) {
    ctx.beginPath(); ctx.moveTo(x - 6, y - 3); ctx.lineTo(x + 3, y - 8);
    ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}

function drawBackground() {
  const W = G.world;
  const x0 = -view.ox / view.scale, y0 = -view.oy / view.scale, w = innerWidth / view.scale, h = innerHeight / view.scale;
  const gr = ctx.createLinearGradient(0, 0, 0, view.H);
  gr.addColorStop(0, W.bg[0]); gr.addColorStop(1, W.bg[1]);
  ctx.fillStyle = gr; ctx.fillRect(x0, y0, w, h);
  // metà destra leggermente più chiara
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillRect(DIVIDER, y0, x0 + w - DIVIDER, h);
  // linea di divisione
  ctx.save();
  ctx.strokeStyle = 'rgba(60,60,80,.25)'; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
  ctx.beginPath(); ctx.moveTo(DIVIDER, y0); ctx.lineTo(DIVIDER, y0 + h); ctx.stroke();
  ctx.restore();
  // frecce morbide
  ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = '#334';
  ctx.font = 'bold 120px ui-rounded, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('›', DIVIDER, view.H * 0.42);
  ctx.restore();
}

function drawBody(b, fill, stroke) {
  ctx.beginPath();
  b.vertices.forEach((v, i) => i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.6; ctx.stroke(); }
}

function drawBases() {
  // mensola sinistra
  for (const b of G.shelf) drawBody(b, '#fbfbfd', 'rgba(40,40,60,.35)');
  const B = G.base;
  for (const c of B.cons) {
    if (c.bodyA && c.bodyB) { /* assi del carretto: disegnati con le ruote */ }
  }
  for (const { b, kind } of B.parts) {
    if (kind === 'wheel') {
      ctx.beginPath(); ctx.arc(b.position.x, b.position.y, 12, 0, 7);
      ctx.fillStyle = '#5b5d6b'; ctx.fill();
      ctx.beginPath(); ctx.arc(b.position.x, b.position.y, 6, 0, 7); ctx.fillStyle = '#c9ccd8'; ctx.fill();
      ctx.save(); ctx.translate(b.position.x, b.position.y); ctx.rotate(b.angle);
      ctx.strokeStyle = '#5b5d6b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.stroke(); ctx.restore();
    } else if (kind === 'peg') {
      ctx.beginPath(); ctx.arc(b.position.x, b.position.y, 7, 0, 7);
      const g = ctx.createRadialGradient(b.position.x - 2, b.position.y - 2, 1, b.position.x, b.position.y, 7);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#8d93a5'); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = '#555b6e'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.position.x - 3, b.position.y); ctx.lineTo(b.position.x + 3, b.position.y); ctx.stroke();
    } else if (kind === 'pillar') drawBody(b, '#f4f4f8', 'rgba(40,40,60,.35)');
    else if (kind === 'fulcrum') drawBody(b, '#8d93a5', '#555b6e');
    else if (kind === 'stop' || kind === 'bump') drawBody(b, '#b8bccb', '#6c7284');
    else if (kind === 'rail') drawBody(b, '#d4d7e2', '#8d93a5');
    else drawBody(b, '#fbfbfd', 'rgba(40,40,60,.45)'); // plate, plank, deck
  }
}

function drawHUDcanvas() {
  if (G.hold > 0) {
    const k = Math.min(1, G.hold / HOLD_MS), x = DIVIDER + DIVIDER / 2, y = 40;
    ctx.save(); ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.arc(x, y, 15, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#37c871'; ctx.beginPath(); ctx.arc(x, y, 15, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

function draw() {
  const { dpr, scale, ox, oy } = view;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
  drawBackground();
  drawBases();
  if (G.time < G.hintUntil) {
    ctx.save(); ctx.setLineDash([5, 4]);
    for (const p of G.L.pieces) {
      const w = G.base.deck ? deckWorld(p, G.base.deck) : solWorld(G.L, p, G.base.ox, G.base.oy);
      pathPiece(p, w.x, w.y, w.a);
      ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fill();
      ctx.strokeStyle = 'rgba(30,30,60,.7)'; ctx.lineWidth = 1.4; ctx.stroke();
    }
    ctx.restore();
  }
  for (const b of G.bodies) {
    if (G.drag && G.drag.body === b) continue;
    drawPiece(b.plugin.piece, b.position.x, b.position.y, b.angle);
  }
  if (G.drag) {
    const b = G.drag.body;
    drawPiece(b.plugin.piece, b.position.x, b.position.y, b.angle, { lift: true });
    // anello attorno al pezzo preso
    const r = Math.max(b.bounds.max.x - b.bounds.min.x, b.bounds.max.y - b.bounds.min.y) / 2 + 10;
    ctx.save(); ctx.strokeStyle = 'rgba(55,200,113,.7)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(b.position.x, b.position.y, r, 0, 7); ctx.stroke();
    ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(b.position.x, b.position.y, r + 6, 0, 7); ctx.stroke();
    ctx.restore();
  }
  drawHUDcanvas();
}

function loop(now) {
  if (G && $('game').classList.contains('on')) {
    const dt = now - G.last; G.last = now;
    if (!$('modal').classList.contains('on') && !G.done) G.time += dt;
    step(dt);
    draw();
  }
  requestAnimationFrame(loop);
}

/* ---------- interfaccia ---------- */
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id);
  if (id === 'levels') renderLevels();
  if (id === 'home') renderHome();
}
function modal(html) { $('modal').innerHTML = `<div class="card">${html}</div>`; $('modal').classList.add('on'); }
function hideModal() { $('modal').classList.remove('on'); }
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); }

let curWorld = 0;
function renderHome() {
  let tot = 0; for (let n = 1; n <= TOTAL_LEVELS; n++) tot += Save.stars(n);
  $('homestars').textContent = `★ ${tot} / ${TOTAL_LEVELS * 3}`;
}
function renderLevels() {
  const tabs = $('worlds'); tabs.innerHTML = '';
  WORLDS.forEach((W, i) => {
    const open = Save.unlocked(i * LEVELS_PER_WORLD + 1);
    const b = document.createElement('button');
    b.className = 'world' + (i === curWorld ? ' sel' : '') + (open ? '' : ' locked');
    b.style.background = `linear-gradient(${W.bg[0]}, ${W.bg[1]})`;
    b.innerHTML = `<b>${open ? '' : '🔒 '}${W.name}</b><small>★ ${Save.worldStars(i)}/${LEVELS_PER_WORLD * 3}</small>`;
    b.onclick = () => { curWorld = i; renderLevels(); };
    tabs.appendChild(b);
  });
  const g = $('grid'); g.innerHTML = '';
  for (let k = 1; k <= LEVELS_PER_WORLD; k++) {
    const n = curWorld * LEVELS_PER_WORLD + k, s = Save.stars(n), open = Save.unlocked(n);
    const b = document.createElement('button');
    b.className = 'lv' + (open ? '' : ' locked') + (s ? ' done' : '');
    b.innerHTML = open ? `<b>${k}</b><small>${'★'.repeat(s)}<span>${'★'.repeat(3 - s)}</span></small>` : '🔒';
    if (open) b.onclick = () => startLevel(n);
    g.appendChild(b);
  }
  tabs.children[curWorld]?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]'); if (!a) return;
  const act = a.dataset.act;
  if (act === 'play') {
    let n = 1; while (n < TOTAL_LEVELS && Save.stars(n) > 0) n++;
    curWorld = Math.floor((n - 1) / LEVELS_PER_WORLD);
    show('levels');
  }
  if (act === 'home') show('home');
  if (act === 'levels') { hideModal(); curWorld = G ? G.L.world : curWorld; show('levels'); }
  if (act === 'retry') startLevel(G.n);
  if (act === 'next') startLevel(G.n + 1);
  if (act === 'hint' && G && !G.done) { G.hintUsed = true; G.hintUntil = G.time + 2500; toast('Ecco una soluzione: massimo 2 stelle.'); }
});

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
show('home');
requestAnimationFrame(loop);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* Strumento di verifica: Bilico.verifyAll() dalla console. */
window.Bilico = {
  verifyAll(from = 1, to = TOTAL_LEVELS) {
    const t0 = performance.now(), out = [];
    for (let n = from; n <= to; n++) { const L = getLevel(n); out.push({ n, pieces: L.pieces.length, tries: L.tries, base: L.base.type }); }
    return {
      ms: Math.round(performance.now() - t0), maxTries: Math.max(...out.map(o => o.tries)),
      fallback: out.filter(o => o.tries >= 160).map(o => o.n), pieces: out.map(o => o.pieces).join(','),
    };
  },
};
