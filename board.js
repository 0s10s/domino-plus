import { keyOf } from './logic.js';

// ===== tiles and board drawing =====
const PIPS = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const half = n => `<span class="half">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => `<i class="${PIPS[n].includes(i) ? 'on' : ''}"></i>`).join('')}</span>`;
const tile = (a, b, v) => `<span class="tile ${v ? 'v' : ''}" aria-label="${a}-${b}">${half(a)}${half(b)}</span>`;
const btn = (label, data, off) => `<button ${data} ${off ? 'disabled' : ''}>${label}</button>`;

let spots = {}, seenKeys = null, pending = null;
function setPending(p) { pending = p; }
function resetAnim() { spots = {}; seenKeys = null; pending = null; }
// ===== snake board, drag, throw =====

// The first tile stays in the middle; each arm grows from it and turns at the edge.
const HALF = 5.5; // half of the table width, in tile-halves
function layout(g) {
  const b = g.board || [], out = [], slots = [];
  if (!b.length) return { out, slots: [{ side: 'right', x: 0, y: 0, n: '⬇' }] };
  const start = Math.max(0, b.findIndex(t => keyOf(t.left, t.right) === g.first));
  const f = b[start], fd = f.left === f.right;
  out.push({ t: f, x: 0, y: 0, v: fd, p: f.left, q: f.right });
  const arm = (list, side, dir, turn) => {
    let x = dir * (fd ? .5 : 1), y = 0, corner = false;
    for (const t of list) {
      const double = t.left === t.right, len = double ? 1 : 2;
      const inner = side === 'right' ? t.left : t.right, outer = side === 'right' ? t.right : t.left;
      if (corner && double) x += dir; // keeps a double clear of the corner tile
      corner = false;
      if (Math.abs(x + dir * len) <= HALF - 1) {
        out.push({ t, x: x + dir * len / 2, y, v: double, p: dir > 0 ? inner : outer, q: dir > 0 ? outer : inner });
        x += dir * len;
      } else { // corner: stand the tile up and continue the other way
        out.push({ t, x: x + dir * .5, y: y + turn * .5, v: true, p: turn > 0 ? inner : outer, q: turn > 0 ? outer : inner });
        x += dir;
        y += turn * 2;
        dir = -dir;
        corner = true;
      }
    }
    const room = Math.abs(x + dir * 2) <= HALF - 1;
    slots.push({ side, x: x + dir * .55, y: room ? y : y + turn * .5, n: g.openEnds[side] });
  };
  arm(b.slice(start + 1), 'right', 1, 1);
  arm(b.slice(0, start).reverse(), 'left', -1, -1);
  return { out, slots };
}
// The board is a 3D table: .board is the wooden frame, .plane is the tilted felt.
const SCALE = 1.42; // must match the scale() in .plane (style.css)
function boardHTML(g) {
  const { out, slots } = layout(g);
  return '<div class="board"><div class="plane">' + out.map(o =>
    `<span class="played" data-k="${keyOf(o.t.left, o.t.right)}" data-by="${o.t.bySeat}" data-x="${o.x}" data-y="${o.y}" data-w="${o.v ? 1 : 2}" data-h="${o.v ? 2 : 1}">${tile(o.p, o.q, o.v)}</span>`).join('') +
    slots.map(o => `<span class="slot" data-slot="${o.side}" data-x="${o.x}" data-y="${o.y}" data-w="1" data-h="1">${o.n}</span>`).join('') + '</div></div>';
}
// Sizes the tiles. They only shrink if the chain would leave the table.
// The felt is enlarged and tilted in 3D, so the usable area is smaller than its box.
function fit() {
  const board = document.querySelector('.board');
  const plane = board?.querySelector('.plane');
  if (!plane) return;
  const items = [...plane.children].map(el => ({ el, x: +el.dataset.x, y: +el.dataset.y, w: +el.dataset.w, h: +el.dataset.h }));
  const u = Math.min(32, plane.clientWidth / (HALF * 2 * SCALE * 1.03),
    ...items.map(o => (plane.clientHeight * .70 / 2 - 4) / (Math.abs(o.y) + o.h / 2)));
  board.style.setProperty('--u', u + 'px');
  items.forEach(o => {
    o.el.style.left = plane.clientWidth / 2 + (o.x - o.w / 2) * u + 'px';
    o.el.style.top = plane.clientHeight / 2 + (o.y - o.h / 2) * u + 'px';
  });
}
function animateNew(g) {
  if (!g) { seenKeys = null; return; }
  const now = new Set((g.board || []).map(t => keyOf(t.left, t.right)));
  if (seenKeys && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('.played').forEach(el => {
      if (seenKeys.has(el.dataset.k)) return;
      const mine = pending?.k === el.dataset.k ? pending : null;
      const src = mine || document.querySelector(`[data-seat="${el.dataset.by}"]`)?.getBoundingClientRect();
      if (!src) return;
      const to = el.getBoundingClientRect();
      const spin = !mine || mine.thrown ? 720 : 0;
      // the tile lives on the tilted plane, so convert the screen offset to plane space
      let inv = null;
      try { inv = new DOMMatrix(getComputedStyle(el.closest('.plane')).transform).inverse(); } catch {}
      const p = inv ? inv.transformPoint(new DOMPoint(src.left - to.left, src.top - to.top)) : { x: src.left - to.left, y: src.top - to.top };
      el.animate([{ transform: `translate(${p.x}px, ${p.y}px) rotate(${spin}deg) scale(1.4)` }, { transform: 'none' }],
        { duration: spin ? 900 : 400, easing: 'cubic-bezier(.2,.8,.3,1)' });
      if (mine) pending = null;
    });
  }
  const table = document.querySelector('.board')?.getBoundingClientRect(), fresh = {};
  document.querySelectorAll('.played').forEach(el => {
    if (!seenKeys?.has(el.dataset.k)) { fresh[el.dataset.k] = { x: el.offsetLeft, y: el.offsetTop }; return; }
    const old = spots[el.dataset.k], at = { x: el.offsetLeft, y: el.offsetTop };
    if (old && table && (old.x !== at.x || old.y !== at.y))
      el.animate([{ transform: `translate(${old.x - at.x}px, ${old.y - at.y}px)` }, { transform: 'none' }], { duration: 350, easing: 'ease-out' });
    fresh[el.dataset.k] = at;
  });
  spots = fresh;
  seenKeys = now;
}

// ===== dealing: tiles are tossed on the table, shake, then go 2 + 2 + 3 to each player =====
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function dealShow(players, s) {
  const table = document.querySelector('.table');
  if (!table || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (table.querySelector('.deal')) return;
  const tr = table.getBoundingClientRect(), W = tr.width, H = tr.height;
  if (W < 60 || H < 60) return;
  const wrap = document.createElement('div');
  wrap.className = 'deal';
  wrap.style.cssText = `position:fixed;left:${tr.left}px;top:${tr.top}px;width:${W}px;height:${H}px;overflow:hidden;pointer-events:none;z-index:8`;
  document.body.append(wrap); // outside #app so re-renders do not remove it
  const br = table.querySelector('.board')?.getBoundingClientRect();
  const cx = br ? br.left - tr.left + br.width / 2 : W / 2;
  const cy = br ? br.top - tr.top + br.height / 2 : H / 2;
  const bw = br ? br.width : W, bh = br ? br.height : H;
  const total = players.length * 7;
  const rnd = n => (Math.random() - .5) * n;
  const tiles = [];
  // 1) toss from the middle pile and scatter on the table
  for (let i = 0; i < total; i++) {
    const el = document.createElement('i');
    el.className = 'deal-tile';
    wrap.append(el);
    const sx = cx + rnd(bw * .55), sy = cy + rnd(bh * .45), rot = rnd(110);
    el.animate([
      { transform: `translate(${cx + rnd(30)}px, ${cy - 26 + rnd(16)}px) rotate(0deg) scale(.6)`, opacity: 0 },
      { transform: `translate(${sx}px, ${sy}px) rotate(${rot}deg) scale(1)`, opacity: 1 }
    ], { duration: 360, delay: i * 14, easing: 'cubic-bezier(.2,.9,.3,1.15)', fill: 'both' });
    tiles.push({ el, sx, sy, rot });
  }
  await sleep(360 + total * 14 + 50);
  // 2) shake randomly
  const shakes = tiles.map(({ el, sx, sy, rot }) => {
    const f = [];
    for (let k = 1; k <= 3; k++) {
      const last = k === 3;
      f.push({ transform: `translate(${last ? sx : sx + rnd(16)}px, ${last ? sy : sy + rnd(16)}px) rotate(${last ? rot : rot + rnd(36)}deg)` });
    }
    return el.animate(f, { duration: 400, easing: 'ease-in-out', fill: 'both' });
  });
  await Promise.all(shakes.map(a => a.finished));
  await sleep(50);
  // 3) deal to players in rounds: 2, then 2, then 3 (7 each)
  const target = {};
  players.forEach(n => {
    const r = table.querySelector(`[data-seat="${n}"]`)?.getBoundingClientRect();
    target[n] = r
      ? { x: r.left - tr.left + r.width / 2, y: r.top - tr.top + r.height / 2 }
      : { x: cx, y: n === s ? H - 18 : 18 };
  });
  let ti = 0;
  for (const count of [2, 2, 3]) {
    for (let k = 0; k < count; k++) {
      for (const n of players) {
        const t = tiles[ti];
        if (!t) break;
        const tg = target[n];
        t.el.animate([
          { transform: `translate(${t.sx}px, ${t.sy}px) rotate(${t.rot}deg) scale(1)`, opacity: 1 },
          { transform: `translate(${(t.sx + tg.x) / 2}px, ${Math.min(t.sy, tg.y) - 26}px) rotate(${t.rot * .5}deg) scale(.85)`, opacity: 1, offset: .5 },
          { transform: `translate(${tg.x}px, ${tg.y}px) rotate(0deg) scale(.45)`, opacity: 0 }
        ], { duration: 250, delay: ti * 46, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
        ti++;
      }
    }
  }
  await sleep(ti * 46 + 320);
  wrap.remove();
}

export { tile, btn, boardHTML, fit, animateNew, setPending, resetAnim, dealShow };
