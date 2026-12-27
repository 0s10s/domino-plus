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
function boardHTML(g) {
  const { out, slots } = layout(g);
  return '<div class="board">' + out.map(o =>
    `<span class="played" data-k="${keyOf(o.t.left, o.t.right)}" data-by="${o.t.bySeat}" data-x="${o.x}" data-y="${o.y}" data-w="${o.v ? 1 : 2}" data-h="${o.v ? 2 : 1}">${tile(o.p, o.q, o.v)}</span>`).join('') +
    slots.map(o => `<span class="slot" data-slot="${o.side}" data-x="${o.x}" data-y="${o.y}" data-w="1" data-h="1">${o.n}</span>`).join('') + '</div>';
}
// Sizes the tiles. They only shrink if the chain would leave the table.
function fit() {
  const board = document.querySelector('.board');
  if (!board) return;
  const items = [...board.children].map(el => ({ el, x: +el.dataset.x, y: +el.dataset.y, w: +el.dataset.w, h: +el.dataset.h }));
  const u = Math.min(34, board.clientWidth / (HALF * 2),
    ...items.map(o => (board.clientHeight / 2 - 4) / (Math.abs(o.y) + o.h / 2)));
  board.style.setProperty('--u', u + 'px');
  items.forEach(o => {
    o.el.style.left = board.clientWidth / 2 + (o.x - o.w / 2) * u + 'px';
    o.el.style.top = board.clientHeight / 2 + (o.y - o.h / 2) * u + 'px';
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
      el.animate([{ transform: `translate(${src.left - to.left}px, ${src.top - to.top}px) rotate(${spin}deg) scale(1.4)` }, { transform: 'none' }],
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

export { tile, btn, boardHTML, fit, animateNew, setPending, resetAnim };
