// St. Mark's - Community Chat — frontend
// Polling a cada 3s (sem serviços externos). Username salvo em localStorage.

const USER_KEY = 'stmarks-community-chat-username';
const FONT_KEY = 'stmarks-community-chat-font';
const POLL_MS = 3000;

const $ = (id) => document.getElementById(id);

const els = {
  monitor: $('monitor'),
  membersList: $('membersList'),
  membersToggle: $('membersToggle'),
  sidebar: $('sidebar'),
  onlineCountMobile: $('onlineCountMobile'),
  messages: $('messages'),
  messagesInner: $('messagesInner'),
  fontSelect: $('fontSelect'),
  btnBold: $('btnBold'),
  btnItalic: $('btnItalic'),
  btnUnderline: $('btnUnderline'),
  btnNudge: $('btnNudge'),
  registerBox: $('registerBox'),
  chatBox: $('chatBox'),
  usernameInput: $('usernameInput'),
  btnRegister: $('btnRegister'),
  meLabel: $('meLabel'),
  messageInput: $('messageInput'),
  btnSend: $('btnSend'),
  btnSwitchUser: $('btnSwitchUser'),
  quotaLine: $('quotaLine'),
  errorLine: $('errorLine'),
  clockDate: $('clockDate'),
  clockTime: $('clockTime'),
  tabChat: $('tabChat'),
  tabMural: $('tabMural'),
  chatView: $('chatView'),
  muralView: $('muralView'),
  muralBoard: $('muralBoard'),
  muralComposer: $('muralComposer'),
  muralLoginHint: $('muralLoginHint'),
  muralTitleInput: $('muralTitleInput'),
  muralTextInput: $('muralTextInput'),
  btnPinNote: $('btnPinNote'),
  muralError: $('muralError'),
  muralQuotaLine: $('muralQuotaLine'),
  listeningBox: $('listeningBox'),
  spotifyInput: $('spotifyInput'),
  spotifyTitleInput: $('spotifyTitleInput'),
  btnSaveListening: $('btnSaveListening'),
  btnClearListening: $('btnClearListening'),
  listeningError: $('listeningError'),
};

let me = null;
let quota = { messagesLeft: 3, nextMessageAt: null };
let lastMessageId = 0;
let lastNudgeId = 0;
let fmt = { bold: false, italic: false, underline: false };
let currentView = 'chat';
let muralNotes = [];
let muralQuota = { muralLeft: 1, nextMuralAt: null };
let listeningPrefilled = false;

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Datas exibidas em 2004, mantendo dia, mês e hora reais.
function in2004(ts) {
  const d = new Date(ts);
  d.setFullYear(2004);
  return d;
}

function fmtTime(ts) {
  return in2004(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function fmtDay(ts) {
  return in2004(ts).toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
  });
}

function dayKey(ts) {
  const d = in2004(ts);
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
}

// Cor estável por username (paleta 2004, cores vivas).
const PALETTE = ['#c2185b', '#1565c0', '#2e7d32', '#e65100', '#6a1b9a', '#00838f', '#b71c1c', '#33691e', '#4a148c', '#01579b'];
function colorFor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function showError(msg) {
  els.errorLine.textContent = msg || '';
}

function applyFont(font) {
  els.messages.style.fontFamily = font;
  els.fontSelect.value = font;
  try { localStorage.setItem(FONT_KEY, font); } catch (e) { /* sem storage */ }
}

function loadSavedFont() {
  let saved = null;
  try { saved = localStorage.getItem(FONT_KEY); } catch (e) { /* sem storage */ }
  if (saved && [...els.fontSelect.options].some((o) => o.value === saved)) {
    applyFont(saved);
  }
}

function loadSavedUser() {
  try { return localStorage.getItem(USER_KEY) || null; } catch (e) { return null; }
}

function saveUser(name) {
  try { localStorage.setItem(USER_KEY, name); } catch (e) { /* sem storage */ }
}

function clearUser() {
  try { localStorage.removeItem(USER_KEY); } catch (e) { /* sem storage */ }
}

// ---------------------------------------------------------------------------
// Renderização
// ---------------------------------------------------------------------------
// Rótulo curto para um link do Spotify (o link em si, sem título legível).
function shortSpotifyLabel(url) {
  const clean = url.replace(/^https?:\/\//, '').replace(/^open\./, '');
  return clean.length > 30 ? clean.slice(0, 28) + '…' : clean;
}

function renderMembers(members) {
  const online = members.filter((m) => m.status === 'online').length;
  els.onlineCountMobile.textContent = online;

  if (!members.length) {
    els.membersList.innerHTML = '<li class="members-empty">ninguém por aqui ainda...</li>';
    return;
  }

  els.membersList.innerHTML = members
    .map((m) => {
      const cls = m.username === me ? ' class="me"' : '';
      const label = m.status === 'online' ? 'online' : m.status === 'ausente' ? 'ausente' : 'offline';
      let listening = '';
      if (m.listeningUrl) {
        const shown = m.listeningTitle || shortSpotifyLabel(m.listeningUrl);
        listening = `<a class="listening" href="${escapeHtml(m.listeningUrl)}" target="_blank" rel="noopener" title="abrir no spotify">♪ ${escapeHtml(shown)}</a>`;
      }
      return `<li${cls}><span class="dot ${m.status}" title="${label}"></span>` +
        `<span class="member-name">${escapeHtml(m.username)}</span>${m.username === me ? ' (você)' : ''}${listening}</li>`;
    })
    .join('');
}

function renderMessages(messages) {
  if (!messages.length) {
    els.messagesInner.innerHTML = '<div class="msg empty-note">a sala está vazia... seja a primeira pessoa a falar!</div>';
    return;
  }

  let html = '';
  let currentDay = null;

  for (const m of messages) {
    const key = dayKey(m.created_at);
    if (key !== currentDay) {
      currentDay = key;
      html += `<div class="day-separator">${escapeHtml(fmtDay(m.created_at))}</div>`;
    }

    if (m.kind === 'nudge') {
      html += `<div class="msg nudge">📣 <b style="color:${colorFor(m.username)}">${escapeHtml(m.username)}</b> ` +
        `${escapeHtml(m.text)} <span class="time">${fmtTime(m.created_at)}</span></div>`;
      continue;
    }

    const style = [
      m.bold ? 'font-weight:bold' : '',
      m.italic ? 'font-style:italic' : '',
      m.underline ? 'text-decoration:underline' : '',
      m.font ? `font-family:${m.font}` : '',
    ].filter(Boolean).join(';');

    html += `<div class="msg"><span class="time">${fmtTime(m.created_at)}</span>` +
      `<span class="user" style="color:${colorFor(m.username)}">${escapeHtml(m.username)}:</span> ` +
      `<span style="${escapeHtml(style)}">${escapeHtml(m.text)}</span></div>`;
  }

  const nearBottom = els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 80;
  els.messagesInner.innerHTML = html;
  if (nearBottom) els.messages.scrollTop = els.messages.scrollHeight;
}

function renderQuota() {
  if (!me) {
    els.quotaLine.textContent = '';
    els.quotaLine.classList.remove('locked');
    return;
  }

  if (quota.messagesLeft > 0) {
    els.quotaLine.textContent =
      `você ainda pode enviar ${quota.messagesLeft} de 3 mensagens nesta hora`;
    els.quotaLine.classList.remove('locked');
    els.messageInput.disabled = false;
    els.btnSend.disabled = false;
  } else {
    els.quotaLine.classList.add('locked');
    els.messageInput.disabled = true;
    els.btnSend.disabled = true;
    tickCountdown(); // preenche a contagem regressiva
  }
}

function tickCountdown() {
  if (!me || quota.messagesLeft > 0 || !quota.nextMessageAt) return;
  const ms = quota.nextMessageAt - Date.now();
  if (ms <= 0) {
    els.quotaLine.textContent = 'liberado! atualizando...';
    fetchBoard();
    return;
  }
  const totalSec = Math.ceil(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = String(totalSec % 60).padStart(2, '0');
  els.quotaLine.textContent = `limite de 3 mensagens atingido — próxima mensagem em ${min}:${sec}`;
}

// Linha de cota do mural: 1 recado por hora, com contagem regressiva.
function renderMuralQuota() {
  if (!me) {
    els.muralQuotaLine.textContent = '';
    els.muralQuotaLine.classList.remove('locked');
    return;
  }

  if (muralQuota.muralLeft > 0) {
    els.muralQuotaLine.textContent = 'você pode fixar 1 recado nesta hora';
    els.muralQuotaLine.classList.remove('locked');
    els.btnPinNote.disabled = false;
  } else {
    els.muralQuotaLine.classList.add('locked');
    els.btnPinNote.disabled = true;
    tickMuralCountdown(); // preenche a contagem regressiva
  }
}

function tickMuralCountdown() {
  if (!me || muralQuota.muralLeft > 0 || !muralQuota.nextMuralAt) return;
  const ms = muralQuota.nextMuralAt - Date.now();
  if (ms <= 0) {
    els.muralQuotaLine.textContent = 'liberado! atualizando...';
    fetchMural();
    return;
  }
  const totalSec = Math.ceil(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = String(totalSec % 60).padStart(2, '0');
  els.muralQuotaLine.textContent = `você já fixou seu recado desta hora — próximo em ${min}:${sec}`;
}

function setLoggedIn(name) {
  me = name;
  listeningPrefilled = false;
  els.meLabel.textContent = 'você é ' + name;
  els.registerBox.classList.add('hidden');
  els.chatBox.classList.remove('hidden');
  els.listeningBox.classList.remove('hidden');
  els.muralComposer.classList.remove('hidden');
  els.muralLoginHint.classList.add('hidden');
  renderMuralQuota();
  showError('');
}

function setLoggedOut() {
  me = null;
  els.registerBox.classList.remove('hidden');
  els.chatBox.classList.add('hidden');
  els.listeningBox.classList.add('hidden');
  els.muralComposer.classList.add('hidden');
  els.muralLoginHint.classList.remove('hidden');
  els.quotaLine.textContent = '';
  els.quotaLine.classList.remove('locked');
  els.muralQuotaLine.textContent = '';
  els.muralQuotaLine.classList.remove('locked');
  showError('');
}

function shakeMonitor() {
  els.monitor.classList.remove('shake');
  void els.monitor.offsetWidth; // reinicia a animação
  els.monitor.classList.add('shake');
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
async function api(path, options) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'erro no servidor');
  return data;
}

async function fetchBoard() {
  try {
    const url = me ? '/api/board?me=' + encodeURIComponent(me) : '/api/board';
    const data = await api(url);

    renderMembers(data.members || []);
    renderMessages(data.messages || []);

    // Se o meu cadastro sumiu do servidor, volto pra tela de cadastro.
    if (me && !data.me) {
      clearUser();
      setLoggedOut();
      showError('seu cadastro não existe mais no servidor. escolha um username de novo.');
      return;
    }

    if (data.me) {
      quota = { messagesLeft: data.me.messagesLeft, nextMessageAt: data.me.nextMessageAt };
      if (typeof data.me.muralLeft === 'number') {
        muralQuota = { muralLeft: data.me.muralLeft, nextMuralAt: data.me.nextMuralAt };
      }
      renderQuota();
      renderMuralQuota();
      if (!listeningPrefilled) {
        els.spotifyInput.value = data.me.listeningUrl || '';
        els.spotifyTitleInput.value = data.me.listeningTitle || '';
        listeningPrefilled = true;
      }
    }

    const msgs = data.messages || [];
    if (msgs.length) {
      const newest = msgs[msgs.length - 1];
      if (newest.kind === 'nudge' && newest.id > lastNudgeId && newest.username !== me) {
        shakeMonitor();
      }
      lastMessageId = newest.id;
      lastNudgeId = Math.max(lastNudgeId, ...msgs.filter((m) => m.kind === 'nudge').map((m) => m.id));
    }
  } catch (err) {
    // Falha de rede: não apaga nada, tenta de novo no próximo ciclo.
    console.error('falha ao atualizar o chat:', err);
  }
}

async function register() {
  const name = els.usernameInput.value.trim();
  if (!name) {
    showError('digite um username primeiro');
    return;
  }
  try {
    showError('');
    const data = await api('/api/register', {
      method: 'POST',
      body: JSON.stringify({ username: name }),
    });
    saveUser(data.username);
    setLoggedIn(data.username);
    quota = { messagesLeft: data.messagesLeft, nextMessageAt: data.nextMessageAt };
    renderQuota();
    fetchBoard();
  } catch (err) {
    showError(err.message);
  }
}

async function sendMessage() {
  const text = els.messageInput.value.trim();
  if (!text || !me) return;
  try {
    showError('');
    const data = await api('/api/message', {
      method: 'POST',
      body: JSON.stringify({
        username: me,
        text,
        bold: fmt.bold,
        italic: fmt.italic,
        underline: fmt.underline,
        font: els.fontSelect.value,
      }),
    });
    els.messageInput.value = '';
    quota = { messagesLeft: data.messagesLeft, nextMessageAt: data.nextMessageAt };
    renderQuota();
    fetchBoard();
  } catch (err) {
    showError(err.message);
    if (err.message.includes('3 mensagens')) fetchBoard();
  }
}

async function nudge() {
  if (!me) return;
  try {
    await api('/api/nudge', { method: 'POST', body: JSON.stringify({ username: me }) });
    shakeMonitor();
    fetchBoard();
  } catch (err) {
    showError(err.message);
  }
}

async function heartbeat() {
  if (!me) return;
  try {
    await fetch('/api/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: me }),
    });
  } catch (e) { /* próximo ciclo tenta de novo */ }
}

// ---------------------------------------------------------------------------
// Ouvindo agora
// ---------------------------------------------------------------------------
async function saveListening(clear) {
  if (!me) return;
  const url = clear ? '' : els.spotifyInput.value.trim();
  const title = clear ? '' : els.spotifyTitleInput.value.trim();
  try {
    els.listeningError.textContent = '';
    await api('/api/listening', {
      method: 'POST',
      body: JSON.stringify({ username: me, url, title }),
    });
    if (clear) {
      els.spotifyInput.value = '';
      els.spotifyTitleInput.value = '';
      els.listeningError.textContent = 'limpo!';
    } else {
      els.listeningError.textContent = 'salvo! todo mundo já pode ver ♪';
    }
    fetchBoard();
  } catch (err) {
    els.listeningError.textContent = err.message;
  }
}

// ---------------------------------------------------------------------------
// Mural da escola
// ---------------------------------------------------------------------------
function switchView(view) {
  currentView = view;
  els.tabChat.classList.toggle('active', view === 'chat');
  els.tabMural.classList.toggle('active', view === 'mural');
  els.chatView.classList.toggle('hidden', view !== 'chat');
  els.muralView.classList.toggle('hidden', view !== 'mural');
  if (view === 'mural') fetchMural();
}

async function fetchMural() {
  try {
    const url = me ? '/api/mural?me=' + encodeURIComponent(me) : '/api/mural';
    const data = await api(url);
    muralNotes = data.notes || [];
    if (typeof data.muralLeft === 'number') {
      muralQuota = { muralLeft: data.muralLeft, nextMuralAt: data.nextMuralAt };
    }
    renderMural();
    renderMuralQuota();
  } catch (err) {
    console.error('falha ao carregar o mural:', err);
  }
}

function renderMural() {
  if (!muralNotes.length) {
    els.muralBoard.innerHTML = '<div class="mural-empty">o mural está vazio... fixe o primeiro bilhete!</div>';
    return;
  }

  els.muralBoard.innerHTML = muralNotes
    .map((n) => {
      const colorClass = 'note-' + (n.id % 4);
      const mine = n.username === me;
      return `<div class="mural-note ${colorClass}">` +
        `<span class="pin">📌</span>` +
        `<div class="mural-note-title">${escapeHtml(n.title)}</div>` +
        `<div class="mural-note-text">${escapeHtml(n.text)}</div>` +
        `<div class="mural-note-meta">— ${escapeHtml(n.username)} · ${fmtDay(n.created_at)}</div>` +
        (mine ? `<button type="button" class="mural-remove" data-id="${n.id}">remover</button>` : '') +
        `</div>`;
    })
    .join('');

  els.muralBoard.querySelectorAll('.mural-remove').forEach((btn) => {
    btn.addEventListener('click', () => deleteMuralNote(Number(btn.dataset.id)));
  });
}

async function pinNote() {
  const title = els.muralTitleInput.value.trim();
  const text = els.muralTextInput.value.trim();
  if (!title || !text || !me) {
    els.muralError.textContent = 'escreva um título e um recado para fixar';
    return;
  }
  try {
    els.muralError.textContent = '';
    const data = await api('/api/mural', {
      method: 'POST',
      body: JSON.stringify({ username: me, title, text }),
    });
    if (typeof data.muralLeft === 'number') {
      muralQuota = { muralLeft: data.muralLeft, nextMuralAt: data.nextMuralAt };
    }
    els.muralTitleInput.value = '';
    els.muralTextInput.value = '';
    renderMuralQuota();
    fetchMural();
  } catch (err) {
    els.muralError.textContent = err.message;
    if (err.message.includes('1 recado por hora')) fetchMural();
  }
}

async function deleteMuralNote(id) {
  if (!me) return;
  try {
    await api('/api/mural/delete', {
      method: 'POST',
      body: JSON.stringify({ username: me, id }),
    });
    fetchMural();
  } catch (err) {
    els.muralError.textContent = err.message;
  }
}

// ---------------------------------------------------------------------------
// Relógio do rodapé (data em 2004, hora real)
// ---------------------------------------------------------------------------
function tickClock() {
  const now = new Date();
  const d2004 = new Date(now);
  d2004.setFullYear(2004);
  els.clockDate.textContent = d2004.toLocaleDateString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
  els.clockTime.textContent = now.toLocaleTimeString('pt-BR');
}

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------
els.btnRegister.addEventListener('click', register);
els.usernameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') register();
});

els.btnSend.addEventListener('click', sendMessage);
els.messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendMessage();
});

els.btnSwitchUser.addEventListener('click', () => {
  clearUser();
  setLoggedOut();
  fetchBoard();
});

els.btnNudge.addEventListener('click', nudge);

els.tabChat.addEventListener('click', () => switchView('chat'));
els.tabMural.addEventListener('click', () => switchView('mural'));

els.btnSaveListening.addEventListener('click', () => saveListening(false));
els.btnClearListening.addEventListener('click', () => saveListening(true));

els.btnPinNote.addEventListener('click', pinNote);

els.fontSelect.addEventListener('change', () => applyFont(els.fontSelect.value));

function bindFmt(btn, key) {
  btn.addEventListener('click', () => {
    fmt[key] = !fmt[key];
    btn.classList.toggle('active', fmt[key]);
    els.messageInput.style.fontWeight = fmt.bold ? 'bold' : '';
    els.messageInput.style.fontStyle = fmt.italic ? 'italic' : '';
    els.messageInput.style.textDecoration = fmt.underline ? 'underline' : '';
    els.messageInput.focus();
  });
}
bindFmt(els.btnBold, 'bold');
bindFmt(els.btnItalic, 'italic');
bindFmt(els.btnUnderline, 'underline');

els.membersToggle.addEventListener('click', () => {
  const open = els.sidebar.classList.toggle('open');
  // setinha vira para cima quando o painel está aberto
  const arrow = $('membersArrow');
  if (arrow) arrow.textContent = open ? '▴' : '▾';
  els.membersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
});

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------
loadSavedFont();
const savedUser = loadSavedUser();
if (savedUser) setLoggedIn(savedUser);
if (!savedUser) els.muralLoginHint.classList.remove('hidden');

tickClock();
setInterval(tickClock, 1000);
setInterval(tickCountdown, 1000);
setInterval(tickMuralCountdown, 1000);
fetchBoard();
setInterval(() => {
  fetchBoard();
  if (currentView === 'mural') fetchMural();
}, POLL_MS);
setInterval(heartbeat, 30000);
