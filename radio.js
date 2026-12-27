// ===== radio: the admin (seat 1) controls it, everyone listens =====
import { ref, set } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";

const STATIONS = [
  { name: 'سومر إف إم', url: 'https://l3.itworkscdn.net/itwaudio/9012/stream' },
  { name: 'الرشيد إف إم', url: 'https://streaming.shoutcast.com/alrasheed-fm' },
  { name: 'شفق راديو', url: 'https://radio.shafaq.com/radio' },
  { name: 'راديو شناشيل', url: 'https://stream-152.zeno.fm/a33ka0d94p8uv' },
  { name: 'المستقبل إف إم', url: 'https://edge.mixlr.com/channel/vnvcj' },
  { name: 'دار السلام', url: 'https://streams.radio.co/s0975ec186/listen' },
];

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function setupRadio({ db, get, say }) {
  const $ = id => document.getElementById(id);
  const audio = $('radioAudio');
  const icon = $('radio');
  const box = $('radioBox');
  const body = $('radioBody');
  let sig = '', blocked = false, vol = .7;
  try { vol = Number(localStorage.getItem('domino_rvol') ?? .7); } catch {}
  if (!Number.isFinite(vol)) vol = .7;
  audio.volume = vol;

  const saveVol = v => {
    vol = Math.max(0, Math.min(1, v));
    audio.volume = vol;
    try { localStorage.setItem('domino_rvol', String(vol)); } catch {}
  };

  function tryPlay() {
    let p;
    try { p = audio.play(); } catch { blocked = true; updateBox(); return; }
    if (!p) return;
    p.then(() => { blocked = false; updateBox(); }).catch(() => { blocked = true; updateBox(); });
  }

  function write(data) {
    const { roomId, room } = get();
    if (!roomId || !room?.seats?.['1']) return;
    const token = room.seats['1'].token;
    set(ref(db, `rooms/${roomId}/radio`), { ...data, at: Date.now(), token })
      .then(() => { if (data.playing) tryPlay(); })
      .catch(() => say('تعذر التحكم بالراديو. حدّث قواعد Firebase من ملف rules.json'));
  }

  function updateBox() {
    if (!box.open) return;
    const { room, roomId, s } = get();
    const r = room?.radio, admin = s === '1';
    let h = '';
    if (r && r.playing) {
      h += `<p class="onairline">🔴 شغال الآن: <b>${esc(r.title || 'بث')}</b></p>`;
      if (blocked) h += `<div class="row"><button data-r="unlock">شغّل صوت الراديو</button></div>`;
    } else if (r) h += '<p class="meta">الراديو متوقف</p>';
    if (!roomId) h += '<p class="meta">افتح روم أولًا حتى يشتغل الراديو.</p>';
    else if (!s) h += '<p class="meta">ادخل الروم حتى تسمع الراديو.</p>';
    h += `<div class="row volrow"><span class="meta">مستوى الصوت</span><input id="rvol" type="range" min="0" max="1" step="0.05" value="${vol}"></div>`;
    if (admin) {
      h += '<h3>محطات عراقية</h3><div class="stations">' +
        STATIONS.map(st => `<button data-r="st" data-url="${st.url}" data-name="${esc(st.name)}">${esc(st.name)}</button>`).join('') + '</div>';
      h += `<div class="row urlrow"><input id="rurl" dir="ltr" placeholder="أو الصق رابط أغنية mp3 / بث" maxlength="500"><button data-r="url">شغّل</button></div>`;
      if (r && r.playing) h += '<div class="row"><button data-r="stop">إيقاف الراديو</button></div>';
      h += '<p class="meta">أنت الأدمن: أي شيء تشغّله يسمعه كل اللاعبين.</p>';
    } else if (s) h += '<p class="meta">الأدمن (اللاعب 1) يتحكم بالراديو.</p>';
    body.innerHTML = h;
    const rv = $('rvol');
    if (rv) rv.oninput = e => saveVol(Number(e.target.value));
  }

  function update() {
    const { room, roomId } = get();
    icon.hidden = !roomId;
    const r = room?.radio;
    icon.classList.toggle('onair', !!r?.playing);
    icon.title = r?.playing ? 'الراديو شغال' : 'الراديو';
    const asig = r && r.playing ? 'p|' + r.url : 's';
    if (asig !== sig) {
      sig = asig;
      blocked = false;
      if (asig === 's') {
        audio.pause();
        audio.removeAttribute('src');
        audio.dataset.url = '';
        try { audio.load(); } catch {}
      } else {
        if (audio.dataset.url !== r.url) { audio.dataset.url = r.url; audio.src = r.url; }
        tryPlay();
      }
    }
    updateBox();
  }

  icon.onclick = () => {
    if (!$('radioBox')) return;
    if (!box.open) box.showModal();
    updateBox();
  };

  body.addEventListener('click', e => {
    const b = e.target.closest('button[data-r]');
    if (!b) return;
    const d = b.dataset;
    const { room } = get();
    if (d.r === 'unlock') tryPlay();
    else if (d.r === 'st') write({ url: d.url, title: d.name, playing: true });
    else if (d.r === 'url') {
      const inp = $('rurl'), u = inp?.value.trim() || '';
      if (!/^https?:\/\/\S+$/i.test(u)) return say('حط رابط صوتي يبدأ بـ https://');
      let title = 'رابط مخصص';
      try { title = decodeURIComponent(new URL(u).pathname.split('/').pop() || title).slice(0, 60) || title; } catch {}
      write({ url: u, title, playing: true });
    } else if (d.r === 'stop') {
      write({ url: room?.radio?.url || '', title: room?.radio?.title || '', playing: false });
    }
  });

  // a touch anywhere unlocks audio playback for this device
  document.addEventListener('pointerdown', () => {
    const { room } = get();
    if (room?.radio?.playing && audio.paused) tryPlay();
  }, true);

  return { update, updateBox };
}
