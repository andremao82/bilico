'use strict';
/* Bilico — mondi, fisica condivisa e generatore di livelli verificati.
   Meccanica: schermo diviso in due. A sinistra una pila di pezzi, a destra una base.
   Si trascinano tutti i pezzi a destra; un pezzo lasciato a destra non si sposta più.
   Vince la struttura che resta ferma per 2 secondi. */

const LEVELS_PER_WORLD = 25;
const WORLD_W = 660, DIVIDER = 330;
const MAX_TOWER = 190;

const WORLDS = [
  { name: 'Prato', bg: ['#eef4e6', '#dfe9d2'], bases: ['plate'], caps: [], hint: 'Porta tutti i pezzi a destra. Più scuro = più pesante.' },
  { name: 'Dune', bg: ['#f6eddc', '#eadbbf'], bases: ['plate', 'pillars'], caps: ['tri', 'half'], hint: 'Due colonne: costruisci un ponte.' },
  { name: 'Scogliera', bg: ['#e3f1f6', '#cfe3ec'], bases: ['pegs', 'plate'], caps: ['tri', 'half', 'ball', 'trap'], hint: 'Perni: appoggia una trave su tutti.' },
  { name: 'Vetta', bg: ['#eceef4', '#d9dde8'], bases: ['plate', 'pegs'], caps: ['tri', 'half', 'trap'], tilt: [0.05, 0.12], hint: 'Base in pendenza: attenti a cosa scivola.' },
  { name: 'Ghiacciaio', bg: ['#eef7fb', '#d8ebf3'], bases: ['plate', 'pillars', 'pegs'], caps: ['tri', 'half', 'ball', 'trap'], ice: 0.35, hint: 'I pezzi di ghiaccio scivolano.' },
  { name: 'Altalena', bg: ['#fbeee6', '#f0d9cc'], bases: ['seesaw'], caps: ['tri', 'half', 'trap'], hint: 'Altalena: distribuisci il peso.' },
  { name: 'Carretto', bg: ['#ecebf5', '#d9d7ea'], bases: ['cart'], caps: ['tri', 'half', 'ball', 'trap'], hint: 'Il carretto ha le ruote: non spingerlo!' },
  { name: 'Cosmo', bg: ['#e9e6f3', '#d3cde6'], bases: ['plate', 'pillars', 'pegs', 'seesaw', 'cart'], caps: ['tri', 'half', 'ball', 'trap'], tilt: [0.03, 0.08], ice: 0.2, grav: 0.6, hint: 'Gravità ridotta.' },
];
const TOTAL_LEVELS = WORLDS.length * LEVELS_PER_WORLD;

/* Tinte dei pezzi; la sfumatura (chiaro/medio/scuro) indica il peso. */
const HUES = ['#e05a47', '#f0a830', '#7cc242', '#3fa7c9', '#9a5ac8', '#e46fa5', '#e8d03c'];
const DENS = [0.0008, 0.0016, 0.0034];
const SHADE = [0.38, 0, -0.42];

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function rr(rng, a, b) { return a + (b - a) * rng(); }

const Phys = {
  STEP: 1000 / 120,
  engine(L) {
    const e = Matter.Engine.create({ positionIterations: 16, velocityIterations: 12, constraintIterations: 6 });
    e.gravity.y = L.grav || 1;
    return e;
  },
  bodyFor(p, x, y, angle) {
    const o = {
      friction: p.ice ? 0.02 : 0.9, frictionStatic: p.ice ? 0.04 : 1.6,
      restitution: 0, density: p.dens, slop: 0.02, frictionAir: 0.004,
    };
    const b = p.type === 'ball'
      ? Matter.Bodies.circle(x, y, p.r, o, 36)
      : Matter.Bodies.fromVertices(x, y, [p.verts.map(v => ({ x: v.x, y: v.y }))], o);
    Matter.Body.setPosition(b, { x, y });
    Matter.Body.setAngle(b, angle);
    b.plugin = { piece: p };
    return b;
  },
  /* Base di destra, bordo superiore centrato in (ox, oy). */
  addBase(e, L, ox, oy) {
    const B = L.base, out = { bodies: [], parts: [], cons: [], ox, oy, deck: null };
    const so = { isStatic: true, friction: 1, frictionStatic: 2, restitution: 0 };
    const add = (b, kind) => { out.bodies.push(b); out.parts.push({ b, kind }); return b; };
    if (B.type === 'plate') {
      const b = add(Matter.Bodies.rectangle(ox, oy + 7, B.w, 14, so), 'plate');
      if (B.tilt) Matter.Body.rotate(b, B.tilt, { x: ox, y: oy });
      out.limitY = oy + 7 + Math.abs(Math.sin(B.tilt || 0)) * B.w / 2;
    } else if (B.type === 'pillars') {
      for (const s of B.segs) add(Matter.Bodies.rectangle(ox + (s.x0 + s.x1) / 2, oy + 300, s.x1 - s.x0, 600, so), 'pillar');
      out.limitY = oy + 4;
    } else if (B.type === 'pegs') {
      for (const s of B.segs) add(Matter.Bodies.circle(ox + (s.x0 + s.x1) / 2, oy + 7, 7, so), 'peg');
      out.limitY = oy + 4;
    } else if (B.type === 'seesaw') {
      const plank = add(Matter.Bodies.rectangle(ox, oy + 6, B.w, 12, { friction: 1, frictionStatic: 2, restitution: 0, density: 0.003, frictionAir: 0.06 }), 'plank');
      const pin = Matter.Constraint.create({ pointA: { x: ox, y: oy + 12 }, bodyB: plank, pointB: { x: 0, y: 6 }, length: 0, stiffness: 1 });
      out.cons.push(pin);
      add(Matter.Bodies.fromVertices(ox, oy + 12 + 30, [[{ x: 0, y: 0 }, { x: 24, y: 60 }, { x: -24, y: 60 }]], so), 'fulcrum');
      Matter.Body.setPosition(out.bodies[1], { x: ox, y: oy + 12 + 40 + 3 });
      const d = B.w / 2 - 10, max = 0.08;
      for (const s of [-1, 1]) add(Matter.Bodies.rectangle(ox + s * d, oy + 12 + d * Math.tan(max) + 4, 10, 8, so), 'stop');
      out.deck = plank;
      out.limitY = oy + 14 + d * Math.sin(max);
    } else if (B.type === 'cart') {
      const deck = add(Matter.Bodies.rectangle(ox, oy + 6, B.w, 12, { friction: 1, frictionStatic: 2, restitution: 0, density: 0.002 }), 'deck');
      const wx = B.w / 2 - 16, wy = oy + 26;
      for (const s of [-1, 1]) {
        const wh = add(Matter.Bodies.circle(ox + s * wx, wy, 12, { friction: 1, frictionStatic: 2, restitution: 0, density: 0.002 }), 'wheel');
        out.cons.push(Matter.Constraint.create({ bodyA: deck, pointA: { x: s * wx, y: 20 }, bodyB: wh, pointB: { x: 0, y: 0 }, length: 0, stiffness: 1 }));
      }
      const rw = B.w + 110;
      add(Matter.Bodies.rectangle(ox, wy + 12 + 5, rw, 10, so), 'rail');
      for (const s of [-1, 1]) add(Matter.Bodies.rectangle(ox + s * (rw / 2 - 5), wy + 12 - 4, 10, 18, so), 'bump');
      out.deck = deck;
      out.limitY = oy + 10;
    }
    Matter.Composite.add(e.world, [...out.bodies, ...out.cons]);
    return out;
  },
  /* Base di sinistra: piano bianco con due bordini. */
  addShelf(e, L, cx, oy) {
    const so = { isStatic: true, friction: 1, frictionStatic: 2, restitution: 0 };
    const w = L.shelfW;
    const bodies = [
      Matter.Bodies.rectangle(cx, oy + 7, w, 14, so),
      Matter.Bodies.rectangle(cx - w / 2 + 4, oy - 9, 8, 20, so),
      Matter.Bodies.rectangle(cx + w / 2 - 4, oy - 9, 8, 20, so),
    ];
    Matter.Composite.add(e.world, bodies);
    return bodies;
  },
};

function solWorld(L, p, ox, oy) {
  const t = L.base.tilt || 0, c = Math.cos(t), s = Math.sin(t);
  return { x: ox + p.sx * c - p.sy * s, y: oy + p.sx * s + p.sy * c, a: t };
}

function angDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function polyCentroid(v) {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < v.length; i++) {
    const p = v[i], q = v[(i + 1) % v.length], cr = p.x * q.y - q.x * p.y;
    A += cr; cx += (p.x + q.x) * cr; cy += (p.y + q.y) * cr;
  }
  A /= 2;
  return { x: cx / (6 * A), y: cy / (6 * A) };
}

function shapeVerts(p) {
  const w = p.w, h = p.h;
  switch (p.type) {
    case 'rect': return [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
    case 'tri': return [{ x: -w / 2, y: h / 2 }, { x: 0, y: -h / 2 }, { x: w / 2, y: h / 2 }];
    case 'trap': return [{ x: -w / 2, y: h / 2 }, { x: -p.tw / 2, y: -h / 2 }, { x: p.tw / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }];
    case 'half': {
      const out = [];
      for (let i = 0; i <= 14; i++) { const a = Math.PI - (i / 14) * Math.PI; out.push({ x: p.r * Math.cos(a), y: h / 2 - p.r * Math.sin(a) }); }
      return out;
    }
  }
  return null;
}

function supported(a, b, sup) {
  const c = (a + b) / 2;
  for (const s of sup) if (c >= s.x0 + 3 && c <= s.x1 - 3) return true;
  let l = false, r = false;
  for (const s of sup) {
    if (s.x1 > a + 4 && s.x0 < c) l = true;
    if (s.x0 < b - 4 && s.x1 > c) r = true;
  }
  return l && r;
}

function pickBase(wi, W, t, rng) {
  const type = W.bases[Math.floor(rng() * W.bases.length)];
  const B = { type, tilt: 0 };
  const wid = (a, b) => Math.max(70, rr(rng, a, b) - t * 50);
  if (type === 'plate') {
    B.w = wid(150, 210);
    if (W.tilt && (wi === 3 || rng() < 0.4)) B.tilt = (rng() < 0.5 ? -1 : 1) * rr(rng, W.tilt[0], W.tilt[1]) * (0.6 + 0.4 * t);
    B.segs = [{ x0: -B.w / 2, x1: B.w / 2 }];
  } else if (type === 'pillars') {
    const pw = rr(rng, 26, 46) - t * 8, gap = rr(rng, 40, 90) + t * 30;
    B.segs = [{ x0: -gap / 2 - pw, x1: -gap / 2 }, { x0: gap / 2, x1: gap / 2 + pw }];
    B.bridge = true;
  } else if (type === 'pegs') {
    const n = rng() < 0.5 ? 2 : 3, span = rr(rng, 70, 140) + t * 30;
    B.segs = [];
    for (let i = 0; i < n; i++) { const x = -span / 2 + span * i / (n - 1); B.segs.push({ x0: x - 3, x1: x + 3 }); }
    B.bridge = true;
  } else if (type === 'seesaw') {
    B.w = wid(170, 230);
    B.segs = [{ x0: -B.w / 2, x1: B.w / 2 }];
    B.sym = true;
  } else if (type === 'cart') {
    B.w = wid(130, 180);
    B.segs = [{ x0: -B.w / 2, x1: B.w / 2 }];
  }
  return B;
}

function buildLayout(n, wi, W, t, rng, ease) {
  const B = pickBase(wi, W, t, rng);
  const sym = !!B.sym;
  let count = Math.min(12, 3 + Math.round(t * 4) + Math.floor(wi * 0.7));
  if (ease) count = Math.max(3, count - 2 * ease);
  const iceP = B.tilt ? 0 : (W.ice || 0);
  let capN = 0;
  if (W.caps.length) capN = (rng() < 0.8 ? 1 : 0) + (rng() < 0.3 + t * 0.4 ? 1 : 0);
  if (sym) capN = Math.min(capN, 1);
  capN = Math.min(capN, count - 2);
  const rectTarget = count - capN;

  const boxes = [];
  let sup = B.segs.map(s => ({ ...s })), y = 0, layer = 0, rects = 0;
  if (B.bridge) { // primo strato: una trave sopra tutti gli appoggi
    const L0 = Math.min(...sup.map(s => s.x0)), R0 = Math.max(...sup.map(s => s.x1));
    const a = L0 - rr(rng, 0, 16), b = R0 + rr(rng, 0, 16), H = rr(rng, 12, 18);
    boxes.push({ type: 'rect', w: b - a, h: H, x: (a + b) / 2, y: -H / 2 });
    sup = [{ x0: a, x1: b }]; y = -H - 0.2; rects = 1; layer = 1;
  }
  while (rects < rectTarget && layer < 12 && -y < MAX_TOWER - 40) {
    const L0 = Math.min(...sup.map(s => s.x0)), R0 = Math.max(...sup.map(s => s.x1));
    const span = R0 - L0;
    const tall = rng() < 0.16;
    const H = tall ? rr(rng, 40, 56) : rr(rng, 16, 32);
    const minW = tall ? 18 : 24, maxW = tall ? 32 : 90;
    const shrink = span * 0.2;
    let left = L0 + rr(rng, -6 * t, shrink), right = R0 - rr(rng, -6 * t, shrink);
    if (sym) { const e = Math.max(-left, right, 13); left = -e; right = e; }
    if (right - left < 26) { const m = (L0 + R0) / 2; left = m - 13; right = m + 13; }
    const remain = rectTarget - rects, made = [];
    const put = (a, b) => made.push({ type: 'rect', w: b - a, h: H, x: (a + b) / 2, y: y - H / 2 });
    if (!sym) {
      let x = left;
      while (x < right - 14 && made.length < remain) {
        let w = rr(rng, minW, maxW);
        if (x + w > right || right - (x + w) < 22) w = right - x;
        if (w < 14) break;
        if (supported(x, x + w, sup)) put(x, x + w);
        x += w + (rng() < 0.28 ? rr(rng, 6, 22) : 1);
      }
    } else {
      let x;
      if (remain % 2 === 1 || rng() < 0.45) {
        const w = Math.min(2 * right, rr(rng, minW, maxW));
        if (supported(-w / 2, w / 2, sup)) { put(-w / 2, w / 2); x = w / 2 + (rng() < 0.28 ? rr(rng, 6, 20) : 1); }
        else x = rr(rng, 3, 10);
      } else x = rr(rng, 0.5, 10);
      while (x < right - 14 && made.length + 2 <= remain) {
        let w = rr(rng, minW, maxW);
        if (x + w > right || right - (x + w) < 22) w = right - x;
        if (w < 14) break;
        if (supported(x, x + w, sup)) { put(x, x + w); put(-x - w, -x); }
        x += w + (rng() < 0.28 ? rr(rng, 6, 22) : 1);
      }
    }
    if (!made.length) break;
    boxes.push(...made);
    rects += made.length;
    sup = made.map(p => ({ x0: p.x - p.w / 2, x1: p.x + p.w / 2 })).sort((a, b) => a.x0 - b.x0);
    y -= H + 0.2;
    layer++;
  }

  const caps = [];
  const makeCap = (type, seg, cxo) => {
    const sw = seg.x1 - seg.x0;
    if (type === 'tri') {
      const w = Math.min(sw, rr(rng, 30, 66)); if (w < 24) return null;
      const h = rr(rng, 22, 40);
      return { type, w, h, x: cxo ?? (seg.x0 + seg.x1) / 2 + rr(rng, -(sw - w) / 2, (sw - w) / 2), y: y - h / 2 };
    }
    if (type === 'half') {
      const r = Math.min(sw / 2, rr(rng, 14, 30)); if (r < 12) return null;
      return { type, w: 2 * r, h: r, r, x: cxo ?? (seg.x0 + seg.x1) / 2 + rr(rng, -(sw / 2 - r), sw / 2 - r), y: y - r / 2 };
    }
    if (type === 'trap') {
      const w = Math.min(sw, rr(rng, 36, 80)); if (w < 30) return null;
      const h = rr(rng, 16, 30);
      return { type, w, tw: w * rr(rng, 0.4, 0.75), h, x: cxo ?? (seg.x0 + seg.x1) / 2 + rr(rng, -(sw - w) / 2, (sw - w) / 2), y: y - h / 2 };
    }
    return null;
  };
  const gaps = [];
  for (let i = 0; i + 1 < sup.length; i++) {
    const g = sup[i + 1].x0 - sup[i].x1;
    if (g >= 6 && g <= 36 && sup[i].x1 - sup[i].x0 > 20 && sup[i + 1].x1 - sup[i + 1].x0 > 20) gaps.push({ a: sup[i].x1, b: sup[i + 1].x0 });
  }
  const used = new Set();
  for (let k = 0; k < capN; k++) {
    let type = W.caps[Math.floor(rng() * W.caps.length)];
    if (type === 'ball' && gaps.length && !sym) {
      const g = gaps.splice(Math.floor(rng() * gaps.length), 1)[0];
      const half = (g.b - g.a) / 2, r = half + rr(rng, 6, 12);
      caps.push({ type: 'ball', w: 2 * r, h: 2 * r, r, x: (g.a + g.b) / 2, y: y - Math.sqrt(r * r - half * half) });
      continue;
    }
    if (type === 'ball') type = 'tri';
    if (sym) {
      const seg = sup.find(s => s.x0 < 0 && s.x1 > 0);
      if (seg) { const h = Math.min(-seg.x0, seg.x1); const c = makeCap(type, { x0: -h, x1: h }, 0); if (c) caps.push(c); }
      continue;
    }
    const order = sup.map((s, i) => i).filter(i => !used.has(i)).sort(() => rng() - 0.5);
    for (const i of order) { const c = makeCap(type, sup[i]); if (c) { caps.push(c); used.add(i); break; } }
  }

  const all = [...boxes, ...caps];
  // Peso: nell'altalena i pezzi speculari hanno lo stesso colore e peso.
  const look = new Map();
  const pieces = all.map(b => {
    const key = sym ? `${Math.abs(b.x).toFixed(1)}|${b.y.toFixed(1)}|${b.w.toFixed(1)}` : null;
    let hue, sh;
    if (key && look.has(key)) ({ hue, sh } = look.get(key));
    else {
      hue = HUES[Math.floor(rng() * HUES.length)];
      sh = Math.floor(rng() * 3);
      if (key) look.set(key, { hue, sh });
    }
    const p = { type: b.type, w: b.w, h: b.h, tw: b.tw, r: b.r, ice: rng() < iceP, dens: DENS[sh], heavy: sh };
    p.color = p.ice ? '#bfe6f7' : shade(hue, SHADE[sh]);
    let bx = b.x, by = b.y;
    if (p.type !== 'ball') {
      const v = shapeVerts(p), c = polyCentroid(v);
      p.verts = v.map(q => ({ x: q.x - c.x, y: q.y - c.y }));
      bx += c.x; by += c.y;
    } else p.verts = null;
    p.sx = bx; p.sy = by;
    return p;
  });
  const top = Math.min(0, ...all.map(b => b.y - b.h / 2));
  return { base: B, grav: W.grav || 1, pieces, towerH: -top };
}

/* Posizione della soluzione sul piano mobile (altalena, carretto) nella sua posa attuale. */
function deckWorld(p, deck) {
  const a = deck.angle, c = Math.cos(a), s = Math.sin(a), ly = p.sy - 6;
  return { x: deck.position.x + p.sx * c - ly * s, y: deck.position.y + p.sx * s + ly * c, a };
}

function liftFree(b, others) {
  for (let i = 0; i < 60; i++) {
    if (!Matter.Query.collides(b, others).some(c => (c.depth || 0) > 0.5)) return;
    Matter.Body.translate(b, { x: 0, y: -2 });
  }
}

function verifyLevel(L) {
  const e = Phys.engine(L);
  const base = Phys.addBase(e, L, 0, 0);
  const run = n => { for (let i = 0; i < n; i++) Matter.Engine.update(e, Phys.STEP); };
  // come un giocatore: un pezzo alla volta, dal basso
  const order = L.pieces.map((p, i) => i).sort((a, b) => L.pieces[b].sy - L.pieces[a].sy);
  const bs = new Array(L.pieces.length);
  for (const i of order) {
    const p = L.pieces[i];
    const w = base.deck ? deckWorld(p, base.deck) : solWorld(L, p, 0, 0);
    const b = Phys.bodyFor(p, w.x, w.y - 0.5, w.a);
    liftFree(b, Matter.Composite.allBodies(e.world));
    Matter.Composite.add(e.world, b);
    bs[i] = b;
    run(70);
  }
  run(420);
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.speed > 0.1 || b.position.y > base.limitY) return false;
    if (!base.deck) {
      const w = solWorld(L, L.pieces[i], 0, 0);
      if (Math.hypot(b.position.x - w.x, b.position.y - w.y) > 6) return false;
      if (L.pieces[i].type !== 'ball' && Math.abs(angDiff(b.angle, w.a)) > 0.08) return false;
    }
  }
  return !base.deck || (base.deck.speed < 0.1 && Math.abs(base.deck.position.x) < 30);
}

/* Pila di partenza a sinistra: incastro per altezze, poi assestamento fisico. */
function buildPile(L, rng, wide = 1) {
  const order = L.pieces.map((p, i) => i).sort((a, b) => {
    const A = L.pieces[a], B = L.pieces[b];
    const flat = p => (p.type === 'rect' ? 0 : 1);
    return flat(A) - flat(B) || (B.w * B.h) - (A.w * A.h) + (rng() - 0.5) * 400;
  });
  // pila compatta al centro della mensola (più alta, da smontare)
  const area = L.pieces.reduce((s, p) => s + p.w * p.h, 0);
  const W = Math.min(L.shelfW - 20, Math.max(Math.max(...L.pieces.map(p => p.w)) + 8, Math.sqrt(area) * (1.1 + rng() * 0.4) * wide));
  const cells = Math.ceil(W / 2), hm = new Float32Array(cells);
  const pos = [];
  for (const i of order) {
    const p = L.pieces[i], w = p.w, h = p.h, cw = Math.ceil(w / 2);
    let best = null;
    for (let c = 0; c + cw <= cells; c++) {
      let mx = 0, mn = 1e9;
      for (let k = c; k < c + cw; k++) { mx = Math.max(mx, hm[k]); mn = Math.min(mn, hm[k]); }
      const score = mx + (mx - mn) * 0.6 + rng() * 6;
      if (!best || score < best.score) best = { c, mx, score };
    }
    for (let k = best.c; k < best.c + cw; k++) hm[k] = best.mx + h;
    const x = -W / 2 + best.c * 2 + w / 2, by = -best.mx - h / 2;
    pos[i] = { x, y: by, bx: x, by };
  }
  // assestamento
  const e = Phys.engine(L);
  Phys.addShelf(e, L, 0, 0);
  const bs = L.pieces.map((p, i) => {
    // baricentro = centro riquadro + offset (come nella soluzione)
    const off = p.type === 'ball' ? 0 : centroidOffset(p);
    return Phys.bodyFor(p, pos[i].x, pos[i].y + off - 0.3, 0);
  });
  Matter.Composite.add(e.world, bs);
  for (let i = 0; i < 480; i++) Matter.Engine.update(e, Phys.STEP);
  const out = [];
  for (const b of bs) {
    if (b.speed > 0.1 || b.position.y > 0 || Math.abs(b.position.x) > L.shelfW / 2) return null;
    out.push({ x: b.position.x, y: b.position.y, a: b.angle });
  }
  const top = Math.min(...bs.map(b => b.bounds.min.y));
  if (-top > MAX_TOWER + 10) return null;
  return out;
}

function centroidOffset(p) {
  // distanza verticale tra centro del riquadro e baricentro (positiva verso il basso)
  const v = shapeVerts(p), c = polyCentroid(v);
  return c.y;
}

const _levelCache = new Map();
const LEVEL_STORE = 'bilico.lv5.';
function getLevel(n) {
  if (_levelCache.has(n)) return _levelCache.get(n);
  try {
    const raw = localStorage.getItem(LEVEL_STORE + n);
    if (raw) { const L = JSON.parse(raw); _levelCache.set(n, L); return L; }
  } catch { /* rigenera */ }
  const wi = Math.floor((n - 1) / LEVELS_PER_WORLD), W = WORLDS[wi];
  const t = ((n - 1) % LEVELS_PER_WORLD) / (LEVELS_PER_WORLD - 1);
  let L = null, tries = 0;
  for (let attempt = 0; attempt < 160 && !L; attempt++) {
    tries++;
    const ease = attempt < 45 ? 0 : attempt < 80 ? 1 : attempt < 110 ? 2 : 3;
    const rng = mulberry32(n * 7919 + attempt * 104729 + 17);
    const cand = buildLayout(n, wi, W, t, rng, ease);
    if (cand.pieces.length < 2 || !verifyLevel(cand)) continue;
    const area = cand.pieces.reduce((s, p) => s + p.w * p.h, 0);
    cand.shelfW = Math.min(300, Math.max(170, Math.sqrt(area) * 2.1, ...cand.pieces.map(p => p.w + 40)));
    for (let k = 0; k < 8 && !cand.pile; k++) cand.pile = buildPile(cand, mulberry32(n * 13 + k * 977), k < 4 ? 1 : 1.8);
    if (cand.pile) L = cand;
  }
  if (!L) { // ripiego sicuro
    const rng = mulberry32(n);
    L = buildLayout(n, 0, WORLDS[0], 0, rng, 3);
    L.shelfW = 300;
    L.pile = buildPile(L, rng) || L.pieces.map((p, i) => ({ x: -100 + i * 70, y: -p.h / 2, a: 0 }));
  }
  L.n = n; L.world = wi; L.tries = tries;
  L.pieces.forEach((p, i) => { p.id = i; });
  _levelCache.set(n, L);
  try { localStorage.setItem(LEVEL_STORE + n, JSON.stringify(L)); } catch { /* spazio pieno */ }
  return L;
}
