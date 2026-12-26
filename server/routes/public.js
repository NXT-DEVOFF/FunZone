const express = require('express');
const { db } = require('../db');
const { levelInfo } = require('../game');
const { getDiscordConfig } = require('../auth');
const { getEquippedItems } = require('../shop');

const router = express.Router();

router.get('/overview', (req, res) => {
  const players = db.prepare('SELECT COUNT(*) AS c FROM users WHERE banned = 0').get().c;
  const quizPlays = db.prepare('SELECT COUNT(*) AS c FROM quiz_attempts').get().c;
  const miniPlays = db.prepare('SELECT COUNT(*) AS c FROM mini_game_plays').get().c;
  const blindPlays = db.prepare('SELECT COUNT(*) AS c FROM blind_plays').get().c;
  const spins = db.prepare('SELECT COUNT(*) AS c FROM roulette_spins').get().c;
  const teamGames = db.prepare("SELECT COUNT(*) AS c FROM rooms WHERE status = 'finished'").get().c;
  const challenges = db.prepare('SELECT COUNT(*) AS c FROM challenges WHERE active = 1').get().c;

  // Données publiques minimales : aucune information de compte (e-mail, Discord, bio…).
  const topPlayers = db
    .prepare('SELECT id, username, display_name, avatar_url, equipped_title_id, equipped_color_id, equipped_frame_id, xp, points FROM users WHERE banned = 0 ORDER BY xp DESC, points DESC, id ASC LIMIT 3')
    .all()
    .map((row, i) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url || null,
      xp: row.xp,
      points: row.points,
      rank: i + 1,
      equipped: getEquippedItems(row),
      ...levelInfo(row.xp),
    }));

  res.json({
    stats: {
      players,
      gamesPlayed: quizPlays + miniPlays + blindPlays + spins + teamGames,
      challenges,
      quizzes: db.prepare('SELECT COUNT(*) AS c FROM quizzes WHERE active = 1').get().c,
    },
    topPlayers,
    discordInviteUrl: getDiscordConfig(req).inviteUrl,
  });
});

module.exports = router;
