const sb = window.supabase.createClient(
  window.GOO_CONFIG.SUPABASE_URL,
  window.GOO_CONFIG.SUPABASE_ANON_KEY
);

const state = {
  side: 'A',
  isPlaying: false,
  hasStarted: false,
  includeSeparators: true,
  orderMode: 'sequential',
  musicSource: 'all_music',
  sections: [],
  activeSections: [],
  djs: [],
  tracks: [],
  contributions: [],
  podcastEpisodes: [],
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
let progressTimer = null;

window.onYouTubeIframeAPIReady = function () {
  ytPlayer = new YT.Player('ytPlayer', {
    height: '100%',
    width: '100%',
    playerVars: { playsinline: 1, rel: 0 },
    events: {
      onReady: () => { ytReady = true; },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.ENDED) nextTrack();
      },
      onError: () => {
        showToast('Video no disponible para embeber, saltando al siguiente...');
        nextTrack();
      }
    }
  });
};

function esc(str = '') {
  return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function extractYoutubeId(url) {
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
    sb.from('tracks').select('*').order('created_at', { ascending: false }),
    sb.from('contributions').select('*').eq('status', 'approved').order('created_at', { ascending: false }),
    sb.from('truths').select('*').eq('is_approved', true),
    fetch('/api/podcasts').then(r => r.json()).catch(() => ({ episodes: [] }))
  ]);

  state.sections = secRes.data || [];
  if (!state.activeSections.length) state.activeSections = state.sections.map(s => s.id);
  state.djs = djRes.data || [];
  state.tracks = trkRes.data || [];
  state.contributions = conRes.data || [];
  state.podcastEpisodes = podRes.episodes || [];
  if (truRes.data && truRes.data.length) state.truths = truRes.data.map(t => t.text);

  renderSelectors();
  renderAdminLists();
  buildQueue();
  checkAdminSession();
}

function buildQueue() {
  let songs = state.tracks.filter(t => {
    if (state.musicSource === 'none') return false;
    if (state.musicSource === 'all_music') return true;
    if (state.musicSource === 'collective') return t.is_collective;
    return t.dj_id === state.musicSource;
  });

  let contribs = state.contributions.filter(c => state.activeSections.includes(c.section_id));
  let pods = state.podcastEpisodes.filter(p => state.activeSections.includes(p.section_id));

  if (state.side === 'B') {
    songs.sort((a, b) => (b.side === 'B' ? 1 : 0) - (a.side === 'B' ? 1 : 0));
    contribs.sort((a, b) => (b.side === 'B' ? 1 : 0) - (a.side === 'B' ? 1 : 0));
  }

  if (state.orderMode === 'random') {
    songs = [...songs].sort(() => Math.random() - 0.5);
    contribs = [...contribs].sort(() => Math.random() - 0.5);
    pods = [...pods].sort(() => Math.random() - 0.5);
  }

  const wheel = [];
  const cycles = Math.max(songs.length, contribs.length, pods.length, 1);

  for (let i = 0; i < cycles; i++) {
    if (songs.length) {
      const s = songs[i % songs.length];
      const dj = state.djs.find(d => d.id === s.dj_id);
      const label = s.is_collective ? 'Colectiva' : (dj ? dj.name : 'Música Goo');
      if (state.includeSeparators) {
        wheel.push({ kind: 'separator', sectionName: label, title: `Separador · ${label}`, duration: 4, audio_url: '' });
      }
      wheel.push({ kind: 'music', sectionName: label, title: s.title, youtube_id: s.youtube_id, duration: 200, author: 'YouTube' });
    }

    if (contribs.length) {
      const c = contribs[i % contribs.length];
      const sec = state.sections.find(s => s.id === c.section_id) || { name: 'Goo' };
      if (state.includeSeparators) {
        wheel.push({ kind: 'separator', sectionName: sec.name, title: `Separador · ${sec.name}`, duration: 4, audio_url: sec.separator_url || '' });
      }
      wheel.push({ kind: 'contrib', sectionName: sec.name, title: c.title, audio_url: c.audio_url, duration: c.duration_sec, author: c.author_name });
    }

    if (pods.length) {
      const p = pods[i % pods.length];
      if (state.includeSeparators) {
        wheel.push({ kind: 'separator', sectionName: p.sectionName, title: `Separador · ${p.sectionName}`, duration: 4, audio_url: '' });
      }
      wheel.push({ kind: 'podcast', sectionName: p.sectionName, title: p.title, audio_url: p.audio_url, duration: p.duration, author: p.sectionName });
    }
  }

  state.queue = wheel;
  if (state.currentIndex >= wheel.length) state.currentIndex = 0;
  renderHistoryPanel();
  updateDisplayOnly();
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

    const kindLabels = {
      music: 'MÚSICA YOUTUBE',
      podcast: 'PODCAST',
      contrib: 'APORTE OYENTE',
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
    liNow.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">▶ AHORA · ${esc(current.sectionName)}: ${esc(current.title)}</span><span>${formatSec(current.duration)}</span>`;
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
    li.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">YA SONÓ · ${esc(item.sectionName)}: ${esc(item.title)}</span><span>${formatSec(item.duration)}</span>`;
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

  audioEl.pause();
  if (ytReady && ytPlayer.stopVideo) ytPlayer.stopVideo();
  document.getElementById('ytPlayerContainer').classList.remove('visible');
  clearInterval(progressTimer);

  if (item.kind === 'music' && item.youtube_id) {
    document.getElementById('ytPlayerContainer').classList.add('visible');
    if (!ytReady) {
      setTimeout(() => { if (state.isPlaying) playCurrent(); }, 600);
      return;
    }
    ytPlayer.loadVideoById(item.youtube_id);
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

  if (item.audio_url) {
    audioEl.src = item.audio_url;
    audioEl.play().catch(() => showToast('Tocá Escuchar Goo para iniciar el audio.'));
    audioEl.onended = () => nextTrack();
    progressTimer = setInterval(() => {
      const cur = audioEl.currentTime || 0;
      const dur = audioEl.duration || item.duration;
      document.getElementById('timeElapsed').textContent = formatSec(cur);
      document.getElementById('timeTotal').textContent = formatSec(dur);
      document.getElementById('progressFill').style.width = `${(cur / Math.max(1, dur)) * 100}%`;
    }, 400);
  } else {
    setTimeout(() => { if (state.isPlaying) nextTrack(); }, 1800);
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
    playCurrent();
  } else {
    btn.textContent = '▶ Escuchar Goo';
    screen.classList.add('paused');
    document.getElementById('onAirStatus').textContent = 'EN PAUSA';
    audioEl.pause();
    if (ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
    clearInterval(progressTimer);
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

function triggerHotline() {
  state.orderMode = 'random';
  buildQueue();
  state.currentIndex = Math.floor(Math.random() * state.queue.length);
  if (!state.isPlaying) togglePlay();
  else playCurrent();
  showToast('☎ 1-800-GOO: "Buena suerte."');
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

  const sel = document.getElementById('liveMusicSelect');
  sel.innerHTML = `<option value="all_music">Mix completo</option>`;
  state.djs.forEach(dj => {
    sel.innerHTML += `<option value="${dj.id}">${dj.role === 'guest' ? 'Goo invita: ' : 'DJ: '}${esc(dj.name)}</option>`;
  });
  sel.innerHTML += `<option value="collective">Colectiva (oyentes)</option><option value="none">Sin música</option>`;
  sel.value = state.musicSource;

  const trackDjSel = document.getElementById('newTrackDj');
  if (trackDjSel) {
    const prev = trackDjSel.value;
    trackDjSel.innerHTML = `<option value="collective">Pool Colectivo (Oyentes)</option>`;
    state.djs.forEach(dj => { trackDjSel.innerHTML += `<option value="${dj.id}">${esc(dj.name)}</option>`; });
    if (prev) trackDjSel.value = prev;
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
function toggleSide() {
  state.side = state.side === 'A' ? 'B' : 'A';
  document.body.classList.toggle('side-b', state.side === 'B');
  document.getElementById('sideALabel').classList.toggle('active-side', state.side === 'A');
  document.getElementById('sideBLabel').classList.toggle('active-side', state.side === 'B');
  document.getElementById('screenSerial').textContent = `GOO // LADO ${state.side}`;
  buildQueue();
}
function nextManifesto() {
  state.truthIdx = (state.truthIdx + 1) % state.truths.length;
  document.getElementById('manifestoText').textContent = state.truths[state.truthIdx];
}
function switchView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${id}`).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === id));
}

// ====== ADMIN ======
async function checkAdminSession() {
  const { data } = await sb.auth.getSession();
  const logged = !!data.session;
  document.getElementById('adminLoginCard').style.display = logged ? 'none' : 'block';
  document.getElementById('adminDashboard').style.display = logged ? 'block' : 'none';
  if (logged) document.getElementById('adminUserBadge').textContent = `ADMIN: ${data.session.user.email}`;
}

async function adminLogin() {
  const email = document.getElementById('adminEmail').value.trim();
  const password = document.getElementById('adminPassword').value;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return showToast('Error de ingreso: ' + error.message);
  checkAdminSession();
  showToast('Sesión Admin iniciada.');
}

async function adminLogout() {
  await sb.auth.signOut();
  checkAdminSession();
}

function renderAdminLists() {
  const djList = document.getElementById('adminDjList');
  if (djList) {
    djList.innerHTML = state.djs.length ? '' : '<li class="queue-item">No hay DJs cargados todavía.</li>';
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

  const trkList = document.getElementById('adminTrackList');
  if (trkList) {
    trkList.innerHTML = state.tracks.length ? '' : '<li class="queue-item">No hay canciones cargadas todavía.</li>';
    state.tracks.forEach(t => {
      const dj = state.djs.find(d => d.id === t.dj_id);
      const who = t.is_collective ? 'Colectiva' : (dj ? dj.name : 'Sin DJ');
      const li = document.createElement('li');
      li.className = 'queue-item';
      li.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          ${esc(t.title)} <small style="opacity:0.7;">(${esc(who)} · ${t.side})</small>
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

  let err = null;
  if (editId) {
    const res = await sb.from('djs').update({ name, role, intro_text }).eq('id', editId);
    err = res.error;
  } else {
    const res = await sb.from('djs').insert({ name, role, intro_text, is_approved: true });
    err = res.error;
  }

  if (err) return showToast(err.message);
  cancelEditDj();
  showToast(editId ? 'DJ actualizado.' : 'DJ guardado.');
  initData();
}

async function deleteDj(id) {
  if (!confirm('¿Eliminar este DJ y sus canciones asignadas?')) return;
  const { error } = await sb.from('djs').delete().eq('id', id);
  if (error) return showToast(error.message);
  if (state.musicSource === id) state.musicSource = 'all_music';
  showToast('DJ eliminado.');
  initData();
}

async function importYoutubePlaylist() {
  const url = document.getElementById('ytPlaylistUrl').value.trim();
  const statusEl = document.getElementById('playlistStatus');
  if (!url) return showToast('Pegá el link de la playlist de YouTube.');

  statusEl.textContent = 'Leyendo playlist en YouTube...';
  try {
    const res = await fetch(`/api/yt-playlist?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (!res.ok || !data.items || !data.items.length) {
      statusEl.textContent = data.error || 'No se encontraron videos embebibles en esa playlist.';
      return;
    }

    const djVal = document.getElementById('newTrackDj').value;
    const side = document.getElementById('newTrackSide').value;
    const rows = data.items.map(it => ({
      title: it.title,
      youtube_url: `https://www.youtube.com/watch?v=${it.videoId}`,
      youtube_id: it.videoId,
      side,
      is_collective: djVal === 'collective',
      dj_id: djVal === 'collective' ? null : djVal
    }));

    const { error } = await sb.from('tracks').insert(rows);
    if (error) {
      statusEl.textContent = 'Error al guardar: ' + error.message;
      return;
    }

    document.getElementById('ytPlaylistUrl').value = '';
    statusEl.textContent = `¡Listo! Se importaron ${rows.length} canciones (de ${data.totalFound} encontradas).`;
    showToast(`${rows.length} canciones importadas en bloque.`);
    initData();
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
  const side = document.getElementById('newTrackSide').value;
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
        side,
        is_collective: djVal === 'collective',
        dj_id: djVal === 'collective' ? null : djVal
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
          side,
          is_collective: djVal === 'collective',
          dj_id: djVal === 'collective' ? null : djVal
        });
      } else {
        failed.push(line);
      }
    } catch (e) {
      failed.push(line);
    }
  }

  if (rows.length) {
    const { error } = await sb.from('tracks').insert(rows);
    if (error) return showToast(error.message);
  }

  document.getElementById('bulkTracksInput').value = failed.join('\n');
  statusEl.textContent = failed.length
    ? `Guardadas ${rows.length}. No encontradas (${failed.length}) quedaron arriba.`
    : `¡Listo! Se guardaron las ${rows.length} canciones.`;
  showToast(`${rows.length} canciones guardadas.`);
  initData();
}

async function searchYoutube() {
  const query = document.getElementById('newTrackTitle').value.trim();
  const box = document.getElementById('ytSearchResults');
  if (!query) return showToast('Escribí artista y canción para buscar.');
  box.innerHTML = '<div class="mono" style="font-size:11px; padding:8px;">Buscando en YouTube...</div>';

  try {
    const r = await fetch(`/api/yt-search?q=${encodeURIComponent(query)}`);
    const data = await r.json();
    if (!data.results || !data.results.length) {
      box.innerHTML = '<div class="mono" style="font-size:11px; padding:8px; border:var(--border-thin);">No aparecieron resultados automáticos.</div>';
      return;
    }

    box.innerHTML = '';
    data.results.forEach(item => {
      const div = document.createElement('div');
      div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px; border:var(--border-thin); margin-bottom:6px; font-family:var(--font-mono); font-size:11px;';
      div.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          <strong>${esc(item.title)}</strong> <span style="opacity:0.7;">(${esc(item.channel)})</span>
        </span>
        <button class="btn btn-primary btn-sm" style="flex-shrink:0;">+ Guardar</button>`;
      div.querySelector('button').onclick = () => saveTrackDirect(item.title, item.videoId);
      box.appendChild(div);
    });
  } catch (e) {
    box.innerHTML = '<div class="mono" style="font-size:11px;">Error al buscar.</div>';
  }
}

async function saveTrackDirect(title, youtube_id) {
  const djVal = document.getElementById('newTrackDj').value;
  const side = document.getElementById('newTrackSide').value;
  const youtube_url = `https://www.youtube.com/watch?v=${youtube_id}`;
  const row = {
    title, youtube_url, youtube_id, side,
    is_collective: djVal === 'collective',
    dj_id: djVal === 'collective' ? null : djVal
  };
  const { error } = await sb.from('tracks').insert(row);
  if (error) return showToast(error.message);
  document.getElementById('newTrackTitle').value = '';
  document.getElementById('ytSearchResults').innerHTML = '';
  showToast(`Guardada: ${title}`);
  initData();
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
  showToast('Canción eliminada.');
  initData();
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

initData();