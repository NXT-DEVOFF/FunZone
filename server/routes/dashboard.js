const express = require('express');
const { db, startOfWeek } = require('../db');
const { serializeUser, getChallengesForUser, getRankAllTime } = require('../game');
const { getDiscordConfig } = require('../auth');

const router = express.Router();

router.get('/', (req, res) => {
  const userId = req.user.id;
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const user = serializeUser(userRow, { includeEmail: true });

  const challenges = getChallengesForUser(userId).filter((c) => c.scope !== 'community');
  challenges.sort((a, b) => {
    if (a.claimable !== b.claimable) return a.claimable ? -1 : 1;
    if (a.claimed !== b.claimed) return a.claimed ? 1 : -1;
    const order = { daily: 0, weekly: 1 };
    return order[a.scope] - order[b.scope] || a.id - b.id;
  });

  const topPlayers = db
    .prepare('SELECT * FROM users WHERE banned = 0 ORDER BY xp DESC, points DESC, id ASC LIMIT 5')
    .all()
    .map((row, i) => {
      const s = serializeUser(row);
      return { ...s, rank: i + 1 };
    });

  const rank = getRankAllTime(userId);
  const weeklyXp = db
    .prepare('SELECT COALESCE(SUM(xp), 0) AS xp FROM point_transactions WHERE user_id = ? AND created_at >= ?')
    .get(userId, startOfWeek().toISOString()).xp;

  const quizCount = db.prepare('SELECT COUNT(*) AS c FROM quizzes WHERE active = 1').get().c;
  const trackCount = db.prepare('SELECT COUNT(*) AS c FROM blind_tracks WHERE active = 1').get().c;
  const activeGames = db.prepare('SELECT COUNT(*) AS c FROM mini_games WHERE active = 1').get().c;
  const maxSlice = db.prepare('SELECT COALESCE(MAX(points), 0) AS p FROM roulette_slices WHERE active = 1').get();

  const popular = [
    { key: 'quiz', title: 'Quiz', description: 'Teste ta culture gaming', stat: `${quizCount} quiz`, route: '/quiz', icon: 'brain', tone: 'violet' },
    { key: 'blindtest', title: 'Blind Test', description: 'Reconnais les extraits', stat: `${trackCount} extraits`, route: '/blind-test', icon: 'music', tone: 'cyan' },
    { key: 'mini-games', title: 'Mini-jeux', description: '5 défis express', stat: `${activeGames} jeux actifs`, route: '/mini-jeux', icon: 'gamepad', tone: 'blue' },
    { key: 'roulette', title: 'Roulette', description: 'Tente ta chance', stat: `jusqu’à ${maxSlice.p} pts`, route: '/roulette', icon: 'circle', tone: 'pink' },
  ];

  const invites = db
    .prepare(
      `SELECT COUNT(*) AS c FROM room_invites ri JOIN rooms r ON r.id = ri.room_id
       WHERE ri.user_id = ? AND ri.status = 'pending' AND r.status = 'lobby'`
    )
    .get(userId).c;

  const recentActivity = db
    .prepare('SELECT id, points, xp, reason, category, created_at FROM point_transactions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 4')
    .all(userId)
    .map((t) => ({ id: t.id, points: t.points, xp: t.xp, reason: t.reason, category: t.category, createdAt: t.created_at }));

  res.json({
    user,
    rank,
    weeklyXp,
    challenges,
    topPlayers,
    popular,
    invites,
    recentActivity,
    discordInviteUrl: getDiscordConfig(req).inviteUrl,
  });
});

module.exports = router;
