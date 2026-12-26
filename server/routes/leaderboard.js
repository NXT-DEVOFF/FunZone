const express = require('express');
const { db, startOfWeek, startOfMonth } = require('../db');
const { levelInfo } = require('../game');
const { getEquippedItems } = require('../shop');

const router = express.Router();

function entryFromRow(row, rank, periodXp, periodPoints) {
  const li = levelInfo(row.xp);
  return {
    rank,
    user: {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url || null,
      level: li.level,
      xp: row.xp,
      points: row.points,
      equipped: getEquippedItems(row),
    },
    periodXp,
    periodPoints,
  };
}

router.get('/', (req, res) => {
  const period = ['all', 'week', 'month'].includes(req.query.period) ? req.query.period : 'all';
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  let ranked = [];

  if (period === 'all') {
    const rows = db
      .prepare('SELECT id, username, display_name, avatar_url, equipped_title_id, equipped_color_id, equipped_frame_id, xp, points FROM users WHERE banned = 0 ORDER BY xp DESC, points DESC, id ASC')
      .all();
    ranked = rows.map((row, i) => entryFromRow(row, i + 1, row.xp, row.points));
  } else {
    const cutoff = (period === 'week' ? startOfWeek() : startOfMonth()).toISOString();
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.avatar_url, u.equipped_title_id, u.equipped_color_id, u.equipped_frame_id, u.xp, u.points,
                SUM(t.xp) AS period_xp, SUM(t.points) AS period_points
         FROM point_transactions t
         JOIN users u ON u.id = t.user_id
         WHERE t.created_at >= ? AND u.banned = 0
         GROUP BY u.id
         ORDER BY period_xp DESC, period_points DESC, u.id ASC`
      )
      .all(cutoff);
    ranked = rows.map((row, i) => entryFromRow(row, i + 1, row.period_xp, row.period_points));
  }

  const top = ranked.slice(0, limit);
  let me = null;
  if (req.user) {
    const mine = ranked.find((r) => r.user.id === req.user.id);
    if (mine) {
      me = { ...mine, inTop: mine.rank <= limit };
    } else {
      const row = db
        .prepare('SELECT id, username, display_name, avatar_url, equipped_title_id, equipped_color_id, equipped_frame_id, xp, points FROM users WHERE id = ?')
        .get(req.user.id);
      if (row) {
        const li = levelInfo(row.xp);
        me = {
          rank: null,
          inTop: false,
          user: { id: row.id, username: row.username, displayName: row.display_name, avatarUrl: row.avatar_url || null, level: li.level, xp: row.xp, points: row.points, equipped: getEquippedItems(row) },
          periodXp: 0,
          periodPoints: 0,
        };
      }
    }
  }

  res.json({ period, top, me, totalRanked: ranked.length, updatedAt: new Date().toISOString() });
});

module.exports = router;
