'use strict';

const { profileMessage, leaderboardMessage, challengesMessage, notLinkedMessage, linkedMessage } = require('./embeds');

const PERIOD_CHOICES = [
  { name: 'Général (depuis toujours)', value: 'all' },
  { name: 'Semaine en cours', value: 'week' },
  { name: 'Mois en cours', value: 'month' },
];

const COMMANDS = [
  {
    name: 'profil',
    type: 1,
    description: 'Affiche ton profil FUNZONE ou celui d’un membre du serveur.',
    options: [
      { type: 6, name: 'membre', description: 'Voir le profil d’un autre membre (facultatif).', required: false },
    ],
  },
  {
    name: 'classement',
    type: 1,
    description: 'Affiche le top 10 du classement FUNZONE.',
    options: [
      {
        type: 3,
        name: 'periode',
        description: 'Période du classement (général par défaut).',
        required: false,
        choices: PERIOD_CHOICES,
      },
    ],
  },
  {
    name: 'defis',
    type: 1,
    description: 'Affiche tes défis FUNZONE actifs et leur progression.',
    options: [],
  },
  {
    name: 'lier',
    type: 1,
    description: 'Lie ton compte Discord à ton compte FUNZONE avec un code.',
    options: [
      {
        type: 3,
        name: 'code',
        description: 'Code généré sur ton profil FUNZONE (valable 10 minutes).',
        required: true,
        min_length: 6,
        max_length: 16,
      },
    ],
  },
];

const EPHEMERAL_COMMANDS = new Set(['defis', 'lier']);
const USER_FACING_API_CODES = new Set(['invalid_code', 'discord_already_linked', 'banned']);

function optionValue(interaction, name) {
  const options = interaction?.data?.options || [];
  const found = options.find((option) => option.name === name);
  return found ? found.value : undefined;
}

function actorDiscord(interaction) {
  const user = interaction?.member?.user || interaction?.user || {};
  const id = user.id || null;
  const avatarUrl = user.avatar && id ? `https://cdn.discordapp.com/avatars/${id}/${user.avatar}.png?size=160` : null;
  return { id, username: user.username || null, globalName: user.global_name || null, avatarUrl };
}

function isEphemeralCommand(name) {
  return EPHEMERAL_COMMANDS.has(name);
}

function normalizeLinkCode(value) {
  return String(value || '').toUpperCase().replace(/[\s-]/g, '');
}

async function runCommand(interaction, { api, config }) {
  const name = interaction?.data?.name;
  const discordUser = actorDiscord(interaction);
  const selfId = discordUser.id;

  switch (name) {
    case 'profil': {
      const requested = optionValue(interaction, 'membre');
      const targetId = requested ? String(requested) : selfId ? String(selfId) : null;
      if (!targetId) return { content: 'Impossible d’identifier le membre.' };
      const member = await api.getMember(targetId);
      if (!member) return notLinkedMessage({ siteUrl: config.siteUrl, forOther: targetId !== String(selfId) });
      return profileMessage(member, { siteUrl: config.siteUrl });
    }
    case 'classement': {
      const requested = optionValue(interaction, 'periode');
      const period = ['all', 'week', 'month'].includes(requested) ? requested : 'all';
      const data = await api.getLeaderboard(period, 10);
      return leaderboardMessage(data, { siteUrl: config.siteUrl, limit: 10 });
    }
    case 'defis': {
      if (!selfId) return { content: 'Impossible d’identifier ton compte Discord.' };
      const data = await api.getChallenges(selfId);
      if (!data) return notLinkedMessage({ siteUrl: config.siteUrl });
      return challengesMessage(data, { siteUrl: config.siteUrl });
    }
    case 'lier': {
      if (!selfId) return { content: 'Impossible d’identifier ton compte Discord.' };
      const code = normalizeLinkCode(optionValue(interaction, 'code'));
      if (!code) return { content: 'Indique ton code de liaison : `/lier code:XXXXXXXX`.' };
      const result = await api.linkAccount({
        code,
        discordId: selfId,
        discordUsername: discordUser.username,
        avatarUrl: discordUser.avatarUrl,
      });
      return linkedMessage(result);
    }
    default:
      return { content: 'Commande inconnue. Utilise `/profil`, `/classement`, `/defis` ou `/lier`.' };
  }
}

function isUserFacingError(err) {
  return Boolean(err?.code) && (USER_FACING_API_CODES.has(err.code) || err.code === 'network');
}

function friendlyErrorMessage(err) {
  if (isUserFacingError(err)) return err.message;
  return 'Oups, une erreur est survenue en contactant FUNZONE. Réessaie dans un instant.';
}

async function handleInteraction(interaction, deps) {
  if (!interaction || interaction.type !== 2 || !interaction.data) return;
  const name = interaction.data.name || 'inconnue';
  const { discord, logger = console } = deps;

  try {
    await discord.deferInteraction(interaction, isEphemeralCommand(name));
  } catch (err) {
    logger.error(`[bot] Impossible d’accuser réception de /${name} : ${err.message}`);
    return;
  }

  try {
    const payload = await runCommand(interaction, deps);
    await discord.editOriginalResponse(interaction, payload);
  } catch (err) {
    if (isUserFacingError(err)) {
      logger.warn(`[bot] /${name} : ${err.message}`);
    } else {
      logger.error(`[bot] Erreur sur /${name} : ${err?.message || err}`);
    }
    try {
      await discord.editOriginalResponse(interaction, { content: friendlyErrorMessage(err) });
    } catch (editErr) {
      logger.error(`[bot] Impossible d’envoyer la réponse de /${name} : ${editErr.message}`);
    }
  }
}

module.exports = {
  COMMANDS,
  PERIOD_CHOICES,
  EPHEMERAL_COMMANDS,
  optionValue,
  actorDiscord,
  isEphemeralCommand,
  normalizeLinkCode,
  runCommand,
  handleInteraction,
  friendlyErrorMessage,
};
