'use strict';

const COLORS = {
  violet: 0x7c3aed,
  cyan: 0x22d3ee,
  green: 0x22c55e,
  amber: 0xf59e0b,
};

const PERIOD_TITLES = {
  all: 'Classement général',
  week: 'Classement de la semaine',
  month: 'Classement du mois',
};

const PERIOD_DETAIL = {
  all: 'depuis toujours',
  week: 'cette semaine',
  month: 'ce mois-ci',
};

const SCOPE_LABELS = {
  daily: 'Quotidiens',
  weekly: 'Hebdomadaires',
  community: 'Communautaire',
};

function formatNumber(value) {
  return new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
}

function escapeMarkdown(text) {
  return String(text ?? '').replace(/([*_`~>|\\])/g, '\\$1');
}

function truncate(text, max = 1024) {
  const value = String(text ?? '');
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function profileUrl(siteUrl, user) {
  return `${siteUrl}/profil/${user.id}`;
}

function profileMessage(member, { siteUrl }) {
  const { user, rank, stats } = member;
  const fields = [
    {
      name: 'Niveau',
      value: `**${user.level}** · ${formatNumber(user.xpIntoLevel)} / ${formatNumber(user.xpForNext)} XP (${user.xpProgress} %)`,
      inline: true,
    },
    {
      name: 'Classement général',
      value: rank ? `**#${rank.rank}** / ${formatNumber(rank.total)}` : '—',
      inline: true,
    },
    {
      name: 'Points FUNZONE',
      value: `**${formatNumber(user.points)}** pts · ${formatNumber(user.xp)} XP`,
      inline: true,
    },
    {
      name: 'Statistiques',
      value: [
        `Quiz joués : **${formatNumber(stats.quizzesPlayed)}**`,
        `Mini-jeux joués : **${formatNumber(stats.miniGamesPlayed)}**`,
        `Blind Test joués : **${formatNumber(stats.blindPlays)}**`,
        `Parties en équipe : **${formatNumber(stats.teamGames)}**`,
        `Défis réclamés : **${formatNumber(stats.challengesClaimed)}**`,
      ].join('\n'),
      inline: false,
    },
  ];

  const embed = {
    color: COLORS.violet,
    author: { name: `Profil FUNZONE de ${user.displayName}` },
    title: `${user.displayName} (@${user.username})`,
    url: profileUrl(siteUrl, user),
    description: `${user.discordId ? `Compte Discord : <@${user.discordId}>` : 'Compte Discord lié'}${user.bio ? `\n${truncate(user.bio, 300)}` : ''}`,
    fields,
    footer: { text: 'FUNZONE · /profil' },
    timestamp: new Date().toISOString(),
  };
  if (user.avatarUrl && /^https?:\/\//i.test(user.avatarUrl)) embed.thumbnail = { url: user.avatarUrl };
  return { embeds: [embed] };
}

function leaderboardMessage(data, { siteUrl, limit = 10 }) {
  const period = PERIOD_TITLES[data.period] ? data.period : 'all';
  const rows = Array.isArray(data.leaderboard) ? data.leaderboard.slice(0, limit) : [];
  const title = PERIOD_TITLES[period];

  if (!rows.length) {
    return {
      embeds: [
        {
          color: COLORS.cyan,
          title,
          description: 'Aucun joueur classé pour le moment. Sois le premier à marquer des points sur FUNZONE !',
          url: `${siteUrl}/classement`,
          footer: { text: 'FUNZONE · /classement' },
        },
      ],
    };
  }

  const medals = ['🥇', '🥈', '🥉'];
  const lines = rows.map((player) => {
    const medal = medals[player.rank - 1] || `**#${player.rank}**`;
    const name = `**${escapeMarkdown(player.displayName)}**`;
    const detail =
      period === 'all'
        ? `${formatNumber(player.points)} pts · ${formatNumber(player.xp)} XP`
        : `+${formatNumber(player.periodXp)} XP · +${formatNumber(player.periodPoints)} pts ${PERIOD_DETAIL[period]}`;
    return `${medal} ${name} · Niv. ${player.level} — ${detail}`;
  });

  return {
    embeds: [
      {
        color: COLORS.cyan,
        title,
        description: truncate(lines.join('\n'), 4096),
        url: `${siteUrl}/classement`,
        footer: { text: `FUNZONE · /classement · ${rows.length} joueur${rows.length > 1 ? 's' : ''}` },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

function challengeLine(challenge) {
  const state = challenge.claimed ? '✅' : challenge.claimable ? '🎁' : challenge.completed ? '✔️' : '⏳';
  const suffix = challenge.claimed ? ' · réclamé' : challenge.claimable ? ' · **à réclamer sur FUNZONE**' : '';
  return `${state} **${escapeMarkdown(challenge.title)}** — ${formatNumber(challenge.progress)}/${formatNumber(challenge.target)} · +${challenge.rewardPoints} pts / +${challenge.rewardXp} XP${suffix}`;
}

function challengesMessage(data, { siteUrl }) {
  const list = Array.isArray(data.challenges) ? data.challenges : [];
  const title = `Défis de ${data.user.displayName}`;

  if (!list.length) {
    return {
      embeds: [
        {
          color: COLORS.amber,
          title: 'Défis FUNZONE',
          description: 'Aucun défi actif pour le moment. Reviens plus tard !',
          url: `${siteUrl}/defis`,
        },
      ],
    };
  }

  const fields = ['daily', 'weekly', 'community']
    .map((scope) => ({ scope, items: list.filter((challenge) => challenge.scope === scope) }))
    .filter((group) => group.items.length)
    .map((group) => ({
      name: SCOPE_LABELS[group.scope] || group.scope,
      value: truncate(group.items.map(challengeLine).join('\n'), 1024),
      inline: false,
    }));

  const claimable = list.filter((challenge) => challenge.claimable).length;
  const description =
    claimable > 0
      ? `🎁 **${claimable}** défi${claimable > 1 ? 's' : ''} prêt${claimable > 1 ? 's' : ''} à réclamer sur FUNZONE.`
      : 'Progresse dans tes défis en jouant sur FUNZONE, puis réclame tes récompenses sur le site.';

  return {
    embeds: [
      {
        color: COLORS.amber,
        title,
        description,
        url: `${siteUrl}/defis`,
        fields,
        footer: { text: 'FUNZONE · /defis' },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

function notLinkedMessage({ siteUrl, forOther = false } = {}) {
  if (forOther) {
    return {
      content: `Ce membre n’a pas encore lié son compte Discord à FUNZONE. Il peut le faire sur ${siteUrl}/profil : générer un code puis taper \`/lier code:<code>\` ici.`,
    };
  }
  return {
    content: `Aucun compte FUNZONE n’est lié à ton compte Discord.\nOuvre ton profil sur ${siteUrl}/profil, génère un code de liaison, puis tape \`/lier code:<ton code>\` ici.`,
  };
}

function linkedMessage(result) {
  const user = result.user;
  return {
    content: `✅ Ton compte Discord est lié à **${escapeMarkdown(user.displayName)}** (@${user.username}).\nTu peux maintenant utiliser \`/profil\`, \`/classement\` et \`/defis\`.`,
    embeds: [
      {
        color: COLORS.green,
        title: 'Compte Discord lié',
        fields: [
          { name: 'Compte FUNZONE', value: `${escapeMarkdown(user.displayName)} (@${user.username})`, inline: true },
          { name: 'Niveau', value: `${user.level} · ${formatNumber(user.points)} pts`, inline: true },
        ],
        footer: { text: 'FUNZONE · /lier' },
      },
    ],
  };
}

function weeklyRecapMessage(data, { siteUrl }) {
  const rows = Array.isArray(data.leaderboard) ? data.leaderboard.slice(0, 5) : [];
  const medals = ['🥇', '🥈', '🥉'];
  const description = rows.length
    ? rows
        .map(
          (player) =>
            `${medals[player.rank - 1] || `**#${player.rank}**`} **${escapeMarkdown(player.displayName)}** · Niv. ${player.level} — +${formatNumber(player.periodXp)} XP · +${formatNumber(player.periodPoints)} pts`
        )
        .join('\n')
    : 'Aucune activité enregistrée cette semaine. Lance-toi sur FUNZONE et prends la tête du classement !';

  return {
    content: '🏆 **Récap de la semaine FUNZONE**',
    embeds: [
      {
        color: COLORS.violet,
        title: 'Top de la semaine',
        url: `${siteUrl}/classement`,
        description,
        fields: [
          {
            name: 'Envie de grimper ?',
            value: `Joue sur [FUNZONE](${siteUrl}) et réclame tes défis. Tape \`/classement\` ou \`/defis\` dans Discord.`,
            inline: false,
          },
        ],
        footer: { text: 'Récap automatique · FUNZONE' },
        timestamp: new Date().toISOString(),
      },
    ],
    allowedMentions: { parse: [] },
  };
}

function welcomeMessage(member, { siteUrl, guildName } = {}) {
  const name = member.displayName || 'nouveau membre';
  return {
    content: `👋 Bienvenue <@${member.id}>${guildName ? ` sur **${escapeMarkdown(guildName)}**` : ''} !`,
    embeds: [
      {
        color: COLORS.cyan,
        title: 'Bienvenue dans l’arène FUNZONE',
        description: `Prépare-toi à jouer : quiz, mini-jeux, défis et classements t’attendent sur FUNZONE.\n\n1. Crée ton compte sur [FUNZONE](${siteUrl}).\n2. Lie ton compte Discord avec \`/lier code:<ton code>\` (code à générer sur ton profil).\n3. Tape \`/profil\` pour voir tes statistiques.`,
        footer: { text: 'FUNZONE · Le bot FUNZONE est là pour toi' },
      },
    ],
    allowedMentions: { users: [member.id], parse: [] },
  };
}

module.exports = {
  COLORS,
  PERIOD_TITLES,
  SCOPE_LABELS,
  formatNumber,
  escapeMarkdown,
  truncate,
  profileMessage,
  leaderboardMessage,
  challengesMessage,
  notLinkedMessage,
  linkedMessage,
  weeklyRecapMessage,
  welcomeMessage,
  // Exporté pour les tests de mise en forme.
  _internals: { challengeLine },
};
