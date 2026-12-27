import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getDatabase, ref, onValue, runTransaction, remove } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";

import { keyOf, SEATS, hand, pips, sides, canPlay, deal, dealSolo, apply } from './logic.js';
import { tile, btn, boardHTML, fit, animateNew, setPending, resetAnim } from './board.js';

// ===== UI =====
const db = getDatabase(initializeApp({ databaseURL: "https://domino-78948-default-rtdb.firebaseio.com" }));
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), n => 'abcdefghijklmnopqrstuvwxyz0123456789'[n % 36]).join('');
const url = new URL(location.href);
const found = url.searchParams.get('g');
const roomId = /^[a-z0-9]{10}$/.test(found || '') ? found : null;
const store = url.searchParams.has('test') ? sessionStorage : localStorage;
const key = 'domino_' + roomId;
let me = null;
try { me = JSON.parse(store.getItem(key)); } catch {}
let room = {}, sel = null, busy = false, loaded = !roomId, askDelete = false, askRestart = false, choosing = false;
const $ = id => document.getElementById(id);
const say = m => $('msg').textContent = m;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const mySeat = () => me && room.seats?.[me.seat]?.token === me.token ? me.seat : null;
const name = s => esc(room.seats?.[s]?.name || 'المقعد ' + s);

// ===== sound, vibration, small helpers =====
const ls = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
let soundOn = ls.get('domino_sound', '1') !== '0';
let ac = null;
function beep(freq, dur = 0.08, type = 'sine', vol = 0.06, delay = 0) {
  if (!soundOn) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + delay;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    v.gain.setValueAtTime(0, t);
    v.gain.linearRampToValueAtTime(vol, t + 0.01);
    v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(v).connect(ac.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch {}
}
const sfx = {
  place() { beep(520, .09, 'triangle', .09); beep(260, .12, 'sine', .06, .02); },
  pick() { beep(700, .05, 'sine', .05); },
  turn() { beep(880, .12, 'sine', .09); beep(1175, .16, 'sine', .09, .13); },
  win() { [523, 659, 784, 1047].forEach((f, i) => beep(f, .2, 'triangle', .09, i * .12)); },
  err() { beep(160, .18, 'sawtooth', .05); },
};
const buzz = p => { try { navigator.vibrate?.(p); } catch {} };

const soundBtn = $('sound');
const syncSoundBtn = () => {
  soundBtn.textContent = soundOn ? '🔊' : '🔇';
  soundBtn.setAttribute('aria-pressed', String(soundOn));
};
syncSoundBtn();
soundBtn.onclick = () => {
  soundOn = !soundOn;
  ls.set('domino_sound', soundOn ? '1' : '0');
  syncSoundBtn();
  if (soundOn) sfx.pick();
};
$('help').onclick = () => $('rules').showModal();

const netEl = $('net');
onValue(ref(db, '.info/connected'), s => {
  const on = s.val() === true;
  netEl.textContent = on ? 'متصل' : 'غير متصل';
  netEl.className = 'pill ' + (on ? 'on' : 'off');
});

function toast(text, ms = 2400) {
  const m = document.createElement('div');
  m.className = 'toast';
  m.textContent = text;
  document.body.append(m);
  setTimeout(() => m.remove(), ms);
}

async function join(seat) {
  if (mySeat()) return;
  const token = rand(), nm = $('name').value.trim().slice(0, 20);
  if (!nm) return say('اكتب اسمك أولًا');
  me = { seat, token };
  try { store.setItem(key, JSON.stringify(me)); } catch {}
  try {
    const r = await runTransaction(ref(db, `rooms/${roomId}/seats/${seat}`),
      cur => cur === null ? { name: nm, joinedAt: Date.now(), token } : undefined, { applyLocally: false });
    if (!r.committed) { me = null; try { store.removeItem(key); } catch {} say('المقعد مشغول، اختر غيره'); }
  } catch { say('تعذر الحجز. تأكد من رفع القواعد'); }
  render();
}

async function createRoom(mode) {
  const nm = $('name').value.trim().slice(0, 20);
  if (!nm) return say('اكتب اسمك أولًا');
  const id = rand(), token = rand();
  say('جاري إنشاء الروم…');
  try {
    store.setItem('domino_' + id, JSON.stringify({ seat: '1', token }));
    const r = await runTransaction(ref(db, `rooms/${id}/seats/1`),
      cur => cur === null ? { name: nm, joinedAt: Date.now(), token, mode } : undefined, { applyLocally: false });
    if (!r.committed) return say('حاول مرة أخرى');
    url.searchParams.set('g', id);
    location.href = url.href;
  } catch (e) { say('خطأ: ' + e.message); }
}

async function commit(fn) {
  if (busy) return;
  busy = true;
  const seen = room.game?.v || 0;
  try {
    const r = await runTransaction(ref(db, `rooms/${roomId}/game`), g => {
      if ((g?.v || 0) !== seen) return g === null ? null : undefined;
      return fn(g);
    }, { applyLocally: false });
    if (!r.committed) { say('لم تُقبل الحركة، حاول مرة أخرى'); sfx.err(); }
  } catch (e) { say('خطأ: ' + e.message); sfx.err(); }
  busy = false; sel = null; render();
}
const move = act => { const s = mySeat(); commit(g => {
  if (!g) return g;
  const out = apply(g, s, act);
  if (out) out.v++; // the rules require a new version on every write
  return out;
}); };

let toasted = 0, dragged = null, noClick = 0;

let prev = null;

function render() {
  const seats = room.seats || {}, g = room.game, s = mySeat();
  let h = '';
  $('copy').hidden = $('share').hidden = !seats['1'];
  if (!loaded) return;
  if (!seats['1']) {
    prev = null;
    const old = $('name')?.value || '';
    $('app').innerHTML = `<div class="panel"><p>${roomId ? 'هذا الروم غير موجود أو انحذف. أنشئ روم جديد.' : 'اكتب اسمك وأنشئ روم. تصير أنت اللاعب 1 (الأدمن).'}</p>
      <input id="name" maxlength="20" placeholder="اكتب اسمك" autocomplete="off"> ${choosing ? `<div class="row">${btn('روم زوجي (4 لاعبين)', 'data-act="duo"')}${btn('روم فردي (2 أو 3)', 'data-act="solo"')}</div>` : btn('أنشئ روم', 'data-act="create"')}</div>`;
    $('name').value = old;
    return;
  }
  const solo = seats['1'].mode === 'solo', order = solo ? ['1', '2', '3'] : SEATS;
  if (!s) {
    prev = null;
    const old = $('name')?.value || '';
    $('app').innerHTML = `<div class="panel"><p>اختر رقم مقعدك ${solo ? '(كل لاعب لوحده)' : '(1 و3 ضد 2 و4)'}</p><input id="name" maxlength="20" placeholder="اكتب اسمك" autocomplete="off">
      <div class="row">${order.map(n => btn(seats[n] ? `${n}: ${name(n)}` : `مقعد ${n}`, `data-join="${n}"`, seats[n])).join('')}</div></div>`;
    $('name').value = old;
    return;
  }
  const sc = g?.scores || { teamA: 0, teamB: 0 };
  if (s === '1') h += '<div class="row host">' + (g ? btn(askRestart ? 'اضغط مرة ثانية للتأكيد' : 'أعد الجيم من الصفر', 'data-act="restart"') : '') +
    btn(askDelete ? 'اضغط مرة ثانية للحذف' : 'احذف الروم', 'data-act="delete"') + '</div>';
  if (!g) {
    prev = null;
    const full = solo ? order.filter(n => seats[n]).length >= 2 : SEATS.every(n => seats[n]);
    h += `<div class="row">${order.map(n => `<span class="player">${n}. ${seats[n] ? name(n) : 'شاغر'}${n === s ? ' (أنت)' : ''}</span>`).join('')}</div>`;
    h += `<p class="meta">${solo ? 'فردي: 2 أو 3 لاعبين مع صاي للسحب' : 'زوجي: 4 لاعبين، 1 و3 ضد 2 و4'}</p>`;
    h += s === '1' && full ? btn('بدء اللعبة', 'data-act="start"') : `<p>${full ? 'بانتظار المضيف ليبدأ' : solo ? 'بانتظار لاعب ثاني على الأقل' : 'بانتظار اكتمال المقاعد الأربعة'}</p>`;
    $('app').innerHTML = h;
    return;
  }

  const players = solo ? g.players : SEATS;
  if (!players.includes(s)) { prev = null; $('app').innerHTML = h + '<p>الجيم بدأ بدونك، انتظر الأدمن يعيده.</p>'; return; }
  if (solo) h += `<div class="scores">${players.map(p => `<div class="score solo"><span>${name(p)}</span><b>${sc['p' + p]}</b></div>`).join('')}</div>
    <div class="meta">الهدف 151 · الجولة ${g.round} · الصاي المتبقي: ${(g.stock || []).length}</div>`;
  else h += `<div class="scores">
      <div class="score"><span>${name('1')} و${name('3')}</span><b>${sc.teamA}</b><div class="bar"><i style="width:${Math.min(100, sc.teamA / 151 * 100)}%"></i></div></div>
      <div class="score"><span>${name('2')} و${name('4')}</span><b>${sc.teamB}</b><div class="bar"><i style="width:${Math.min(100, sc.teamB / 151 * 100)}%"></i></div></div></div>
    <div class="meta">الهدف 151 · الجولة ${g.round}</div>`;

  const activeSeat = g.phase === 'over' ? null : g.phase === 'help' ? g.giver : g.turn;
  const around = (n, pos) => `<div class="seat ${pos} ${activeSeat === n ? 'turn' : ''}" data-seat="${n}"><span class="pname">${name(n)}</span><span class="pcount">${hand(g, n).length} قطعة</span>${pos === 'me' ? '' : `<div class="backs">${'<i class="back-tile"></i>'.repeat(hand(g, n).length)}</div>`}</div>`;
  const boardAt = h.length;
  const others = players.map((_, i) => players[(players.indexOf(s) + i) % players.length]).slice(1);
  const places = !solo ? ['right', 'top', 'left'] : others.length === 1 ? ['top'] : ['right', 'left'];
  h += `<div class="table">${others.map((n, i) => around(n, places[i])).join('')}${boardHTML(g)}${around(s, 'me')}</div><p class="note">${esc(g.note || '')}</p>`;
  const opening = g.phase === 'play' && !(g.board || []).length;
  const myTurn = g.phase === 'play' && (opening ? g.openers.includes(s) : g.turn === s);
  const helping = g.phase === 'help' && g.giver === s;
  const mine = hand(g, s);
  const usable = t => helping || (myTurn && sides(g, t).length > 0 && !(g.mustSix && !(t.a === 6 && t.b === 6)) && !(opening && g.must && keyOf(t.a, t.b) !== g.must));

  if (g.phase === 'over') {
    const L = g.last, table = h.slice(boardAt);
    h = h.slice(0, boardAt);
    const finished = g.status === 'finished';
    const winnerLabel = solo ? name(L.winner) : sc.teamA >= 151 ? `فريق ${name('1')} و${name('3')}` : `فريق ${name('2')} و${name('4')}`;
    const title = finished ? `🏆 فاز ${winnerLabel} باللعبة` : L.winner === '0' ? '🤝 تقفيل متعادل، لا نقاط' : `${L.locked ? '🔒 تقفيل: ' : '🎉 '}${name(L.winner)} فاز، +${L.points}${solo ? '' : ' لفريقه'}`;
    h += `<div class="panel"><h2>${title}</h2>
      ${players.map(n => `<div class="row endrow"><b>${name(n)} (${L.sums[n]})</b>${hand(g, n).map(t => tile(t.a, t.b)).join('')}</div>`).join('')}
      ${finished ? (s === '1' ? btn('لعبة جديدة', 'data-act="start"') : '<p>انتهت اللعبة. اللاعب 1 يقدر يعيدها.</p>') : s === '1' ? btn('الجولة التالية', 'data-act="start"') : '<p>بانتظار المضيف ليبدأ الجولة التالية</p>'}</div>` + table; // result first, table under it
  } else {
    const who = opening && g.openers.length > 1 ? g.openers.map(name).join(' أو ') : name(g.turn);
    const line = helping ? `${name(g.turn)} قعد: اختر قطعة وعبّرها له`
      : g.phase === 'help' ? `${name(g.giver)} يختار قطعة يعبّرها`
      : myTurn ? (opening && g.mustSix ? 'دورك: العب الدبل 6-6' : 'دورك')
      : 'الدور: ' + who;
    h += `<p class="turnbar ${myTurn || helping ? 'me' : ''}"><b>${line}</b></p>`;
    const sorted = mine.map((t, i) => ({ t, i })).sort((x, y) =>
      (y.t.a === y.t.b) - (x.t.a === x.t.b) || (y.t.a + y.t.b) - (x.t.a + x.t.b) || Math.max(y.t.a, y.t.b) - Math.max(x.t.a, x.t.b));
    h += `<div class="meta">قطعتك: ${mine.length} · مجموع نقطك: ${pips(mine)}</div>`;
    h += `<div class="row hand">${sorted.map(({ t, i }) => `<button class="pick ${sel === i ? 'sel' : ''} ${usable(t) ? 'playable' : ''}" data-i="${i}" aria-label="قطعة ${t.a}-${t.b}" ${usable(t) ? '' : 'disabled'}>${tile(t.a, t.b, true)}</button>`).join('')}</div>`;
    const stuck = solo && myTurn && !opening && !canPlay(g, s);
    if (stuck && (g.stock || []).length) h += btn('اسحب صاي', 'data-act="draw"');
    if (sel !== null && mine[sel]) {
      const ok = sides(g, mine[sel]);
      h += '<div class="row">';
      if (ok.length === 2) h += btn(`نزّل على طرف ${g.openEnds.left} (يسار)`, 'data-side="left"') + btn(`نزّل على طرف ${g.openEnds.right} (يمين)`, 'data-side="right"');
      else h += btn(ok.length ? 'نزّل القطعة' : 'عبّر هذه القطعة', `data-side="${ok[0] || 'none'}"`);
      h += '</div>';
    }
  }
  $('app').innerHTML = h;
  fit();
  animateNew(g);

  // sounds and vibration when the game state changes
  const boardLen = (g.board || []).length;
  const turnKey = `${g.round}|${g.status}|${g.phase}|${activeSeat || ''}`;
  if (prev) {
    if (g.phase === 'over' && !prev.over) sfx.win();
    else if (turnKey !== prev.key && (g.phase === 'play' || g.phase === 'help') && (myTurn || helping)) { sfx.turn(); buzz([70, 60, 70]); }
    if (boardLen > prev.boardLen) sfx.place();
  }
  prev = { key: turnKey, boardLen, over: g.phase === 'over', status: g.status };

  const blocked = g.turn === s && g.phase === 'help';
  const stuckStock = solo && g.phase === 'play' && g.turn === s && boardLen > 0 && !canPlay(g, s) && (g.stock || []).length > 0;
  const mark = g.round + ':' + boardLen;
  if ((blocked || stuckStock) && toasted !== mark) {
    toasted = mark;
    toast(stuckStock ? 'ما عندك لعبة، اسحب صاي' : 'اكعد مطي');
  }
}

function newGame() {
  if (room.seats?.['1']?.mode === 'solo') {
    const players = ['1', '2', '3'].filter(n => room.seats[n]);
    return players.length >= 2 ? dealSolo(players) : undefined;
  }
  return SEATS.every(n => room.seats?.[n]) ? deal(null) : undefined;
}

$('app').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || Date.now() < noClick) return;
  const d = b.dataset, g = room.game;
  if (d.join) join(d.join);
  else if (d.i !== undefined) { sel = Number(d.i); sfx.pick(); render(); }
  else if (d.side) move({ type: g.phase === 'help' ? 'help' : 'play', i: sel, side: d.side });
  else if (d.act === 'create') {
    if (!$('name').value.trim()) return say('اكتب اسمك أولًا');
    choosing = true; render();
  }
  else if (d.act === 'duo' || d.act === 'solo') createRoom(d.act);
  else if (d.act === 'delete') {
    if (mySeat() !== '1') return;
    if (!askDelete) { askDelete = true; askRestart = false; return render(); }
    askDelete = false;
    remove(ref(db, `rooms/${roomId}`)).then(() => say('انحذف الروم'), err => say('خطأ: ' + err.message));
  }
  else if (d.act === 'restart') {
    if (mySeat() !== '1') return;
    if (!askRestart) { askRestart = true; askDelete = false; return render(); }
    askRestart = false;
    commit(cur => cur ? { ...newGame(), v: cur.v + 1 } : cur);
  }
  else if (d.act === 'start') commit(cur => {
    if (mySeat() !== '1') return;
    if (cur && cur.status !== 'finished') {
      if (cur.phase !== 'over') return;
      return cur.mode === 'solo' ? dealSolo(cur.players, cur, cur.openers) : deal(cur, cur.openers);
    }
    const n = newGame();
    if (n) n.v = (cur?.v || 0) + 1;
    return n;
  });
  else if (d.act) move({ type: d.act });
});

$('app').addEventListener('pointerdown', e => {
  const el = e.target.closest('.pick');
  if (!el || el.disabled || busy || dragged) return;
  dragged = { el, i: Number(el.dataset.i), x: e.clientX, y: e.clientY, trail: [], ghost: null };
});
addEventListener('pointermove', e => {
  if (!dragged) return;
  if (!dragged.ghost) {
    if (Math.hypot(e.clientX - dragged.x, e.clientY - dragged.y) < 8) return;
    dragged.ghost = dragged.el.firstElementChild.cloneNode(true);
    dragged.ghost.classList.add('ghost');
    document.body.append(dragged.ghost);
    dragged.el.style.opacity = .2;
    document.body.classList.add('dragging');
  }
  dragged.ghost.style.left = e.clientX - 20 + 'px';
  dragged.ghost.style.top = e.clientY - 40 + 'px';
  dragged.trail = [...dragged.trail.slice(-4), { y: e.clientY, t: e.timeStamp }];
});
function endDrag(e) {
  const d = dragged;
  dragged = null;
  if (!d?.ghost) return;
  noClick = Date.now() + 300;
  const from = d.ghost.getBoundingClientRect();
  d.ghost.remove();
  document.body.classList.remove('dragging');
  d.el.style.opacity = '';
  const g = room.game, s = mySeat(), t = g && hand(g, s)[d.i];
  const first = d.trail[0];
  const thrown = first && e.timeStamp > first.t && (e.clientY - first.y) / (e.timeStamp - first.t) < -0.6;
  const board = document.querySelector('.board');
  if (e.type === 'pointercancel' || !t || !board || (!thrown && e.clientY > board.getBoundingClientRect().bottom + 30)) return;
  const ok = sides(g, t);
  let side = ok[0] || 'none';
  if (ok.length === 2) {
    const dist = n => { const r = document.querySelector(`[data-slot="${n}"]`).getBoundingClientRect(); return Math.hypot(e.clientX - r.x, e.clientY - r.y); };
    side = dist('left') < dist('right') ? 'left' : 'right';
  }
  setPending({ k: keyOf(t.a, t.b), left: from.left, top: from.top, thrown });
  sel = d.i;
  move({ type: g.phase === 'help' ? 'help' : 'play', i: d.i, side });
}
addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(render, 120); });

const roomUrl = () => {
  const u = new URL(location.href);
  u.searchParams.delete('test');
  return u.href;
};
$('copy').onclick = () => {
  const link = roomUrl();
  navigator.clipboard?.writeText(link).then(() => say('نُسخ الرابط'), () => say(link));
};
$('share').onclick = async () => {
  const link = roomUrl();
  try {
    if (navigator.share) await navigator.share({ title: 'دومينو الزوجي', text: 'تعال العب دومينو معي', url: link });
    else { await navigator.clipboard.writeText(link); say('نُسخ الرابط'); }
  } catch {}
};
if (!roomId) { say(''); render(); }
else onValue(ref(db, `rooms/${roomId}`), snap => {
  if (room.game?.v !== snap.val()?.game?.v) sel = null;
  room = snap.val() || {};
  loaded = true;
  if (!room.game) { resetAnim(); prev = null; }
  if ($('msg').textContent === 'جاري الاتصال…') say('');
  render();
}, () => { say('لا يمكن قراءة الغرفة. ارفع rules.json أولًا'); netEl.textContent = 'غير متصل'; netEl.className = 'pill off'; });
