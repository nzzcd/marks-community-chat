// St. Mark's - Community Chat
// Servidor Node.js + Express + SQLite (node:sqlite, nativo do Node 22.5+).
// Um único processo: serve o frontend estático e a API do chat.
// Sem serviços externos pagos, sem login/senha.

const express = require('express');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = process.env.PORT || 3000;

// ---------------------------------------------------------------------------
// Banco de dados
// ---------------------------------------------------------------------------
// No Render (plano gratuito) o disco é efêmero: os dados somem quando o
// serviço reinicia ou faz redeploy. Para testar com os players está ótimo;
// para guardar o histórico para sempre, seria preciso um disco persistente
// (plano pago) ou um banco externo.
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'chat.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS members (
    username     TEXT PRIMARY KEY,
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    username   TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'message', -- 'message' ou 'nudge'
    text       TEXT NOT NULL,
    bold       INTEGER NOT NULL DEFAULT 0,
    italic     INTEGER NOT NULL DEFAULT 0,
    underline  INTEGER NOT NULL DEFAULT 0,
    font       TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_created ON messages (created_at);
`);

// Colunas de "ouvindo agora" (adicionadas se ainda não existirem).
const memberCols = db.prepare('PRAGMA table_info(members)').all().map((c) => c.name);
if (!memberCols.includes('listening_url')) {
  db.exec(`ALTER TABLE members ADD COLUMN listening_url TEXT NOT NULL DEFAULT ''`);
}
if (!memberCols.includes('listening_title')) {
  db.exec(`ALTER TABLE members ADD COLUMN listening_title TEXT NOT NULL DEFAULT ''`);
}

db.exec(`
  -- Bilhetes fixados no mural da escola.
  CREATE TABLE IF NOT EXISTS mural_notes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    username   TEXT NOT NULL,
    title      TEXT NOT NULL,
    text       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_mural_created ON mural_notes (created_at);
`);

const MS_PER_HOUR = 60 * 60 * 1000;
const MAX_MESSAGES_PER_HOUR = 3;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function now() {
  return Date.now();
}

function presenceStatus(lastSeenAt) {
  const diff = now() - lastSeenAt;
  if (diff < 90 * 1000) return 'online'; // visto há menos de 90s
  if (diff < 10 * 60 * 1000) return 'ausente'; // visto há menos de 10 min
  return 'offline';
}

// Conta quantas mensagens o usuário enviou na última hora e quando a próxima
// mensagem será liberada (a mensagem mais antiga da janela + 1 hora).
function quotaFor(username) {
  const windowStart = now() - MS_PER_HOUR;
  const rows = db
    .prepare(
      `SELECT created_at FROM messages
        WHERE username = ? AND kind = 'message' AND created_at >= ?
        ORDER BY created_at ASC`
    )
    .all(username, windowStart);

  const used = rows.length;
  const messagesLeft = Math.max(0, MAX_MESSAGES_PER_HOUR - used);
  const nextMessageAt =
    used >= MAX_MESSAGES_PER_HOUR ? rows[0].created_at + MS_PER_HOUR : null;

  return { used, messagesLeft, nextMessageAt };
}

// Mural: recados somem após 1 hora. Apaga os vencidos do banco.
function pruneMural() {
  db.prepare('DELETE FROM mural_notes WHERE created_at < ?').run(now() - MS_PER_HOUR);
}

// Mural: 1 recado por hora por username. Devolve quantos restam e quando o
// próximo recado libera (o recado mais antigo da janela + 1 hora).
function muralQuotaFor(username) {
  const windowStart = now() - MS_PER_HOUR;
  const rows = db
    .prepare(
      `SELECT created_at FROM mural_notes
        WHERE username = ? AND created_at >= ?
        ORDER BY created_at ASC`
    )
    .all(username, windowStart);

  const used = rows.length;
  const muralLeft = used >= 1 ? 0 : 1;
  const nextMuralAt = used >= 1 ? rows[0].created_at + MS_PER_HOUR : null;

  return { muralLeft, nextMuralAt };
}

// Só aceita links do Spotify.
function isSpotifyUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return u.hostname === 'spotify.com' || u.hostname.endsWith('.spotify.com');
  } catch (e) {
    return false;
  }
}

function boardPayload(me) {
  const members = db
    .prepare(
      'SELECT username, last_seen_at, listening_url, listening_title FROM members ORDER BY username COLLATE NOCASE ASC'
    )
    .all()
    .map((m) => ({
      username: m.username,
      status: presenceStatus(m.last_seen_at),
      listeningUrl: m.listening_url || '',
      listeningTitle: m.listening_title || '',
    }));

  const messages = db
    .prepare(
      `SELECT id, username, kind, text, bold, italic, underline, font, created_at
         FROM messages ORDER BY created_at ASC, id ASC LIMIT 500`
    )
    .all()
    .map((m) => ({
      id: m.id,
      username: m.username,
      kind: m.kind,
      text: m.text,
      bold: !!m.bold,
      italic: !!m.italic,
      underline: !!m.underline,
      font: m.font || '',
      created_at: m.created_at,
    }));

  let meInfo = null;
  if (me) {
    const member = db.prepare('SELECT username FROM members WHERE username = ?').get(me);
    if (member) {
      const quota = quotaFor(me);
      const row = db
        .prepare('SELECT listening_url, listening_title FROM members WHERE username = ?')
        .get(me);
      meInfo = {
        username: me,
        ...quota,
        ...muralQuotaFor(me),
        listeningUrl: row.listening_url || '',
        listeningTitle: row.listening_title || '',
      };
    }
  }

  return { members, messages, me: meInfo };
}

function isValidUsername(name) {
  // 1 a 20 caracteres: letras, números, _ . -
  return typeof name === 'string' && /^[A-Za-z0-9_.\-]{1,20}$/.test(name.trim());
}

// ---------------------------------------------------------------------------
// Middlewares
// ---------------------------------------------------------------------------
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

// GET /api/board?me=username
// Devolve membros, mensagens e a cota de quem está pedindo. Também atualiza
// o last_seen de quem pediu (serve de heartbeat de presença).
app.get('/api/board', (req, res) => {
  const me = typeof req.query.me === 'string' ? req.query.me.trim() : '';
  if (me) {
    db.prepare('UPDATE members SET last_seen_at = ? WHERE username = ?').run(now(), me);
  }
  res.json(boardPayload(me || null));
});

// POST /api/register  { username }
// Cadastra um username novo. Nome repetido é recusado (409).
app.post('/api/register', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';

  if (!isValidUsername(username)) {
    return res.status(400).json({
      error: 'username inválido. use de 1 a 20 caracteres: letras, números, _ . -',
    });
  }

  const existing = db.prepare('SELECT username FROM members WHERE username = ?').get(username);
  if (existing) {
    return res.status(409).json({ error: 'esse username já foi escolhido por outra pessoa' });
  }

  db.prepare('INSERT INTO members (username, created_at, last_seen_at) VALUES (?, ?, ?)').run(
    username,
    now(),
    now()
  );

  res.status(201).json({ username, ...quotaFor(username) });
});

// POST /api/message  { username, text, bold, italic, underline, font }
// Envia uma mensagem. Limite: 3 por hora por username (429 quando esgota).
app.post('/api/message', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';

  if (!text) return res.status(400).json({ error: 'a mensagem está vazia' });
  if (text.length > 500) return res.status(400).json({ error: 'mensagem muito longa (máx. 500 caracteres)' });

  const member = db.prepare('SELECT username FROM members WHERE username = ?').get(username);
  if (!member) {
    return res.status(403).json({ error: 'username não cadastrado. cadastre-se primeiro.' });
  }

  const quota = quotaFor(username);
  if (quota.messagesLeft <= 0) {
    return res.status(429).json({
      error: 'você já usou suas 3 mensagens desta hora',
      ...quota,
    });
  }

  const info = db
    .prepare(
      `INSERT INTO messages (username, kind, text, bold, italic, underline, font, created_at)
       VALUES (?, 'message', ?, ?, ?, ?, ?, ?)`
    )
    .run(
      username,
      text,
      req.body.bold ? 1 : 0,
      req.body.italic ? 1 : 0,
      req.body.underline ? 1 : 0,
      typeof req.body.font === 'string' ? req.body.font.slice(0, 60) : '',
      now()
    );

  db.prepare('UPDATE members SET last_seen_at = ? WHERE username = ?').run(now(), username);

  res.status(201).json({ id: info.lastInsertRowid, ...quotaFor(username) });
});

// POST /api/nudge  { username }
// "Chamar atenção": registra uma linha de nudge no chat (não conta no limite
// de 3 mensagens por hora).
app.post('/api/nudge', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';

  const member = db.prepare('SELECT username FROM members WHERE username = ?').get(username);
  if (!member) {
    return res.status(403).json({ error: 'username não cadastrado. cadastre-se primeiro.' });
  }

  db.prepare(
    `INSERT INTO messages (username, kind, text, created_at) VALUES (?, 'nudge', ?, ?)`
  ).run(username, 'chamou a atenção de todos!', now());
  db.prepare('UPDATE members SET last_seen_at = ? WHERE username = ?').run(now(), username);

  res.status(201).json({ ok: true });
});

// POST /api/listening  { username, url, title }
// "Ouvindo agora": salva o link do Spotify (ou limpa, com url vazia).
app.post('/api/listening', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const url = typeof req.body.url === 'string' ? req.body.url.trim() : '';
  const title = typeof req.body.title === 'string' ? req.body.title.trim().slice(0, 80) : '';

  const member = db.prepare('SELECT username FROM members WHERE username = ?').get(username);
  if (!member) {
    return res.status(403).json({ error: 'username não cadastrado. cadastre-se primeiro.' });
  }

  if (url) {
    if (url.length > 300) return res.status(400).json({ error: 'link muito longo' });
    if (!isSpotifyUrl(url)) {
      return res.status(400).json({ error: 'o link precisa ser do spotify (open.spotify.com)' });
    }
  }

  db.prepare(
    'UPDATE members SET listening_url = ?, listening_title = ?, last_seen_at = ? WHERE username = ?'
  ).run(url, title, now(), username);

  res.json({ ok: true, listeningUrl: url, listeningTitle: title });
});

// GET /api/mural — lista os bilhetes fixados no mural.
// Recados com mais de 1 hora são apagados e nunca aparecem na lista.
app.get('/api/mural', (req, res) => {
  pruneMural();
  const notes = db
    .prepare(
      `SELECT id, username, title, text, created_at FROM mural_notes
        WHERE created_at >= ? ORDER BY created_at DESC, id DESC LIMIT 200`
    )
    .all(now() - MS_PER_HOUR);
  const me = typeof req.query.me === 'string' ? req.query.me.trim() : '';
  const quota = me ? muralQuotaFor(me) : { muralLeft: 1, nextMuralAt: null };
  res.json({ notes, ...quota });
});

// POST /api/mural  { username, title, text }
// Fixa um bilhete no mural. Limite: 1 recado por hora por username (429
// quando esgota). O recado some sozinho após 1 hora. Não conta no limite
// de 3 mensagens por hora do chat.
app.post('/api/mural', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';

  if (!title) return res.status(400).json({ error: 'dê um título pro bilhete' });
  if (title.length > 80) return res.status(400).json({ error: 'título muito longo (máx. 80 caracteres)' });
  if (!text) return res.status(400).json({ error: 'o bilhete está vazio' });
  if (text.length > 200) return res.status(400).json({ error: 'bilhete muito longo (máx. 200 caracteres)' });

  const member = db.prepare('SELECT username FROM members WHERE username = ?').get(username);
  if (!member) {
    return res.status(403).json({ error: 'username não cadastrado. cadastre-se primeiro.' });
  }

  const muralQuota = muralQuotaFor(username);
  if (muralQuota.muralLeft <= 0) {
    return res.status(429).json({
      error: 'você só pode fixar 1 recado por hora no mural',
      ...muralQuota,
    });
  }

  const info = db
    .prepare('INSERT INTO mural_notes (username, title, text, created_at) VALUES (?, ?, ?, ?)')
    .run(username, title, text, now());
  db.prepare('UPDATE members SET last_seen_at = ? WHERE username = ?').run(now(), username);

  res.status(201).json({ id: info.lastInsertRowid, ...muralQuotaFor(username) });
});

// POST /api/mural/delete  { username, id }
// Remove um bilhete do mural — só quem fixou pode remover o seu.
app.post('/api/mural/delete', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const id = Number(req.body.id);

  const note = db.prepare('SELECT id, username FROM mural_notes WHERE id = ?').get(id);
  if (!note) return res.status(404).json({ error: 'bilhete não encontrado' });
  if (note.username !== username) {
    return res.status(403).json({ error: 'só quem fixou o bilhete pode remover' });
  }

  db.prepare('DELETE FROM mural_notes WHERE id = ?').run(id);
  res.json({ ok: true });
});

// POST /api/heartbeat  { username }
// Mantém a presença "online" enquanto a aba está aberta.
app.post('/api/heartbeat', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  if (username) {
    db.prepare('UPDATE members SET last_seen_at = ? WHERE username = ?').run(now(), username);
  }
  res.json({ ok: true });
});

// Limpeza periódica: apaga recados do mural com mais de 1 hora.
setInterval(pruneMural, 5 * 60 * 1000);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`St. Mark's - Community Chat rodando na porta ${PORT}`);
});
