const { db, nowIso, periodKeyFor, dateKey, getSetting, transaction } = require('./db');
const { getEquippedItems } = require('./shop');
const { emitToUser, emitToAll } = require('./notifications');

/* ----------------------------- Niveaux & XP ----------------------------- */

function xpNeededForLevel(level) {
  return 100 + (level - 1) * 60;
}

function levelFromXp(xp) {
  let level = 1;
  let remaining = Math.max(0, Number(xp) || 0);
  while (remaining >= xpNeededForLevel(level) && level < 500) {
    remaining -= xpNeededForLevel(level);
    level += 1;
  }
  return { level, current: remaining, needed: xpNeededForLevel(level) };
}

function levelInfo(xp) {
  const info = levelFromXp(xp);
  return {
    level: info.level,
    xpIntoLevel: info.current,
    xpForNext: info.needed,
    xpProgress: Math.min(100, Math.round((info.current / info.needed) * 100)),
  };
}

function serializeUser(row, { includeEmail = false } = {}) {
  if (!row) return null;
  const li = levelInfo(row.xp);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    ...(includeEmail ? { email: row.email } : {}),
    role: row.role,
    xp: row.xp,
    points: row.points,
    banned: Boolean(row.banned),
    isDemo: Boolean(row.is_demo),
    avatarUrl: row.avatar_url || null,
    bio: row.bio || '',
    discordId: row.discord_id || null,
    discordUsername: row.discord_username || null,
    equipped: getEquippedItems(row),
    ...li,
    createdAt: row.created_at,
  };
}

/* ----------------------------- Récompenses ----------------------------- */

function award(userId, { points = 0, xp = 0, reason, category = 'bonus', refType = null, refId = null }) {
  points = Math.trunc(points) || 0;
  xp = Math.trunc(xp) || 0;
  if (points === 0 && xp === 0) return getUserRow(userId);

  return transaction(() => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!user) throw new Error('Utilisateur introuvable');
    const newPoints = Math.max(0, user.points + points);
    const newXp = Math.max(0, user.xp + xp);
    db.prepare('UPDATE users SET points = ?, xp = ? WHERE id = ?').run(newPoints, newXp, userId);
    db.prepare(
      `INSERT INTO point_transactions (user_id, points, xp, reason, category, ref_type, ref_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(userId, newPoints - user.points, newXp - user.xp, reason || 'Récompense', category, refType, refId, nowIso());
    return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  });
}

function getUserRow(userId) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

/* ----------------------------- Défis ----------------------------- */

function ensureCommunityRow(challengeId) {
  db.prepare(
    `INSERT INTO community_progress (challenge_id, progress, updated_at) VALUES (?, 0, ?)
     ON CONFLICT(challenge_id) DO NOTHING`
  ).run(challengeId, nowIso());
}

/**
 * Fait progresser les défis actifs liés à un événement.
 * Retourne la liste des défis mis à jour.
 */
function trackEvent(userId, event, amount = 1) {
  const challenges = db.prepare("SELECT * FROM challenges WHERE active = 1 AND event = ?").all(event);
  if (!challenges.length) return [];
  const updated = [];
  const completedForUser = [];
  const completedForAll = [];

  for (const ch of challenges) {
    if (ch.scope === 'community') {
      ensureCommunityRow(ch.id);
      const beforeRow = db.prepare('SELECT progress FROM community_progress WHERE challenge_id = ?').get(ch.id);
      const before = beforeRow?.progress ?? 0;
      db.prepare(
        `UPDATE community_progress
         SET progress = MIN(?, progress + ?), updated_at = ?
         WHERE challenge_id = ?`
      ).run(ch.target, amount, nowIso(), ch.id);
      const afterRow = db.prepare('SELECT progress FROM community_progress WHERE challenge_id = ?').get(ch.id);
      const after = Math.min(ch.target, afterRow?.progress ?? 0);
      updated.push({ challengeId: ch.id, scope: ch.scope });
      // Mission collective tout juste terminée : tout le monde connecté est prévenu.
      if (before < ch.target && after >= ch.target) {
        completedForAll.push(serializeChallenge(ch, null, { progress: after }));
      }
    } else {
      const key = periodKeyFor(ch.scope);
      const existing = db
        .prepare('SELECT * FROM challenge_progress WHERE user_id = ? AND challenge_id = ? AND period_key = ?')
        .get(userId, ch.id, key);
      const before = existing?.progress ?? 0;
      const next = Math.min(ch.target, before + amount);
      let row;
      if (existing) {
        db.prepare('UPDATE challenge_progress SET progress = ?, updated_at = ? WHERE id = ?').run(next, nowIso(), existing.id);
        row = { ...existing, progress: next };
      } else {
        db.prepare(
          `INSERT INTO challenge_progress (user_id, challenge_id, period_key, progress, claimed, updated_at)
           VALUES (?, ?, ?, ?, 0, ?)`
        ).run(userId, ch.id, key, next, nowIso());
        row = { progress: next, claimed: 0 };
      }
      updated.push({ challengeId: ch.id, scope: ch.scope, periodKey: key });
      // Défi personnel tout juste terminé : notification en direct au joueur concerné.
      if (before < ch.target && next >= ch.target) {
        completedForUser.push(serializeChallenge(ch, row, null));
      }
    }
  }

  for (const challenge of completedForUser) emitToUser(userId, 'challenge:completed', { challenge });
  for (const challenge of completedForAll) emitToAll('challenge:completed', { challenge });
  return updated;
}

function serializeChallenge(ch, progressRow, communityRow) {
  const community = ch.scope === 'community';
  const progress = Math.min(ch.target, community ? (communityRow?.progress ?? 0) : (progressRow?.progress ?? 0));
  const claimed = Boolean(progressRow?.claimed);
  const completed = progress >= ch.target;
  return {
    id: ch.id,
    title: ch.title,
    description: ch.description,
    scope: ch.scope,
    event: ch.event,
    target: ch.target,
    progress,
    rewardPoints: ch.reward_points,
    rewardXp: ch.reward_xp,
    icon: ch.icon,
    completed,
    claimed,
    claimable: completed && !claimed,
  };
}

function getChallengesForUser(userId) {
  const challenges = db.prepare("SELECT * FROM challenges WHERE active = 1 ORDER BY CASE scope WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, id ASC").all();
  const result = [];
  for (const ch of challenges) {
    const key = periodKeyFor(ch.scope);
    const progressRow = db
      .prepare('SELECT * FROM challenge_progress WHERE user_id = ? AND challenge_id = ? AND period_key = ?')
      .get(userId, ch.id, key);
    let communityRow = null;
    if (ch.scope === 'community') {
      communityRow = db.prepare('SELECT * FROM community_progress WHERE challenge_id = ?').get(ch.id);
    }
    result.push(serializeChallenge(ch, progressRow, communityRow));
  }
  return result;
}

/* ----------------------------- Divers ----------------------------- */

function publicUserLite(row) {
  if (!row) return null;
  const li = levelInfo(row.xp);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url || null,
    level: li.level,
    xp: row.xp,
    points: row.points,
    equipped: getEquippedItems(row),
  };
}

function getRankAllTime(userId) {
  const user = db.prepare('SELECT id, xp, points FROM users WHERE id = ?').get(userId);
  if (!user) return null;
  const ahead = db
    .prepare(
      `SELECT COUNT(*) AS c FROM users
       WHERE banned = 0 AND (xp > ? OR (xp = ? AND points > ?) OR (xp = ? AND points = ? AND id < ?))`
    )
    .get(user.xp, user.xp, user.points, user.xp, user.points, user.id);
  const total = db.prepare('SELECT COUNT(*) AS c FROM users WHERE banned = 0').get();
  return { rank: ahead.c + 1, total: total.c };
}

function rouletteDailyLimit() {
  return Math.max(1, parseInt(getSetting('roulette_daily_limit', '5'), 10) || 5);
}

function lastNDates(n, endDate = new Date()) {
  const dates = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(endDate);
    d.setUTCDate(d.getUTCDate() - i);
    dates.push(dateKey(d));
  }
  return dates;
}

module.exports = {
  levelInfo,
  serializeUser,
  award,
  trackEvent,
  getUserRow,
  ensureCommunityRow,
  getChallengesForUser,
  publicUserLite,
  getRankAllTime,
  rouletteDailyLimit,
  lastNDates,
};
