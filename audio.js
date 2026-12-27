// ===== real recorded domino sounds (CC0 samples) =====
const ls = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
let soundOn = ls.get('domino_sound', '1') !== '0';

const FILES = {
  place: 'sfx/place.mp3',
  pick: 'sfx/pick.mp3',
  draw: 'https://cdn.freesound.org/previews/705/705348_15297425-hq.mp3',
  win: 'https://cdn.freesound.org/previews/705/705349_15297425-hq.mp3',
};
const pools = {};
const nextIdx = {};
function play(name, vol = 1, rate = 1) {
  if (!soundOn) return;
  try {
    let pool = pools[name];
    if (!pool) {
      pool = pools[name] = Array.from({ length: 4 }, () => {
        const a = new Audio(FILES[name]);
        a.preload = 'auto';
        return a;
      });
      nextIdx[name] = 0;
    }
    const a = pool[nextIdx[name]++ % pool.length];
    a.volume = Math.max(0, Math.min(1, vol));
    a.playbackRate = rate;
    try { a.currentTime = 0; } catch {}
    a.play().catch(() => {});
  } catch {}
}

export const sfx = {
  place() { play('place', .9, .92 + Math.random() * .16); },
  pick() { play('pick', .55, .95 + Math.random() * .1); },
  draw() { play('draw', .7); },
  deal() { play('draw', .75, .95 + Math.random() * .1); },
  turn() { play('place', .35, 1.15); },
  win() { play('win', .85); },
  err() { play('place', .35, .55); },
};

export function initSound() {
  const btn = document.getElementById('sound');
  const sync = () => {
    btn.textContent = soundOn ? '🔊' : '🔇';
    btn.setAttribute('aria-pressed', String(soundOn));
  };
  sync();
  btn.onclick = () => {
    soundOn = !soundOn;
    ls.set('domino_sound', soundOn ? '1' : '0');
    sync();
    if (soundOn) sfx.pick();
  };
}

export const buzz = p => { try { navigator.vibrate?.(p); } catch {} };
