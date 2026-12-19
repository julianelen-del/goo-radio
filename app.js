const sb = window.supabase.createClient(
  window.GOO_CONFIG.SUPABASE_URL,
  window.GOO_CONFIG.SUPABASE_ANON_KEY
);

const DEFAULT_BUMPERS = {
  general: '/bumpers/sep-general.mp3',
  goo_invita: '/bumpers/sep-goo-invita.mp3',
  goo_ve: '/bumpers/sep-goo-ve.mp3',
  goo_escucha: '/bumpers/sep-goo-escucha.mp3',
  goo_lee: '/bumpers/sep-goo-lee.mp3',
  goo_mira: '/bumpers/sep-goo-mira.mp3',
  goo_come: '/bumpers/sep-goo-come.mp3',
  goo_libre: '/bumpers/sep-goo-libre.mp3',
  encerrados: '/bumpers/sep-encerrados.mp3',
  jackpot: '/bumpers/sep-jackpot.mp3'
};

const state = {
  isPlaying: false,
  hasStarted: false,
  includeSeparators: true,
  orderMode: 'random_music',
  musicSource: 'all_music',
  allSections: [],
  sections: [],
  activeSections: [],
  djs: [],
  tracks: [],
  contributions: [],
  expiredContribs: [],
  podcastEpisodes: [],
  pendingContribs: [],
  pendingDjs: [],
  pendingTracks: [],
  pendingSections: [],
  guestPickedSongs: [],
  truths: [
    "Goo no va a cambiar tu vida. Sólo va a sonar mientras hacés otras cosas.",
    "Si un episodio te aburre, saltalo. Nadie se ofende."
  ],
  truthIdx: 0,
  queue: [],
  history: [],
  currentIndex: 0
};

const audioEl = document.getElementById('gooAudio');
let ytPlayer = null;
let ytReady = false;
let pendingYtVideoId = null;
let progressTimer = null;
let ytStuckTimer = null;

function getLastSundayCutoffMs() {
  const arOffsetMs = -3 * 60 * 60 * 1000;
  const nowAr = new Date(Date.now() + arOffsetMs);
  const day = nowAr.getUTCDay();
  const sundayAr = new Date(Date.UTC(
    nowAr.getUTCFullYear(),
    nowAr.getUTCMonth(),
    nowAr.getUTCDate() - day,
    0, 0, 0, 0
  ));
  return sundayAr.getTime() - arOffsetMs;
}

// ====== VISUALIZADOR ANIMADO ======
let vizFrameId = null;
let vizPhase = 0;

function drawVisualizer(animate) {
  const canvas = document.getElementById('gooVisualizer');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width && (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height))) {
    canvas.width = Math.round(rect.width);
    canvas.height = Math.round(rect.height);
  }
  const ctx = canvas.getContext('2d');
  const W = canvas.width || 600;
  const H = canvas.height || 260;

  ctx.clearRect(0, 0, W, H);
  const item = state.queue[state.currentIndex] || {};
  const kind = item.kind || 'contrib';
  const sec = (item.sectionId || item.sectionName || '').toLowerCase();

  const reelY = H * 0.5;
  const leftX = W * 0.16;
  const rightX = W * 0.84;
  const radius = Math.min(W, H) * 0.16;

  [leftX, rightX].forEach((cx, idx) => {
    ctx.save();
    ctx.translate(cx, reelY);
    ctx.rotate(animate ? (idx === 0 ? vizPhase : vizPhase * 1.15) : 0.3);
    ctx.strokeStyle = 'rgba(244, 242, 236, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(214, 40, 40, 0.35)';
    for (let s = 0; s < 3; s++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.lineTo(0, radius - 4);
      ctx.stroke();
    }
    ctx.restore();
  });

  ctx.save();
  if (sec.includes('ve') || sec.includes('mira')) {
    const pulse = animate ? Math.sin(vizPhase * 2) * 8 : 0;
    ctx.strokeStyle = 'rgba(214, 40, 40, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(W * 0.24 - pulse, H * 0.16 - pulse * 0.5, W * 0.52 + pulse * 2, H * 0.68 + pulse);
  } else if (sec.includes('encerrados') || sec.includes('jackpot') || kind === 'podcast') {
    for (let r = 1; r <= 3; r++) {
      const rr = ((vizPhase * 28 + r * 36) % 110) + 20;
      ctx.strokeStyle = `rgba(214, 40, 40, ${Math.max(0, 0.32 - rr / 400)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(214, 40, 40, 0.55)';
  ctx.beginPath();
  for (let x = 0; x <= W; x += 6) {
    const amp = animate ? (Math.sin(vizPhase * 3 + x * 0.02) * 14 + Math.cos(vizPhase * 5 - x * 0.04) * 7) : 2;
    const y = H * 0.78 + amp;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244, 242, 236, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 6) {
    const amp = animate ? (Math.cos(vizPhase * 2.4 + x * 0.025) * 10) : 0;
    const y = H * 0.22 + amp;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  if (animate) {
    vizPhase += 0.035;
    vizFrameId = requestAnimationFrame(() => drawVisualizer(true));
  }
}

function startVisualizer() {
  cancelAnimationFrame(vizFrameId);
  drawVisualizer(true);
}

function stopVisualizer() {
  cancelAnimationFrame(vizFrameId);
  drawVisualizer(false);
}

function shuffleArr(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function initYtPlayer() {
  if (ytPlayer || !window.YT || !window.YT.Player) return;
  ytPlayer = new YT.Player('ytPlayer', {
    height: '100%',
    width: '100%',
    playerVars: {
      playsinline: 1,
      autoplay: 1,
      controls: 1,
      rel: 0,
      origin: window.location.origin
    },
    events: {
      onReady: () => {
        ytReady = true;
        if (pendingYtVideoId && state.isPlaying) {
          const vid = pendingYtVideoId;
          pendingYtVideoId = null;
          ytPlayer.loadVideoById(vid);
          ytPlayer.playVideo();
        }
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING) {
          clearTimeout(ytStuckTimer);
        }
        if (e.data === YT.PlayerState.ENDED) {
          clearTimeout(ytStuckTimer);
          nextTrack();
        }
      },
      onError: () => {
        clearTimeout(ytStuckTimer);
        showToast('Video bloqueado por YouTube, saltando al siguiente...');
        nextTrack();
      }
    }
  });
}

window.onYouTubeIframeAPIReady = initYtPlayer;
if (window.YT && window.YT.Player) initYtPlayer();

function esc(str = '') {
  return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function extractYoutubeId(url = '') {
  const m = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

function formatSec(s) {
  const m = Math.floor((s || 0) / 60);
  const sec = Math.floor((s || 0) % 60);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

async function initData() {
  const [secRes, djRes, trkRes, conRes, truRes, podRes] = await Promise.all([
    sb.from('sections').select('*').eq('is_active', true).order('sort_order'),
    sb.from('djs').select('*').eq('is_approved', true).order('created_at', { ascending: true }),
    sb.from('tracks').select('*').eq('is_approved', true).order('created_at', { ascending: false }),
    sb.from('contributions').select('*').eq('status', 'approved').order('created_at', { ascending: false }),
    sb.from('truths').select('*').eq('is_approved', true),
    fetch('/api/podcasts').then(r => r.json()).catch(() => ({ episodes: [] }))
  ]);

  state.allSections = secRes.data || [];
  state.sections = state.allSections.filter(s => s.id !== 'goo_invita');
  if (!state.activeSections.length) state.activeSections = state.sections.map(s => s.id);
  state.djs = djRes.data || [];
  state.tracks = trkRes.data || [];

  const cutoffMs = getLastSundayCutoffMs();
  const allApprovedContribs = conRes.data || [];
  state.contributions = allApprovedContribs.filter(c => new Date(c.created_at).getTime() >= cutoffMs);
  state.expiredContribs = allApprovedContribs.filter(c => new Date(c.created_at).getTime() < cutoffMs);

  state.podcastEpisodes = podRes.episodes || [];
  if (truRes.data && truRes.data.length) state.truths = truRes.data.map(t => t.text);

  renderSelectors();
  renderAdminLists();
  buildQueue();
  await checkAdminSession();
}

function getSepUrl(sectionId) {
  const found = state.allSections.find(s => s.id === sectionId);
  if (found && found.separator_url) return found.separator_url;
  if (DEFAULT_BUMPERS[sectionId]) return DEFAULT_BUMPERS[sectionId];
  return DEFAULT_BUMPERS.general;
}

function buildQueue() {
  let songs = state.tracks.filter(t => {
    if (state.musicSource === 'none') return false;
    if (state.musicSource === 'all_music') return true;
    if (state.musicSource === 'collective') return t.is_collective;
    return t.dj_id === state.musicSource;
  });

  let prioritySongs = [];
  let regularSongs = [];
  songs.forEach(t => {
    const dj = state.djs.find(d => d.id === t.dj_id);
    if (t.is_collective || (dj && dj.role === 'guest')) prioritySongs.push(t);
    else regularSongs.push(t);
  });

  let contribs = state.contributions.filter(c => state.activeSections.includes(c.section_id));
  let pods = state.podcastEpisodes.filter(p => state.activeSections.includes(p.section_id));

  if (state.orderMode === 'random_music') {
    prioritySongs = shuffleArr(prioritySongs);
    regularSongs = shuffleArr(regularSongs);
    contribs = shuffleArr(contribs);
  } else if (state.orderMode === 'all_random') {
    prioritySongs = shuffleArr(prioritySongs);
    regularSongs = shuffleArr(regularSongs);
    contribs = shuffleArr(contribs);
    pods = shuffleArr(pods);
  }

  const orderedSongs = [...prioritySongs, ...regularSongs];

  const spokenPool = [];
  contribs.forEach(c => {
    const sec = state.sections.find(s => s.id === c.section_id) || { name: 'Goo' };
    spokenPool.push({
      kind: 'contrib',
      sectionId: c.section_id,
      sectionName: sec.name,
      title: c.title,
      audio_url: c.audio_url,
      duration: c.duration_sec,
      djName: c.author_name,
      author: `Enviado por: ${c.author_name}`,
      sepUrl: getSepUrl(c.section_id),
      sepLabel: sec.name
    });
  });

  pods.forEach(p => {
    spokenPool.push({
      kind: 'podcast',
      sectionId: p.section_id,
      sectionName: p.sectionName,
      title: p.title,
      audio_url: p.audio_url,
      duration: p.duration,
      djName: p.sectionName,
      author: p.sectionName,
      sepUrl: getSepUrl(p.section_id),
      sepLabel: p.sectionName
    });
  });

  const wheel = [];
  let songCursor = 0;
  let spokenCursor = 0;
  const totalCycles = Math.max(Math.ceil(orderedSongs.length / 4), spokenPool.length, 1);
  const cappedCycles = Math.min(totalCycles, 45);

  for (let cycle = 0; cycle < cappedCycles; cycle++) {
    if (orderedSongs.length) {
      const songsInBlock = Math.min(orderedSongs.length, cycle % 2 === 0 ? 4 : 5);
      let prevWasGuest = null;

      for (let j = 0; j < songsInBlock; j++) {
        const s = orderedSongs[songCursor % orderedSongs.length];
        songCursor++;
        const dj = state.djs.find(d => d.id === s.dj_id);
        const isGuest = s.is_collective || (dj && dj.role === 'guest');
        const djLabel = s.is_collective
          ? 'Selección Colectiva (Invitado)'
          : (dj ? (dj.role === 'guest' ? `${dj.name} (DJ Invitado)` : dj.name) : 'GOO');

        const sepAudio = isGuest ? getSepUrl('goo_invita') : getSepUrl('general');
        if (state.includeSeparators && sepAudio && (j === 0 || (isGuest !== prevWasGuest && isGuest))) {
          wheel.push({
            kind: 'separator',
            sectionId: isGuest ? 'goo_invita' : 'general',
            sectionName: isGuest ? 'Goo Invita' : 'Goo Radio',
            title: isGuest ? `Goo Invita: Te escuchamos (${djLabel})` : 'Goo Radio: sonidos para tapar pensamientos',
            djName: djLabel,
            duration: 5,
            audio_url: sepAudio
          });
        }
        prevWasGuest = isGuest;

        wheel.push({
          kind: 'music',
          sectionId: 'musica',
          sectionName: isGuest ? 'Goo Invita' : 'Música Goo',
          title: s.title,
          youtube_id: s.youtube_id,
          duration: 200,
          djName: djLabel,
          author: `Programado por: ${djLabel}`
        });
      }
    }

    if (spokenPool.length) {
      const sp = spokenPool[spokenCursor % spokenPool.length];
      spokenCursor++;
      if (state.includeSeparators && sp.sepUrl) {
        wheel.push({
          kind: 'separator',
          sectionId: sp.sectionId,
          sectionName: sp.sectionName,
          title: `Separador · ${sp.sepLabel}`,
          djName: sp.djName,
          duration: 5,
          audio_url: sp.sepUrl
        });
      }
      wheel.push(sp);
    }
  }

  state.queue = wheel;
  if (state.currentIndex >= wheel.length) state.currentIndex = 0;
  updateCustomizeSummary();
  renderHistoryPanel();
  updateDisplayOnly();
}

function updateCustomizeSummary() {
  const secTxt = state.activeSections.length === state.sections.length ? 'TODO ACTIVO' : `${state.activeSections.length} SECCIONES`;
  const ordTxt = state.orderMode === 'sequential' ? 'EN ORDEN' : (state.orderMode === 'all_random' ? 'TODO AL AZAR' : 'MÚSICA AL AZAR');
  document.getElementById('customizeSummary').textContent = `SINTONÍA: ${secTxt} · ${ordTxt}`;
}

function updateDisplayOnly() {
  const item = state.queue[state.currentIndex];
  if (!item) return;

  if (state.hasStarted) {
    document.getElementById('screenSectionBadge').textContent = item.sectionName;
    document.getElementById('screenTitle').textContent = item.title;
    document.getElementById('screenSubtitle').textContent = item.author || 'GOO';
    document.getElementById('timeTotal').textContent = formatSec(item.duration);
    document.getElementById('playerBlockLabel').textContent = `AL AIRE · ${item.sectionName.toUpperCase()}`;

    const labelPrefix = item.kind === 'contrib'
      ? 'ENVÍA ESTE AUDIO:'
      : (item.kind === 'podcast' ? 'PODCAST:' : 'PROGRAMADO POR:');
    document.getElementById('djCreditLabel').textContent = labelPrefix;
    document.getElementById('djCreditName').textContent = item.djName || item.author || 'GOO';
    document.getElementById('djCreditSection').textContent = item.sectionName.toUpperCase();

    const kindLabels = {
      music: 'MÚSICA YOUTUBE',
      podcast: 'PODCAST',
      contrib: 'APORTE INVITADO',
      separator: 'SEPARADOR RADIO'
    };
    document.getElementById('trackKindInfo').textContent = kindLabels[item.kind] || 'AL AIRE';
    document.getElementById('skipBtn').textContent = item.kind === 'podcast' ? 'Saltar episodio ▶|' : 'Siguiente / Saltar ▶|';
  }
  renderHistoryPanel();
}

function renderHistoryPanel() {
  const list = document.getElementById('queueList');
  list.innerHTML = '';

  if (!state.hasStarted) {
    document.getElementById('queueCount').textContent = 'SIN SPOILERS';
    list.innerHTML = `<li class="queue-item" style="cursor:default; opacity:0.75;">Sintonizá Goo para empezar. Acá va a ir apareciendo lo que suena y lo que ya pasó, manteniendo la sorpresa.</li>`;
    return;
  }

  const current = state.queue[state.currentIndex];
  document.getElementById('queueCount').textContent = `${state.history.length} RECIENTES`;

  if (current) {
    const liNow = document.createElement('li');
    liNow.className = 'queue-item current';
    liNow.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">▶ AHORA · ${esc(current.title)} <small>(${esc(current.djName || current.sectionName)})</small></span><span>${formatSec(current.duration)}</span>`;
    list.appendChild(liNow);
  }

  if (!state.history.length) {
    const liEmpty = document.createElement('li');
    liEmpty.className = 'queue-item';
    liEmpty.style.opacity = '0.7';
    liEmpty.textContent = 'Todavía no terminó ningún bloque anterior.';
    list.appendChild(liEmpty);
    return;
  }

  state.history.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'queue-item';
    li.title = 'Clic para volver a escuchar';
    li.onclick = () => {
      const idx = state.queue.findIndex(q => q.title === item.title && q.sectionName === item.sectionName);
      if (idx >= 0) {
        state.currentIndex = idx;
        if (!state.isPlaying) togglePlay();
        else playCurrent();
      }
    };
    li.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">YA SONÓ · ${esc(item.title)} <small style="opacity:0.7;">(${esc(item.djName || item.sectionName)})</small></span><span>${formatSec(item.duration)}</span>`;
    list.appendChild(li);
  });
}

function recordCurrentToHistory() {
  const cur = state.queue[state.currentIndex];
  if (!cur || cur.kind === 'separator') return;
  const first = state.history[0];
  if (first && first.title === cur.title && first.sectionName === cur.sectionName) return;
  state.history.unshift(cur);
  if (state.history.length > 30) state.history.pop();
}

function playCurrent() {
  const item = state.queue[state.currentIndex];
  if (!item) return;
  state.hasStarted = true;
  updateDisplayOnly();

  clearInterval(progressTimer);
  clearTimeout(ytStuckTimer);
  document.getElementById('timeElapsed').textContent = '00:00';
  document.getElementById('progressFill').style.width = '0%';

  if (item.kind === 'music' && item.youtube_id) {
    audioEl.pause();
    stopVisualizer();
    document.getElementById('ytPlayerContainer').classList.add('visible');

    if (!ytReady) {
      pendingYtVideoId = item.youtube_id;
      initYtPlayer();
    } else {
      ytPlayer.loadVideoById(item.youtube_id);
      ytPlayer.playVideo();
    }

    ytStuckTimer = setTimeout(() => {
      if (!state.isPlaying || !ytReady || !ytPlayer.getPlayerState) return;
      const st = ytPlayer.getPlayerState();
      if (st === -1 || st === 5) {
        ytPlayer.playVideo();
        ytStuckTimer = setTimeout(() => {
          if (!state.isPlaying || !ytReady) return;
          const st2 = ytPlayer.getPlayerState();
          if (st2 === -1 || st2 === 5) {
            showToast('Este video no arrancó automático, pasando al siguiente...');
            nextTrack();
          }
        }, 3000);
      }
    }, 4500);

    progressTimer = setInterval(() => {
      if (ytReady && ytPlayer.getCurrentTime && ytPlayer.getDuration) {
        const cur = ytPlayer.getCurrentTime() || 0;
        const dur = ytPlayer.getDuration() || item.duration;
        document.getElementById('timeElapsed').textContent = formatSec(cur);
        document.getElementById('timeTotal').textContent = formatSec(dur);
        document.getElementById('progressFill').style.width = `${(cur / Math.max(1, dur)) * 100}%`;
      }
    }, 500);
    return;
  }

  if (ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
  document.getElementById('ytPlayerContainer').classList.remove('visible');
  startVisualizer();

  if (item.audio_url) {
    audioEl.src = item.audio_url;
    audioEl.onended = () => nextTrack();
    audioEl.onerror = () => {
      if (state.isPlaying) nextTrack();
    };
    audioEl.play().catch(() => showToast('Tocá Escuchar Goo para iniciar el audio.'));
    progressTimer = setInterval(() => {
      const cur = audioEl.currentTime || 0;
      const dur = audioEl.duration || item.duration;
      document.getElementById('timeElapsed').textContent = formatSec(cur);
      document.getElementById('timeTotal').textContent = formatSec(dur);
      document.getElementById('progressFill').style.width = `${(cur / Math.max(1, dur)) * 100}%`;
    }, 400);
  } else {
    nextTrack();
  }
}

function togglePlay() {
  state.isPlaying = !state.isPlaying;
  const btn = document.getElementById('playPauseBtn');
  const screen = document.getElementById('monitorScreen');
  if (state.isPlaying) {
    btn.textContent = '❚❚ Pausar Goo';
    screen.classList.remove('paused');
    document.getElementById('onAirStatus').textContent = 'AL AIRE';
    document.getElementById('screenSerial').textContent = 'GOO // AL AIRE';
    playCurrent();
  } else {
    btn.textContent = '▶ Escuchar Goo';
    screen.classList.add('paused');
    document.getElementById('onAirStatus').textContent = 'EN PAUSA';
    document.getElementById('screenSerial').textContent = 'GOO // EN PAUSA';
    audioEl.pause();
    if (ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
    clearInterval(progressTimer);
    clearTimeout(ytStuckTimer);
    stopVisualizer();
  }
}

function nextTrack() {
  if (!state.queue.length) return;
  if (state.hasStarted) recordCurrentToHistory();
  state.currentIndex = (state.currentIndex + 1) % state.queue.length;
  if (state.isPlaying) playCurrent();
  else updateDisplayOnly();
}

function prevTrack() {
  if (!state.queue.length) return;
  if (state.history.length) {
    const prev = state.history.shift();
    const idx = state.queue.findIndex(q => q.title === prev.title && q.sectionName === prev.sectionName);
    state.currentIndex = idx >= 0 ? idx : (state.currentIndex - 1 + state.queue.length) % state.queue.length;
  } else {
    state.currentIndex = (state.currentIndex - 1 + state.queue.length) % state.queue.length;
  }
  if (state.isPlaying) playCurrent();
  else updateDisplayOnly();
}

function seekAudio(e) {
  const item = state.queue[state.currentIndex];
  if (!item) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  if (item.kind === 'music' && ytReady && ytPlayer.getDuration) {
    ytPlayer.seekTo(ratio * ytPlayer.getDuration(), true);
  } else if (audioEl.duration) {
    audioEl.currentTime = ratio * audioEl.duration;
  }
}

function renderSelectors() {
  const wrap = document.getElementById('liveSectionFilters');
  wrap.innerHTML = '';
  state.sections.forEach(sec => {
    const checked = state.activeSections.includes(sec.id);
    const lbl = document.createElement('label');
    lbl.className = `pill-check ${checked ? 'checked' : ''}`;
    lbl.innerHTML = `<input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleSection('${esc(sec.id)}', this.checked)"> ${esc(sec.name)}`;
    wrap.appendChild(lbl);
  });

  const invSec = document.getElementById('invSection');
  if (invSec) {
    invSec.innerHTML = '';
    state.sections.filter(s => s.id !== 'encerrados' && s.id !== 'jackpot').forEach(sec => {
      invSec.innerHTML += `<option value="${esc(sec.id)}">${esc(sec.name)} (${esc(sec.description || '')})</option>`;
    });
  }

  const sel = document.getElementById('liveMusicSelect');
  sel.innerHTML = `<option value="all_music">Mix completo</option>`;
  state.djs.forEach(dj => {
    sel.innerHTML += `<option value="${dj.id}">${dj.role === 'guest' ? 'Goo invita: ' : 'DJ: '}${esc(dj.name)}</option>`;
  });
  sel.innerHTML += `<option value="collective">Colectiva (oyentes)</option><option value="none">Sin música</option>`;
  sel.value = state.musicSource;

  document.getElementById('liveOrderSelect').value = state.orderMode;

  const trackDjSel = document.getElementById('newTrackDj');
  if (trackDjSel) {
    const prev = trackDjSel.value;
    trackDjSel.innerHTML = `<option value="collective">Pool Colectivo (Oyentes)</option>`;
    state.djs.forEach(dj => { trackDjSel.innerHTML += `<option value="${dj.id}">${esc(dj.name)}</option>`; });
    if (prev) trackDjSel.value = prev;
  }

  const filterSel = document.getElementById('adminTrackFilterDj');
  if (filterSel) {
    const prevF = filterSel.value;
    filterSel.innerHTML = `<option value="all">Todos los DJs</option><option value="collective">Colectiva</option>`;
    state.djs.forEach(dj => { filterSel.innerHTML += `<option value="${dj.id}">${esc(dj.name)}</option>`; });
    if (prevF) filterSel.value = prevF;
  }
}

function toggleSection(id, on) {
  state.activeSections = on ? [...new Set([...state.activeSections, id])] : state.activeSections.filter(s => s !== id);
  renderSelectors(); buildQueue();
}
function changeLiveMusic(v) { state.musicSource = v; buildQueue(); }
function changeLiveOrder(v) { state.orderMode = v; buildQueue(); }
function toggleSeparatorsOpt(on) { state.includeSeparators = on; buildQueue(); }
function toggleCustomizePanel() { document.getElementById('customizePanel').classList.toggle('open'); }

function nextManifesto() {
  state.truthIdx = (state.truthIdx + 1) % state.truths.length;
  document.getElementById('manifestoText').textContent = state.truths[state.truthIdx];
}
function switchView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${id}`).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === id));
  if (id === 'admin') checkAdminSession();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ====== GOO INVITA: AUDIO ======
let invAudioMode = 'record';
let invMediaRecorder = null;
let invChunks = [];
let invRecInterval = null;
let invRecSeconds = 0;
let invIsRecording = false;
let invReadyBlob = null;
let invReadyDuration = 0;

function setInviteAudioMode(mode) {
  invAudioMode = mode;
  document.getElementById('invRecBox').style.display = mode === 'record' ? 'block' : 'none';
  document.getElementById('invUpBox').style.display = mode === 'upload' ? 'block' : 'none';
  document.getElementById('invTabRec').classList.toggle('btn-ink', mode === 'record');
  document.getElementById('invTabUp').classList.toggle('btn-ink', mode === 'upload');
}

async function toggleInviteRecording() {
  const btn = document.getElementById('invRecBtn');
  const status = document.getElementById('invRecStatus');
  const preview = document.getElementById('invRecPreview');

  if (!invIsRecording) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '');
      invMediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      invChunks = [];
      invReadyBlob = null;
      invRecSeconds = 0;
      preview.style.display = 'none';

      invMediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) invChunks.push(e.data); };
      invMediaRecorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const cleanType = (invMediaRecorder.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(invChunks, { type: cleanType.startsWith('audio/') ? cleanType : 'audio/webm' });
        if (invRecSeconds < 15) {
          invReadyBlob = null;
          status.textContent = `Duró ${invRecSeconds}s. Necesita mínimo 15 segundos. Volvé a grabar.`;
        } else {
          invReadyBlob = blob;
          invReadyDuration = invRecSeconds;
          preview.src = URL.createObjectURL(blob);
          preview.style.display = 'block';
          status.textContent = `¡Grabado (${formatSec(invRecSeconds)})! Escuchalo abajo y tocá Enviar.`;
        }
      };

      invMediaRecorder.start();
      invIsRecording = true;
      btn.textContent = '■ Detener grabación';
      status.textContent = 'Grabando... decí tu nombre al principio (mín 15s, máx 3m).';
      clearInterval(invRecInterval);
      invRecInterval = setInterval(() => {
        invRecSeconds++;
        document.getElementById('invRecTimer').textContent = formatSec(invRecSeconds);
        if (invRecSeconds >= 180) {
          toggleInviteRecording();
          showToast('Llegaste al máximo de 3 minutos.');
        }
      }, 1000);
    } catch (err) {
      status.textContent = 'No se pudo abrir el micrófono. Podés usar "Subir archivo de audio" arriba.';
    }
  } else {
    invIsRecording = false;
    clearInterval(invRecInterval);
    btn.textContent = '● Grabar de nuevo';
    if (invMediaRecorder && invMediaRecorder.state !== 'inactive') invMediaRecorder.stop();
  }
}

function handleInviteFile(input) {
  const file = input.files[0];
  const status = document.getElementById('invUpStatus');
  invReadyBlob = null;
  if (!file) return;

  const tempAudio = document.createElement('audio');
  tempAudio.src = URL.createObjectURL(file);
  tempAudio.onloadedmetadata = () => {
    const dur = Math.round(tempAudio.duration);
    if (dur < 15 || dur > 180) {
      status.textContent = `Este archivo dura ${formatSec(dur)}. Debe durar entre 00:15 y 03:00.`;
    } else {
      invReadyBlob = file;
      invReadyDuration = dur;
      status.textContent = `Archivo "${file.name}" listo (${formatSec(dur)}).`;
    }
  };
}

async function submitGuestAudio() {
  const author_name = document.getElementById('invAuthor').value.trim();
  const section_id = document.getElementById('invSection').value;
  const title = document.getElementById('invTitle').value.trim();
  const banner = document.getElementById('invAudioDoneBanner');
  const btn = document.getElementById('invSubmitAudioBtn');

  if (!author_name || !title) return showToast('Completá tu nombre y el título del aporte.');
  if (!invReadyBlob || invReadyDuration < 15 || invReadyDuration > 180) {
    return showToast('Grabá o subí un audio válido de 15 segundos a 3 minutos.');
  }

  btn.disabled = true;
  btn.textContent = 'Subiendo audio...';

  try {
    const cleanMime = ((invReadyBlob.type || 'audio/webm').split(';')[0]).trim();
    const ext = cleanMime.includes('mp4') ? 'm4a' : (cleanMime.includes('mpeg') ? 'mp3' : 'webm');
    const filePath = `aportes/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    const { error: upErr } = await sb.storage.from('goo-audios').upload(filePath, invReadyBlob, {
      contentType: cleanMime.startsWith('audio/') ? cleanMime : 'audio/webm'
    });
    if (upErr) throw upErr;

    const { data: pubData } = sb.storage.from('goo-audios').getPublicUrl(filePath);
    const { error: dbErr } = await sb.from('contributions').insert({
      section_id,
      title,
      author_name,
      audio_url: pubData.publicUrl,
      duration_sec: invReadyDuration,
      source_type: invAudioMode === 'upload' ? 'web_upload' : 'web_record',
      intro_type: 'self',
      side: 'A',
      status: 'pending'
    });
    if (dbErr) throw dbErr;

    invReadyBlob = null;
    invReadyDuration = 0;
    document.getElementById('invTitle').value = '';
    document.getElementById('invRecTimer').textContent = '00:00';
    document.getElementById('invRecPreview').style.display = 'none';
    document.getElementById('invRecStatus').textContent = 'Audio enviado.';
    banner.textContent = '✓ ¡RECIBIDO! Tu audio quedó guardado y saldrá al aire cuando GOO le dé el OK.';
    banner.classList.add('show');
    showToast('¡Audio enviado a GOO!');
  } catch (e) {
    showToast('Error al subir: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enviar audio a GOO ▶';
  }
}

// ====== GOO INVITA: DJ INVITADO ======
async function searchGuestSongs() {
  const q = document.getElementById('guestSongQuery').value.trim();
  const box = document.getElementById('guestSearchResults');
  if (!q) return showToast('Escribí artista y canción.');
  box.innerHTML = '<div class="mono" style="font-size:11px; padding:6px;">Buscando en YouTube...</div>';

  try {
    const r = await fetch(`/api/yt-search?q=${encodeURIComponent(q)}`);
    const data = await r.json();
    if (!data.results || !data.results.length) {
      box.innerHTML = '<div class="mono" style="font-size:11px;">No encontramos resultados. Probá pegar el link directo abajo.</div>';
      return;
    }
    box.innerHTML = '';
    data.results.slice(0, 4).forEach(it => {
      const div = document.createElement('div');
      div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px; border:var(--border-thin); margin-bottom:5px; font-family:var(--font-mono); font-size:11px;';
      div.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.title)}</span><button class="btn btn-primary btn-sm">+ Elegir</button>`;
      div.querySelector('button').onclick = () => addGuestPickedSong(it.title, it.videoId);
      box.appendChild(div);
    });
  } catch (e) {
    box.innerHTML = '<div class="mono" style="font-size:11px;">Error al buscar.</div>';
  }
}

function addGuestPickedSong(title, videoId) {
  if (state.guestPickedSongs.length >= 5) return showToast('Máximo 5 canciones como DJ invitado.');
  state.guestPickedSongs.push({ title, videoId });
  document.getElementById('guestSongQuery').value = '';
  document.getElementById('guestSearchResults').innerHTML = '';
  renderGuestPicked();
}

function addGuestManualSong() {
  const title = document.getElementById('guestManualTitle').value.trim();
  const url = document.getElementById('guestManualUrl').value.trim();
  const vid = extractYoutubeId(url);
  if (!title || !vid) return showToast('Poné título y un link válido de YouTube.');
  addGuestPickedSong(title, vid);
  document.getElementById('guestManualTitle').value = '';
  document.getElementById('guestManualUrl').value = '';
}

function removeGuestSong(idx) {
  state.guestPickedSongs.splice(idx, 1);
  renderGuestPicked();
}

function renderGuestPicked() {
  const list = document.getElementById('guestPickedList');
  document.getElementById('guestSongCountBadge').textContent = `${state.guestPickedSongs.length} / 5`;
  list.innerHTML = state.guestPickedSongs.length ? '' : '<li class="queue-item" style="opacity:0.65;">Todavía no sumaste canciones.</li>';
  state.guestPickedSongs.forEach((s, idx) => {
    const li = document.createElement('li');
    li.className = 'queue-item';
    li.innerHTML = `<span>${idx + 1}. ${esc(s.title)}</span><button class="btn btn-sm" onclick="removeGuestSong(${idx})">✕</button>`;
    list.appendChild(li);
  });
}

async function submitGuestDj() {
  const name = document.getElementById('guestDjName').value.trim();
  const bio = document.getElementById('guestDjBio').value.trim();
  const banner = document.getElementById('invDjDoneBanner');
  if (!name) return showToast('Poné tu nombre de DJ invitado.');
  if (!state.guestPickedSongs.length) return showToast('Sumá al menos 1 canción (hasta 5).');

  try {
    const djId = crypto.randomUUID();
    const { error: djErr } = await sb.from('djs').insert({
      id: djId,
      name,
      bio,
      role: 'guest',
      intro_text: bio || `Selección especial de ${name}`,
      is_approved: false
    });
    if (djErr) throw djErr;

    const rows = state.guestPickedSongs.map(s => ({
      title: s.title,
      youtube_url: `https://www.youtube.com/watch?v=${s.videoId}`,
      youtube_id: s.videoId,
      dj_id: djId,
      is_collective: false,
      side: 'A',
      is_approved: false
    }));
    const { error: trkErr } = await sb.from('tracks').insert(rows);
    if (trkErr) throw trkErr;

    state.guestPickedSongs = [];
    document.getElementById('guestDjName').value = '';
    document.getElementById('guestDjBio').value = '';
    renderGuestPicked();
    banner.textContent = `✓ ¡RECIBIDO! Tu bloque "${name}" con ${rows.length} canciones saldrá al aire cuando GOO le dé el OK.`;
    banner.classList.add('show');
    showToast('¡Selección de DJ enviada a GOO!');
  } catch (e) {
    showToast('Error al enviar: ' + e.message);
  }
}

// ====== PROPONER NUEVA SECCIÓN ======
async function submitSectionProposal() {
  const name = document.getElementById('propSecName').value.trim();
  const description = document.getElementById('propSecDesc').value.trim();
  const banner = document.getElementById('propSecBanner');
  if (!name) return showToast('Escribí un nombre para la sección.');

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '_' + Math.floor(Math.random() * 1000);
  const { error } = await sb.from('sections').insert({
    id: slug,
    name,
    description: description || 'Sección propuesta por la comunidad',
    is_active: false,
    sort_order: 99
  });
  if (error) return showToast('Error: ' + error.message);

  document.getElementById('propSecName').value = '';
  document.getElementById('propSecDesc').value = '';
  banner.textContent = `✓ ¡RECIBIDO! Tu propuesta "${name}" se sumará cuando GOO le dé el OK.`;
  banner.classList.add('show');
  showToast('Propuesta de sección enviada.');
}

// ====== ADMIN & MODERACIÓN ======
function showAdminBanner(msg) {
  const el = document.getElementById('adminBannerMsg');
  el.textContent = msg;
  el.classList.add('show');
}

async function checkAdminSession() {
  const { data } = await sb.auth.getSession();
  const logged = !!data.session;
  document.getElementById('adminLoginCard').style.display = logged ? 'none' : 'block';
  document.getElementById('adminDashboard').style.display = logged ? 'block' : 'none';
  if (logged) {
    document.getElementById('adminUserBadge').textContent = `ADMIN: ${data.session.user.email}`;
    await loadPendingForAdmin();
  }
}

async function loadPendingForAdmin() {
  const [pCon, pDj, pTrk, pSec] = await Promise.all([
    sb.from('contributions').select('*').eq('status', 'pending').order('created_at', { ascending: false }),
    sb.from('djs').select('*').eq('is_approved', false).order('created_at', { ascending: false }),
    sb.from('tracks').select('*').eq('is_approved', false),
    sb.from('sections').select('*').eq('is_active', false).order('created_at', { ascending: false })
  ]);
  state.pendingContribs = pCon.data || [];
  state.pendingDjs = pDj.data || [];
  state.pendingTracks = pTrk.data || [];
  state.pendingSections = pSec.data || [];
  renderPendingModeration();
  renderAdminSeparators();
}

function renderPendingModeration() {
  const cWrap = document.getElementById('pendingContribsList');
  document.getElementById('pendingAudioCount').textContent = `${state.pendingContribs.length} PENDIENTE(S)`;
  cWrap.innerHTML = state.pendingContribs.length ? '' : '<p class="mono" style="font-size:12px; opacity:0.7;">No hay audios pendientes.</p>';

  state.pendingContribs.forEach(c => {
    const sec = state.sections.find(s => s.id === c.section_id);
    const div = document.createElement('div');
    div.style.cssText = 'border:var(--border-thin); padding:10px; margin-bottom:10px; font-family:var(--font-mono); font-size:12px;';
    div.innerHTML = `
      <strong>${esc(c.title)}</strong><br>
      <span style="opacity:0.75;">Por ${esc(c.author_name)} · ${esc(sec ? sec.name : c.section_id)} · ${formatSec(c.duration_sec)}</span>
      <audio controls src="${esc(c.audio_url)}" style="width:100%; margin:8px 0;"></audio>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-primary btn-sm" onclick="moderateContrib('${c.id}', 'approved')">✓ Aprobar y sacar al aire</button>
        <button class="btn btn-sm" onclick="moderateContrib('${c.id}', 'rejected')">✕ Rechazar</button>
      </div>`;
    cWrap.appendChild(div);
  });

  if (state.expiredContribs.length) {
    const expDiv = document.createElement('div');
    expDiv.style.cssText = 'margin-top:10px; padding-top:8px; border-top:var(--border-thin); font-family:var(--font-mono); font-size:11px;';
    expDiv.innerHTML = `
      <span style="opacity:0.8;">Hay ${state.expiredContribs.length} audio(s) de semanas pasadas ya ocultos de la radio.</span><br>
      <button class="btn btn-sm" style="margin-top:6px;" onclick="cleanupExpiredContribs()">🗑 Borrar vencidos de Supabase</button>`;
    cWrap.appendChild(expDiv);
  }

  const dWrap = document.getElementById('pendingDjsList');
  document.getElementById('pendingDjCount').textContent = `${state.pendingDjs.length} PENDIENTE(S)`;
  dWrap.innerHTML = state.pendingDjs.length ? '' : '<p class="mono" style="font-size:12px; opacity:0.7;">No hay DJs invitados pendientes.</p>';

  state.pendingDjs.forEach(dj => {
    const tracks = state.pendingTracks.filter(t => t.dj_id === dj.id);
    const div = document.createElement('div');
    div.style.cssText = 'border:var(--border-thin); padding:10px; margin-bottom:10px; font-family:var(--font-mono); font-size:12px;';
    div.innerHTML = `
      <strong>${esc(dj.name)}</strong> (${tracks.length} temas)<br>
      <span style="opacity:0.75;">${esc(dj.intro_text || dj.bio || '')}</span>
      <ul style="margin:6px 0; padding-left:18px; font-size:11px;">
        ${tracks.map(t => `<li>${esc(t.title)}</li>`).join('')}
      </ul>
      <div style="display:flex; gap:6px; margin-top:8px;">
        <button class="btn btn-primary btn-sm" onclick="approvePendingDj('${dj.id}')">✓ Aprobar DJ y temas</button>
        <button class="btn btn-sm" onclick="deleteDj('${dj.id}')">✕ Rechazar</button>
      </div>`;
    dWrap.appendChild(div);
  });

  const sWrap = document.getElementById('pendingSectionsList');
  document.getElementById('pendingSecCount').textContent = `${state.pendingSections.length} PENDIENTE(S)`;
  sWrap.innerHTML = state.pendingSections.length ? '' : '<p class="mono" style="font-size:12px; opacity:0.7;">No hay secciones propuestas.</p>';

  state.pendingSections.forEach(sec => {
    const div = document.createElement('div');
    div.style.cssText = 'border:var(--border-thin); padding:10px; margin-bottom:10px; font-family:var(--font-mono); font-size:12px;';
    div.innerHTML = `
      <strong>${esc(sec.name)}</strong><br>
      <span style="opacity:0.75;">${esc(sec.description || '')}</span>
      <div style="display:flex; gap:6px; margin-top:8px;">
        <button class="btn btn-primary btn-sm" onclick="approveSection('${esc(sec.id)}')">✓ Aprobar sección</button>
        <button class="btn btn-sm" onclick="rejectSection('${esc(sec.id)}')">✕ Rechazar</button>
      </div>`;
    sWrap.appendChild(div);
  });
}

async function cleanupExpiredContribs() {
  if (!state.expiredContribs.length) return;
  const ids = state.expiredContribs.map(c => c.id);
  const paths = state.expiredContribs
    .map(c => decodeURIComponent((c.audio_url || '').split('/goo-audios/')[1]?.split('?')[0] || ''))
    .filter(Boolean);
  if (paths.length) await sb.storage.from('goo-audios').remove(paths);
  const { error } = await sb.from('contributions').delete().in('id', ids);
  if (error) return showToast(error.message);
  showAdminBanner(`✓ Se eliminaron ${ids.length} audios vencidos.`);
  await initData();
}

async function deleteApprovedContrib(id) {
  if (!confirm('¿Eliminar este audio de la radio y de Supabase?')) return;
  const target = state.contributions.find(c => c.id === id);
  if (target && target.audio_url) {
    const path = decodeURIComponent((target.audio_url.split('/goo-audios/')[1] || '').split('?')[0]);
    if (path) await sb.storage.from('goo-audios').remove([path]);
  }
  const { error } = await sb.from('contributions').delete().eq('id', id);
  if (error) return showToast(error.message);
  showAdminBanner('✓ Audio eliminado de la radio.');
  await initData();
}

function renderAdminSeparators() {
  const wrap = document.getElementById('adminSeparatorsList');
  if (!wrap) return;
  wrap.innerHTML = '';
  state.allSections.forEach(sec => {
    const hasCustom = !!sec.separator_url;
    const hasDefault = !!DEFAULT_BUMPERS[sec.id];
    const statusTxt = hasCustom ? '✓ MP3 personalizado' : (hasDefault ? '✓ MP3 activo (/bumpers)' : 'Usa separador general');
    const div = document.createElement('div');
    div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 0; border-bottom:var(--border-thin); font-family:var(--font-mono); font-size:11px;';
    div.innerHTML = `
      <span>
        <strong>${esc(sec.name)}</strong><br>
        <small style="opacity:0.7;">${statusTxt}</small>
      </span>
      <label class="btn btn-sm" style="cursor:pointer;">
        ⬆ Cambiar MP3
        <input type="file" accept="audio/*" style="display:none;" onchange="uploadSectionSeparator('${esc(sec.id)}', this)" />
      </label>`;
    wrap.appendChild(div);
  });
}

async function uploadSectionSeparator(secId, input) {
  const file = input.files[0];
  if (!file) return;
  showToast('Subiendo separador...');
  const cleanMime = ((file.type || 'audio/mpeg').split(';')[0]).trim();
  const path = `separadores/${secId}-${Date.now()}.mp3`;
  const { error: upErr } = await sb.storage.from('goo-audios').upload(path, file, {
    contentType: cleanMime.startsWith('audio/') ? cleanMime : 'audio/mpeg'
  });
  if (upErr) return showToast('Error: ' + upErr.message);
  const { data: pubData } = sb.storage.from('goo-audios').getPublicUrl(path);
  const { error: dbErr } = await sb.from('sections').update({ separator_url: pubData.publicUrl }).eq('id', secId);
  if (dbErr) return showToast('Error: ' + dbErr.message);
  showAdminBanner(`✓ Separador MP3 cargado para "${secId}".`);
  await initData();
}

async function approveSection(id) {
  const { error } = await sb.from('sections').update({ is_active: true }).eq('id', id);
  if (error) return showToast(error.message);
  state.activeSections.push(id);
  showAdminBanner('✓ Nueva sección aprobada y visible en Goo.');
  await initData();
}

async function rejectSection(id) {
  const { error } = await sb.from('sections').delete().eq('id', id);
  if (error) return showToast(error.message);
  showAdminBanner('Propuesta rechazada.');
  await loadPendingForAdmin();
}

async function moderateContrib(id, status) {
  const { error } = await sb.from('contributions').update({ status }).eq('id', id);
  if (error) return showToast(error.message);
  showAdminBanner(status === 'approved' ? '✓ Audio aprobado y sumado a la radio en vivo.' : 'Audio rechazado.');
  await initData();
}

async function approvePendingDj(djId) {
  const { error: e1 } = await sb.from('djs').update({ is_approved: true }).eq('id', djId);
  const { error: e2 } = await sb.from('tracks').update({ is_approved: true }).eq('dj_id', djId);
  if (e1 || e2) return showToast((e1 || e2).message);
  showAdminBanner('✓ DJ invitado y sus canciones aprobados.');
  await initData();
}

async function adminLogin() {
  const email = document.getElementById('adminEmail').value.trim();
  const password = document.getElementById('adminPassword').value;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return showToast('Error de ingreso: ' + error.message);
  await checkAdminSession();
  showToast('Sesión Admin iniciada.');
}

async function adminLogout() {
  await sb.auth.signOut();
  checkAdminSession();
}

function renderAdminLists() {
  const appAudioBadge = document.getElementById('approvedAudioCount');
  const appAudioList = document.getElementById('adminApprovedContribsList');
  if (appAudioBadge) appAudioBadge.textContent = `AUDIOS AL AIRE ESTA SEMANA (${state.contributions.length})`;
  if (appAudioList) {
    appAudioList.innerHTML = state.contributions.length ? '' : '<li class="queue-item" style="opacity:0.65;">Todavía no hay audios aprobados esta semana.</li>';
    state.contributions.forEach(c => {
      const sec = state.sections.find(s => s.id === c.section_id);
      const li = document.createElement('li');
      li.className = 'queue-item';
      li.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          ${esc(c.title)} <small style="opacity:0.7;">(${esc(c.author_name)} · ${esc(sec ? sec.name : c.section_id)})</small>
        </span>
        <button class="btn btn-sm" onclick="deleteApprovedContrib('${c.id}')">🗑</button>`;
      appAudioList.appendChild(li);
    });
  }

  const djList = document.getElementById('adminDjList');
  if (djList) {
    djList.innerHTML = state.djs.length ? '' : '<li class="queue-item">No hay DJs aprobados.</li>';
    state.djs.forEach(dj => {
      const li = document.createElement('li');
      li.className = 'queue-item';
      li.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          <strong>${esc(dj.name)}</strong> (${dj.role === 'guest' ? 'Invita' : 'Residente'})
        </span>
        <span style="display:flex; gap:4px; flex-shrink:0;">
          <button class="btn btn-sm" onclick="startEditDj('${dj.id}')">✎</button>
          <button class="btn btn-sm" onclick="deleteDj('${dj.id}')">🗑</button>
        </span>`;
      djList.appendChild(li);
    });
  }

  const filterVal = document.getElementById('adminTrackFilterDj')?.value || 'all';
  const filteredTracks = state.tracks.filter(t => {
    if (filterVal === 'all') return true;
    if (filterVal === 'collective') return t.is_collective;
    return t.dj_id === filterVal;
  });

  const badge = document.getElementById('adminTrackCountBadge');
  if (badge) badge.textContent = `CANCIONES CARGADAS (${filteredTracks.length})`;

  const trkList = document.getElementById('adminTrackList');
  if (trkList) {
    trkList.innerHTML = filteredTracks.length ? '' : '<li class="queue-item">No hay canciones en este filtro.</li>';
    filteredTracks.forEach(t => {
      const dj = state.djs.find(d => d.id === t.dj_id);
      const who = t.is_collective ? 'Colectiva' : (dj ? dj.name : 'Sin DJ');
      const li = document.createElement('li');
      li.className = 'queue-item';
      li.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          ${esc(t.title)} <small style="opacity:0.7;">(${esc(who)})</small>
        </span>
        <button class="btn btn-sm" onclick="deleteTrack('${t.id}')">🗑</button>`;
      trkList.appendChild(li);
    });
  }
}

function startEditDj(id) {
  const dj = state.djs.find(d => d.id === id);
  if (!dj) return;
  document.getElementById('editingDjId').value = dj.id;
  document.getElementById('newDjName').value = dj.name || '';
  document.getElementById('newDjRole').value = dj.role || 'resident';
  document.getElementById('newDjIntro').value = dj.intro_text || '';
  document.getElementById('djFormTitle').textContent = 'EDITANDO DJ';
  document.getElementById('saveDjBtn').textContent = 'Guardar cambios';
  document.getElementById('cancelDjEditBtn').style.display = 'inline-flex';
}

function cancelEditDj() {
  document.getElementById('editingDjId').value = '';
  document.getElementById('newDjName').value = '';
  document.getElementById('newDjIntro').value = '';
  document.getElementById('djFormTitle').textContent = 'AGREGAR DJ RESIDENTE / GOO INVITA';
  document.getElementById('saveDjBtn').textContent = 'Guardar DJ';
  document.getElementById('cancelDjEditBtn').style.display = 'none';
}

async function saveDj() {
  const editId = document.getElementById('editingDjId').value;
  const name = document.getElementById('newDjName').value.trim();
  const role = document.getElementById('newDjRole').value;
  const intro_text = document.getElementById('newDjIntro').value.trim();
  if (!name) return showToast('Poné el nombre del DJ.');

  const res = editId
    ? await sb.from('djs').update({ name, role, intro_text }).eq('id', editId)
    : await sb.from('djs').insert({ name, role, intro_text, is_approved: true });

  if (res.error) return showToast(res.error.message);
  cancelEditDj();
  showAdminBanner(editId ? `✓ DJ "${name}" actualizado.` : `✓ DJ "${name}" guardado.`);
  await initData();
}

async function deleteDj(id) {
  if (!confirm('¿Eliminar este DJ y sus canciones asignadas?')) return;
  const { error } = await sb.from('djs').delete().eq('id', id);
  if (error) return showToast(error.message);
  if (state.musicSource === id) state.musicSource = 'all_music';
  showAdminBanner('DJ eliminado.');
  await initData();
}

async function importYoutubePlaylist() {
  const url = document.getElementById('ytPlaylistUrl').value.trim();
  const statusEl = document.getElementById('playlistStatus');
  if (!url) return showToast('Pegá el link de la playlist.');

  statusEl.textContent = 'Leyendo playlist en YouTube...';
  try {
    const res = await fetch(`/api/yt-playlist?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (!res.ok || !data.items || !data.items.length) {
      statusEl.textContent = data.error || 'No se encontraron videos embebibles.';
      return;
    }

    const djVal = document.getElementById('newTrackDj').value;
    const rows = data.items.map(it => ({
      title: it.title,
      youtube_url: `https://www.youtube.com/watch?v=${it.videoId}`,
      youtube_id: it.videoId,
      side: 'A',
      is_collective: djVal === 'collective',
      dj_id: djVal === 'collective' ? null : djVal,
      is_approved: true
    }));

    const { error } = await sb.from('tracks').insert(rows);
    if (error) return (statusEl.textContent = 'Error: ' + error.message);

    document.getElementById('ytPlaylistUrl').value = '';
    const msg = `✓ ¡LISTO! Se importaron ${rows.length} canciones a la radio.`;
    statusEl.textContent = msg;
    showAdminBanner(msg);
    await initData();
  } catch (e) {
    statusEl.textContent = 'Error de conexión al importar playlist.';
  }
}

async function bulkAddTracks() {
  const raw = document.getElementById('bulkTracksInput').value;
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const statusEl = document.getElementById('bulkStatus');
  if (!lines.length) return showToast('Escribí al menos una canción.');

  const djVal = document.getElementById('newTrackDj').value;
  const rows = [];
  const failed = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    statusEl.textContent = `Procesando ${i + 1} / ${lines.length}: ${line}`;
    const directId = extractYoutubeId(line);
    if (directId) {
      rows.push({
        title: `Track YouTube (${directId})`,
        youtube_url: `https://www.youtube.com/watch?v=${directId}`,
        youtube_id: directId,
        side: 'A', is_collective: djVal === 'collective',
        dj_id: djVal === 'collective' ? null : djVal, is_approved: true
      });
      continue;
    }

    try {
      const r = await fetch(`/api/yt-search?q=${encodeURIComponent(line)}`);
      const data = await r.json();
      if (data.results && data.results.length) {
        const best = data.results[0];
        rows.push({
          title: line.includes('-') ? line : best.title,
          youtube_url: `https://www.youtube.com/watch?v=${best.videoId}`,
          youtube_id: best.videoId,
          side: 'A', is_collective: djVal === 'collective',
          dj_id: djVal === 'collective' ? null : djVal, is_approved: true
        });
      } else failed.push(line);
    } catch (e) { failed.push(line); }
  }

  if (rows.length) {
    const { error } = await sb.from('tracks').insert(rows);
    if (error) return showToast(error.message);
  }

  document.getElementById('bulkTracksInput').value = failed.join('\n');
  const msg = `✓ Se guardaron ${rows.length} canciones.` + (failed.length ? ` (${failed.length} no encontradas)` : '');
  statusEl.textContent = msg;
  showAdminBanner(msg);
  await initData();
}

async function searchYoutube() {
  const query = document.getElementById('newTrackTitle').value.trim();
  const box = document.getElementById('ytSearchResults');
  if (!query) return showToast('Escribí artista y canción.');
  box.innerHTML = '<div class="mono" style="font-size:11px; padding:8px;">Buscando en YouTube...</div>';

  try {
    const r = await fetch(`/api/yt-search?q=${encodeURIComponent(query)}`);
    const data = await r.json();
    if (!data.results || !data.results.length) {
      box.innerHTML = '<div class="mono" style="font-size:11px;">No aparecieron resultados automáticos.</div>';
      return;
    }
    box.innerHTML = '';
    data.results.forEach(item => {
      const div = document.createElement('div');
      div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px; border:var(--border-thin); margin-bottom:6px; font-family:var(--font-mono); font-size:11px;';
      div.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>${esc(item.title)}</strong></span><button class="btn btn-primary btn-sm">+ Guardar</button>`;
      div.querySelector('button').onclick = () => saveTrackDirect(item.title, item.videoId);
      box.appendChild(div);
    });
  } catch (e) { box.innerHTML = '<div class="mono" style="font-size:11px;">Error al buscar.</div>'; }
}

async function saveTrackDirect(title, youtube_id) {
  const djVal = document.getElementById('newTrackDj').value;
  const { error } = await sb.from('tracks').insert({
    title, youtube_url: `https://www.youtube.com/watch?v=${youtube_id}`, youtube_id, side: 'A',
    is_collective: djVal === 'collective', dj_id: djVal === 'collective' ? null : djVal, is_approved: true
  });
  if (error) return showToast(error.message);
  document.getElementById('newTrackTitle').value = '';
  document.getElementById('ytSearchResults').innerHTML = '';
  showAdminBanner(`✓ Canción guardada: "${title}".`);
  await initData();
}

async function createTrackManual() {
  const title = document.getElementById('newTrackTitle').value.trim();
  const youtube_url = document.getElementById('newTrackUrl').value.trim();
  const youtube_id = extractYoutubeId(youtube_url);
  if (!title || !youtube_id) return showToast('Revisá el título y el link de YouTube.');
  await saveTrackDirect(title, youtube_id);
  document.getElementById('newTrackUrl').value = '';
}

async function deleteTrack(id) {
  const { error } = await sb.from('tracks').delete().eq('id', id);
  if (error) return showToast(error.message);
  showAdminBanner('Canción eliminada.');
  await initData();
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

stopVisualizer();
renderGuestPicked();
initData();