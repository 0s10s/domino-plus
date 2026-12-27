// ===== LOGIC =====
const keyOf = (a, b) => Math.min(a, b) + '-' + Math.max(a, b);
const SEATS = ['1', '2', '3', '4'];
const next = s => String(Number(s) % 4 + 1);
const team = s => (s === '1' || s === '3') ? 'teamA' : 'teamB';
const hand = (g, s) => (g.hands && g.hands[s]) || [];
const pips = h => h.reduce((n, t) => n + t.a + t.b, 0);
function sides(g, t) {
  if (!g.board || !g.board.length) return ['right'];
  const { left, right } = g.openEnds, out = [];
  if (t.a === left || t.b === left) out.push('left');
  if (t.a === right || t.b === right) out.push('right');
  return out;
}
const canPlay = (g, s) => hand(g, s).some(t => sides(g, t).length);

function shuffledDeck() {
  const deck = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) deck.push({ a, b });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function deal(prev, openers) {
  const deck = shuffledDeck(), hands = {};
  SEATS.forEach((s, i) => hands[s] = deck.slice(i * 7, i * 7 + 7));
  const first = !openers;
  if (first) openers = [SEATS.find(s => hands[s].some(t => t.a === 6 && t.b === 6))];
  return { v: (prev?.v || 0) + 1, status: 'playing', phase: 'play', round: first ? 1 : prev.round + 1,
    scores: first ? { teamA: 0, teamB: 0 } : prev.scores, hands, board: [],
    turn: openers[0], openers, mustSix: first };
}

function place(g, seat, t, side) {
  const board = g.board || [];
  if (!board.length) {
    board.push({ left: t.a, right: t.b, bySeat: seat });
    g.first = keyOf(t.a, t.b);
  } else if (side === 'left') {
    const end = g.openEnds.left;
    board.unshift({ left: t.a === end ? t.b : t.a, right: end, bySeat: seat });
  } else {
    const end = g.openEnds.right;
    board.push({ left: end, right: t.a === end ? t.b : t.a, bySeat: seat });
  }
  g.board = board;
  g.openEnds = { left: board[0].left, right: board[board.length - 1].right };
}

// winner = null means a tie between the two teams
function endRound(g, winner, locked, locker) {
  const sums = {};
  SEATS.forEach(s => sums[s] = pips(hand(g, s)));
  let points = 0;
  if (winner) {
    const win = team(winner);
    points = SEATS.filter(s => team(s) !== win).reduce((n, s) => n + sums[s], 0);
    g.scores[win] += points;
    g.lastWinnerTeam = win;
  }
  // locked: the locker opens. Normal end: either player of the scoring team opens.
  // Tie: any seat may open.
  const openers = locked ? [locker] : winner ? SEATS.filter(s => team(s) === team(winner)) : SEATS.slice();
  g.last = { locked, winner: winner || '0', points, sums };
  g.openers = openers;
  g.turn = openers[0];
  g.phase = 'over';
  if (g.scores.teamA >= 151 || g.scores.teamB >= 151) g.status = 'finished';
}

// Checks for domino (out) or lock. Returns true if the round ended.
function checkEnd(g, lastPlayer, outSeat) {
  if (outSeat) { endRound(g, outSeat, false); return true; }
  if (SEATS.some(s => canPlay(g, s))) return false;
  const min = Math.min(...SEATS.map(s => pips(hand(g, s))));
  const low = SEATS.filter(s => pips(hand(g, s)) === min);
  const tie = new Set(low.map(team)).size > 1;
  endRound(g, tie ? null : low[0], true, lastPlayer);
  return true;
}

// If the player in turn is blocked, the player before him gives a tile right away.
function settle(g) {
  if (g.status === 'playing' && g.phase === 'play' && (g.board || []).length && !canPlay(g, g.turn)) {
    g.phase = 'help';
    g.giver = next(next(next(g.turn)));
    g.note = `المقعد ${g.turn} قعد`;
  }
  return g;
}

// ===== solo: 2 or 3 players, boneyard, draw =====
function dealSolo(players, prev, openers) {
  const deck = shuffledDeck(), hands = {}, scores = {};
  players.forEach(p => { hands[p] = deck.splice(0, 7); scores['p' + p] = 0; });
  let must = '';
  if (!openers) {
    // highest double opens; if nobody has a double, the heaviest tile
    const rank = t => (t.a === t.b ? 100 : 0) + t.a + t.b + Math.max(t.a, t.b) / 10;
    let best;
    players.forEach(p => hands[p].forEach(t => { if (!best || rank(t) > rank(best.t)) best = { p, t }; }));
    openers = [best.p];
    must = keyOf(best.t.a, best.t.b);
  }
  return { v: (prev?.v || 0) + 1, mode: 'solo', players, status: 'playing', phase: 'play',
    round: openers && prev ? prev.round + 1 : 1, scores: prev ? prev.scores : scores,
    hands, stock: deck, board: [], turn: openers[0], openers, must };
}

function endSolo(g, winner, locked, locker) {
  const sums = {};
  g.players.forEach(p => sums[p] = pips(hand(g, p)));
  let points = 0;
  if (winner) {
    points = g.players.filter(p => p !== winner).reduce((n, p) => n + sums[p], 0);
    g.scores['p' + winner] += points;
  }
  g.last = { locked, winner: winner || '0', points, sums };
  g.openers = [winner || locker || g.players[0]];
  g.turn = g.openers[0];
  g.phase = 'over';
  if (g.players.some(p => g.scores['p' + p] >= 151)) g.status = 'finished';
}

const lockedSolo = g => !(g.stock || []).length && !g.players.some(p => canPlay(g, p));
function lockSolo(g, locker) {
  const min = Math.min(...g.players.map(p => pips(hand(g, p))));
  const low = g.players.filter(p => pips(hand(g, p)) === min);
  endSolo(g, low.length > 1 ? null : low[0], true, locker || low[0] || g.players[0]);
}
// Next player; with an empty boneyard, players who cannot play are skipped.
function advance(g, from) {
  const after = p => g.players[(g.players.indexOf(p) + 1) % g.players.length];
  let p = after(from);
  while (!(g.stock || []).length && !canPlay(g, p)) p = after(p);
  g.turn = p;
}

function applySolo(g, seat, act) {
  if (g.status !== 'playing' || g.phase !== 'play' || g.turn !== seat) return;
  const opening = !(g.board || []).length, h = hand(g, seat), stock = g.stock || [];
  g.note = '';
  if (act.type === 'draw') {
    if (opening || canPlay(g, seat) || !stock.length) return;
    h.push(stock.pop());
    g.hands[seat] = h;
    g.stock = stock;
    g.note = `المقعد ${seat} سحب صاي`;
    if (lockedSolo(g)) lockSolo(g, g.lastBy || seat);
    else if (!stock.length && !canPlay(g, seat)) advance(g, seat);
    return g;
  }
  const t = h[act.i];
  if (act.type !== 'play' || !t || (opening && g.must && keyOf(t.a, t.b) !== g.must) || !sides(g, t).includes(act.side)) return;
  h.splice(act.i, 1);
  g.hands[seat] = h;
  place(g, seat, t, act.side);
  g.lastBy = seat;
  g.must = '';
  if (!h.length) endSolo(g, seat, false);
  else if (lockedSolo(g)) lockSolo(g, seat);
  else advance(g, seat);
  return g;
}

// Applies one action to g. Returns the new state, or undefined if illegal.
function apply(g, seat, act) {
  if (g.mode === 'solo') return applySolo(g, seat, act);
  if (g.status !== 'playing') return;
  const opening = g.phase === 'play' && !(g.board || []).length;
  if (g.phase === 'over') return;
  if (g.phase === 'help') {
    const passer = g.turn;
    if (seat !== g.giver || act.type !== 'help') return;
    const h = hand(g, seat), t = h[act.i];
    if (!t) return;
    const ok = sides(g, t);
    if (ok.length && !ok.includes(act.side)) return;
    h.splice(act.i, 1);
    g.hands[seat] = h;
    if (ok.length) {
      place(g, seat, t, act.side);
      g.lastBy = seat;
      g.note = `المقعد ${seat} نزّل صاي بدل المقعد ${passer}`;
      if (checkEnd(g, seat, h.length ? null : seat)) return g;
    } else {
      g.hands[passer] = [...hand(g, passer), t];
      g.note = `المقعد ${passer} استلم صاي من المقعد ${seat}`;
      if (!h.length) { endRound(g, seat, false); return g; }
    }
    g.phase = 'play';
    g.turn = next(passer);
    return settle(g);
  }
  if (!(opening ? g.openers.includes(seat) : g.turn === seat)) return;
  if (act.type !== 'play') return;
  const h = hand(g, seat), t = h[act.i];
  if (!t || (opening && g.mustSix && !(t.a === 6 && t.b === 6)) || !sides(g, t).includes(act.side)) return;
  h.splice(act.i, 1);
  g.hands[seat] = h;
  place(g, seat, t, act.side);
  g.lastBy = seat;
  g.note = '';
  g.mustSix = false;
  if (!checkEnd(g, seat, h.length ? null : seat)) g.turn = next(seat);
  return settle(g);
}
export { keyOf, SEATS, next, team, hand, pips, sides, canPlay, deal, dealSolo, endRound, endSolo, lockSolo, apply };
