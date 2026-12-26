const express = require('express');
const crypto = require('node:crypto');
const { db, nowIso, parseJson } = require('../db');
const { requireAuth, cleanString } = require('../auth');
const { broadcastRoom, buildRoomStateByCode, startRoomGame, cancelActiveGame } = require('../realtime');
const { emitToUser } = require('../notifications');

const router = express.Router();
router.use(requireAuth);

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase();
}

function generateCode() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    const exists = db.prepare('SELECT id FROM rooms WHERE code = ?').get(code);
    if (!exists) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8);
}

function getRoomByCode(code) {
  return db.prepare('SELECT * FROM rooms WHERE code = ?').get(normalizeCode(code));
}

function getMembership(roomId, userId) {
  return db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(roomId, userId);
}

// Équipe la moins remplie (à égalité, la première) pour équilibrer les parties.
function pickTeam(room) {
  const counts = Array.from({ length: room.team_count }, (_, team) => ({
    team,
    count: db.prepare('SELECT COUNT(*) AS c FROM room_players WHERE room_id = ? AND team = ?').get(room.id, team).c,
  })).sort((a, b) => a.count - b.count || a.team - b.team);
  return counts[0].team;
}

// Ajoute un joueur dans l'équipe la moins remplie ; renvoie false si le salon est complet.
function addMember(room, userId) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM room_players WHERE room_id = ?').get(room.id).c;
  if (count >= room.max_players) return false;
  db.prepare('INSERT INTO room_players (room_id, user_id, team, score, joined_at) VALUES (?, ?, ?, 0, ?)').run(room.id, userId, pickTeam(room), nowIso());
  return true;
}

function roomSummary(room) {
  const host = db.prepare('SELECT display_name FROM users WHERE id = ?').get(room.host_id);
  const players = db.prepare('SELECT COUNT(*) AS c FROM room_players WHERE room_id = ?').get(room.id).c;
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    hostId: room.host_id,
    hostName: host?.display_name || 'Hôte',
    teamCount: room.team_count,
    teamNames: parseJson(room.team_names, []),
    maxPlayers: room.max_players,
    status: room.status,
    playerCount: players,
    result: room.result ? parseJson(room.result, null) : null,
    createdAt: room.created_at,
    finishedAt: room.finished_at,
  };
}

/* --------------------------------- Liste --------------------------------- */

router.get('/my', (req, res) => {
  const rooms = db
    .prepare(
      `SELECT r.* FROM rooms r JOIN room_players rp ON rp.room_id = r.id
       WHERE rp.user_id = ?
       ORDER BY CASE r.status WHEN 'playing' THEN 0 WHEN 'lobby' THEN 1 ELSE 2 END, r.created_at DESC
       LIMIT 20`
    )
    .all(req.user.id);
  res.json({ rooms: rooms.map(roomSummary) });
});

function listPendingInvites(userId) {
  const rows = db
    .prepare(
      `SELECT ri.id, ri.created_at AS invited_at, r.code, r.name, r.status AS room_status, r.team_count,
              r.team_names, u.display_name AS host_name,
              (SELECT COUNT(*) FROM room_players rp WHERE rp.room_id = r.id) AS player_count
       FROM room_invites ri
       JOIN rooms r ON r.id = ri.room_id
       JOIN users u ON u.id = ri.invited_by
       WHERE ri.user_id = ? AND ri.status = 'pending' AND r.status = 'lobby'
       ORDER BY ri.created_at DESC`
    )
    .all(userId);
  return rows.map((r) => ({
    id: r.id,
    invitedAt: r.invited_at,
    code: r.code,
    name: r.name,
    hostName: r.host_name,
    teamCount: r.team_count,
    teamNames: parseJson(r.team_names, []),
    playerCount: r.player_count,
    roomStatus: r.room_status,
  }));
}

// Pousse la liste à jour des invitations en attente au joueur connecté.
function pushInvites(userId) {
  const invites = listPendingInvites(userId);
  emitToUser(userId, 'room:invites', { invites });
  return invites;
}

// Nouvelle invitation : toast ciblé + liste complète à jour.
function notifyNewInvite(userId, roomCode) {
  const invites = listPendingInvites(userId);
  const invite = invites.find((item) => item.code === roomCode) || null;
  if (invite) emitToUser(userId, 'room:invite', { invite });
  emitToUser(userId, 'room:invites', { invites });
}

function pendingInviteeIds(roomId) {
  return db
    .prepare("SELECT DISTINCT user_id FROM room_invites WHERE room_id = ? AND status = 'pending'")
    .all(roomId)
    .map((row) => row.user_id);
}

router.get('/invites', (req, res) => {
  res.json({ invites: listPendingInvites(req.user.id) });
});

/* -------------------------------- Création -------------------------------- */

router.post('/', (req, res) => {
  const name = cleanString(req.body?.name, 45);
  const teamCount = Number(req.body?.teamCount);
  const maxPlayers = Number(req.body?.maxPlayers) || 8;
  if (name.length < 3 || name.length > 40) return res.status(400).json({ error: 'Le nom du salon doit contenir 3 à 40 caractères.' });
  if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount > 4) return res.status(400).json({ error: 'Choisis entre 2 et 4 équipes.' });
  if (!Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 12) return res.status(400).json({ error: 'Le salon doit accepter entre 2 et 12 joueurs.' });

  const defaults = ['Néon Squad', 'Cyber Wolves', 'Pixel Pulse', 'Vortex'];
  const teamNames = defaults.slice(0, teamCount);
  const code = generateCode();
  const now = nowIso();
  const result = db
    .prepare(
      `INSERT INTO rooms (code, name, host_id, team_count, team_names, max_players, status, current_round, result, created_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, 'lobby', 0, NULL, ?, NULL)`
    )
    .run(code, name, req.user.id, teamCount, JSON.stringify(teamNames), maxPlayers, now);
  const roomId = Number(result.lastInsertRowid);
  db.prepare('INSERT INTO room_players (room_id, user_id, team, score, joined_at) VALUES (?, ?, 0, 0, ?)').run(roomId, req.user.id, now);
  res.status(201).json({ room: buildRoomStateByCode(code) });
});

router.post('/join', (req, res) => {
  const room = getRoomByCode(req.body?.code);
  if (!room) return res.status(404).json({ error: 'Aucun salon ne correspond à ce code.' });
  if (room.status === 'finished') return res.status(409).json({ error: 'Cette partie est déjà terminée.' });

  const existing = getMembership(room.id, req.user.id);
  if (existing) {
    db.prepare("UPDATE room_invites SET status = 'accepted' WHERE room_id = ? AND user_id = ? AND status = 'pending'").run(room.id, req.user.id);
    pushInvites(req.user.id);
    return res.json({ room: buildRoomStateByCode(room.code) });
  }
  if (room.status !== 'lobby') return res.status(409).json({ error: 'La partie a déjà commencé. Attends la prochaine session !' });

  if (!addMember(room, req.user.id)) return res.status(409).json({ error: 'Ce salon est complet.' });
  db.prepare("UPDATE room_invites SET status = 'accepted' WHERE room_id = ? AND user_id = ? AND status = 'pending'").run(room.id, req.user.id);
  pushInvites(req.user.id);
  broadcastRoom(room.code);
  res.json({ room: buildRoomStateByCode(room.code) });
});

router.post('/invites/:id/respond', (req, res) => {
  const inviteId = parseInt(req.params.id, 10);
  const accept = Boolean(req.body?.accept);
  const invite = db.prepare('SELECT * FROM room_invites WHERE id = ? AND user_id = ?').get(inviteId, req.user.id);
  if (!invite) return res.status(404).json({ error: 'Invitation introuvable.' });
  if (invite.status !== 'pending') {
    pushInvites(req.user.id);
    return res.status(409).json({ error: 'Cette invitation a déjà été traitée.' });
  }
  if (!accept) {
    db.prepare("UPDATE room_invites SET status = 'declined' WHERE id = ?").run(invite.id);
    pushInvites(req.user.id);
    return res.json({ ok: true, room: null });
  }
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(invite.room_id);
  if (!room || room.status !== 'lobby') {
    db.prepare("UPDATE room_invites SET status = 'declined' WHERE id = ?").run(invite.id);
    pushInvites(req.user.id);
    return res.status(409).json({ error: 'Ce salon n’accepte plus de joueurs.' });
  }
  const existing = getMembership(room.id, req.user.id);
  if (!existing && !addMember(room, req.user.id)) return res.status(409).json({ error: 'Ce salon est complet.' });
  db.prepare("UPDATE room_invites SET status = 'accepted' WHERE id = ?").run(invite.id);
  pushInvites(req.user.id);
  broadcastRoom(room.code);
  res.json({ ok: true, room: buildRoomStateByCode(room.code) });
});

/* ------------------------------ Salon (membre) ------------------------------ */

router.get('/:code', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  if (!getMembership(room.id, req.user.id)) return res.status(403).json({ error: 'Tu n’es pas membre de ce salon.' });
  const state = buildRoomStateByCode(room.code);
  if (!state) return res.status(404).json({ error: 'Salon introuvable.' });
  res.json({ room: state });
});

router.post('/:code/invite', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Seul l’hôte peut inviter des joueurs.' });
  if (room.status !== 'lobby') return res.status(409).json({ error: 'Les invitations sont fermées : la partie a commencé.' });
  const targetId = parseInt(req.body?.userId, 10);
  if (!targetId || targetId === req.user.id) return res.status(400).json({ error: 'Choisis un autre joueur.' });
  const target = db.prepare('SELECT id, display_name, banned FROM users WHERE id = ?').get(targetId);
  if (!target || target.banned) return res.status(404).json({ error: 'Joueur introuvable.' });
  if (getMembership(room.id, targetId)) return res.status(409).json({ error: 'Ce joueur est déjà dans le salon.' });
  const existing = db.prepare('SELECT * FROM room_invites WHERE room_id = ? AND user_id = ?').get(room.id, targetId);
  if (existing && existing.status === 'pending') return res.status(409).json({ error: 'Une invitation est déjà en attente pour ce joueur.' });
  if (existing) {
    db.prepare("UPDATE room_invites SET status = 'pending', invited_by = ?, created_at = ? WHERE id = ?").run(req.user.id, nowIso(), existing.id);
  } else {
    db.prepare("INSERT INTO room_invites (room_id, user_id, invited_by, status, created_at) VALUES (?, ?, ?, 'pending', ?)").run(room.id, targetId, req.user.id, nowIso());
  }
  notifyNewInvite(targetId, room.code);
  res.status(201).json({ ok: true, message: `Invitation envoyée à ${target.display_name}.` });
});

router.patch('/:code/teams', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Seul l’hôte peut modifier les équipes.' });
  if (room.status !== 'lobby') return res.status(409).json({ error: 'Les équipes sont verrouillées pendant la partie.' });
  const names = req.body?.teamNames;
  if (!Array.isArray(names) || names.length !== room.team_count) return res.status(400).json({ error: `Il faut ${room.team_count} noms d’équipe.` });
  const clean = names.map((n) => cleanString(n, 20));
  if (clean.some((n) => n.length < 1 || n.length > 20)) return res.status(400).json({ error: 'Chaque nom d’équipe doit contenir 1 à 20 caractères.' });
  db.prepare('UPDATE rooms SET team_names = ? WHERE id = ?').run(JSON.stringify(clean), room.id);
  broadcastRoom(room.code);
  res.json({ ok: true, room: buildRoomStateByCode(room.code) });
});

router.patch('/:code/players/:userId/team', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Seul l’hôte peut déplacer les joueurs.' });
  if (room.status !== 'lobby') return res.status(409).json({ error: 'Les équipes sont verrouillées pendant la partie.' });
  const targetId = parseInt(req.params.userId, 10);
  const team = Number(req.body?.team);
  if (!Number.isInteger(team) || team < 0 || team >= room.team_count) return res.status(400).json({ error: 'Équipe invalide.' });
  if (!getMembership(room.id, targetId)) return res.status(404).json({ error: 'Ce joueur n’est pas dans le salon.' });
  db.prepare('UPDATE room_players SET team = ? WHERE room_id = ? AND user_id = ?').run(team, room.id, targetId);
  broadcastRoom(room.code);
  res.json({ ok: true, room: buildRoomStateByCode(room.code) });
});

router.delete('/:code/players/:userId', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Seul l’hôte peut retirer un joueur.' });
  if (room.status !== 'lobby') return res.status(409).json({ error: 'Impossible de retirer un joueur pendant la partie.' });
  const targetId = parseInt(req.params.userId, 10);
  if (targetId === req.user.id) return res.status(400).json({ error: 'Utilise « Quitter le salon » pour partir.' });
  const membership = getMembership(room.id, targetId);
  if (!membership) return res.status(404).json({ error: 'Ce joueur n’est pas dans le salon.' });
  db.prepare('DELETE FROM room_players WHERE room_id = ? AND user_id = ?').run(room.id, targetId);
  broadcastRoom(room.code);
  res.json({ ok: true, room: buildRoomStateByCode(room.code) });
});

router.post('/:code/start', (req, res) => {
  const outcome = startRoomGame(req.params.code, req.user.id);
  if (outcome.error) return res.status(outcome.error.status).json({ error: outcome.error.message });
  const room = getRoomByCode(req.params.code);
  if (room) {
    // Les invitations en attente sont closes quand la partie démarre.
    const invitees = pendingInviteeIds(room.id);
    db.prepare("UPDATE room_invites SET status = 'declined' WHERE room_id = ? AND status = 'pending'").run(room.id);
    for (const inviteeId of invitees) pushInvites(inviteeId);
  }
  res.json({ ok: true, room: buildRoomStateByCode(normalizeCode(req.params.code)) });
});

router.post('/:code/restart', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Seul l’hôte peut relancer une partie.' });
  if (room.status !== 'finished') return res.status(409).json({ error: 'La partie n’est pas terminée.' });
  cancelActiveGame(room.code);
  db.prepare("UPDATE rooms SET status = 'lobby', current_round = 0, result = NULL, finished_at = NULL WHERE id = ?").run(room.id);
  db.prepare('UPDATE room_players SET score = 0 WHERE room_id = ?').run(room.id);
  broadcastRoom(room.code);
  res.json({ ok: true, room: buildRoomStateByCode(room.code) });
});

router.post('/:code/leave', (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Salon introuvable.' });
  const membership = getMembership(room.id, req.user.id);
  if (!membership) return res.status(404).json({ error: 'Tu n’es pas membre de ce salon.' });
  if (room.status === 'playing') return res.status(409).json({ error: 'Impossible de quitter une partie en cours.' });

  const remaining = db
    .prepare('SELECT user_id FROM room_players WHERE room_id = ? AND user_id != ? ORDER BY joined_at ASC, user_id ASC')
    .all(room.id, req.user.id);
  db.prepare('DELETE FROM room_players WHERE room_id = ? AND user_id = ?').run(room.id, req.user.id);

  if (remaining.length === 0) {
    const invitees = pendingInviteeIds(room.id);
    cancelActiveGame(room.code);
    db.prepare('DELETE FROM rooms WHERE id = ?').run(room.id);
    for (const inviteeId of invitees) pushInvites(inviteeId);
    return res.json({ ok: true, room: null });
  }
  if (room.host_id === req.user.id) {
    db.prepare('UPDATE rooms SET host_id = ? WHERE id = ?').run(remaining[0].user_id, room.id);
  }
  broadcastRoom(room.code);
  res.json({ ok: true, room: buildRoomStateByCode(room.code) });
});

module.exports = router;
