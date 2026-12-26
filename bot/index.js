#!/usr/bin/env node
'use strict';

const path = require('node:path');
const dotenv = require('dotenv');

// Le bot partage le .env du projet (mêmes variables que le site).
dotenv.config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const { loadConfig } = require('./lib/config');
const { createFunzoneApi } = require('./lib/funzone-api');
const { createDiscordRest } = require('./lib/discord-rest');
const { DiscordGateway } = require('./lib/gateway');
const { COMMANDS, handleInteraction } = require('./lib/commands');
const { welcomeMessage } = require('./lib/embeds');
const { createWeeklyRecap } = require('./lib/announcements');

const CHANNEL_NAME_PRIORITY = ['annonces', 'annonces-funzone', 'funzone', 'général', 'general'];
const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

async function main() {
  const args = new Set(process.argv.slice(2));

  let config;
  try {
    config = loadConfig(process.env);
  } catch (err) {
    console.error(`[bot] ${err.message}`);
    process.exit(1);
  }

  if (args.has('--check')) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          tokenConfigured: Boolean(config.token),
          apiUrl: config.apiUrl,
          siteUrl: config.siteUrl,
          applicationId: config.applicationId,
          guildId: config.guildId || '(commandes globales)',
          memberIntent: config.memberIntent,
          intents: config.intents,
          announceChannelId: config.announceChannelId || '(recherche automatique : annonces, funzone, général)',
          welcomeChannelId: config.welcomeChannelId || config.announceChannelId || '(salon d’annonces)',
          weeklyRecap: config.weeklyAnnounce
            ? `${DAY_NAMES[config.weeklyDay - 1]} ${String(config.weeklyHour).padStart(2, '0')} h (${config.timeZone})`
            : 'désactivé',
          commands: COMMANDS.map((command) => `/${command.name}`),
        },
        null,
        2
      )
    );
    return;
  }

  const api = createFunzoneApi({ baseUrl: config.apiUrl, token: config.apiToken });
  const rest = createDiscordRest({ token: config.token });

  let me;
  try {
    me = await rest.getCurrentUser();
  } catch (err) {
    console.error(`[bot] Connexion à Discord impossible : ${err.message}`);
    console.error('[bot] Vérifie DISCORD_BOT_TOKEN (portail développeur Discord → Bot → Reset Token).');
    process.exit(1);
  }
  const applicationId = config.applicationId || me.id;
  console.log(`[bot] Connecté à Discord en tant que ${me.username} (${me.id}).`);

  try {
    const registered = await rest.registerCommands(applicationId, COMMANDS, config.guildId);
    console.log(
      config.guildId
        ? `[bot] ${registered.length} commandes enregistrées sur le serveur ${config.guildId} (disponibles immédiatement).`
        : `[bot] ${registered.length} commandes globales enregistrées (Discord peut mettre jusqu’à 1 h à les afficher ; définis DISCORD_GUILD_ID pour un test immédiat).`
    );
  } catch (err) {
    console.error(`[bot] Enregistrement des commandes impossible : ${err.message}`);
    process.exit(1);
  }

  // Vérification informative de l'API bot FUNZONE : le bot démarre même si le site est momentanément arrêté.
  try {
    const board = await api.getLeaderboard('all', 1);
    console.log(
      `[bot] API FUNZONE joignable sur ${config.apiUrl} (${board.leaderboard?.length || 0} joueur(s) classé(s) vérifié(s) au minimum).`
    );
  } catch (err) {
    console.warn(
      `[bot] API FUNZONE non joignable pour l’instant (${err.message}). Le bot démarre quand même ; vérifie FUNZONE_API_URL et le jeton du bot côté site.`
    );
  }

  const guilds = new Map();
  let resolvedAnnounceChannelId = config.announceChannelId;
  let resolvedWelcomeChannelId = config.welcomeChannelId || null;
  let warnedNoChannel = false;

  function findChannelByName(guild, names) {
    for (const name of names) {
      const found = (guild.channels || []).find(
        (channel) => channel.type === 0 && String(channel.name || '').toLowerCase() === name
      );
      if (found) return found;
    }
    return null;
  }

  function resolveChannels() {
    if (!resolvedAnnounceChannelId) {
      const candidates = config.guildId
        ? [guilds.get(config.guildId)].filter(Boolean)
        : [...guilds.values()];
      for (const guild of candidates) {
        const found = findChannelByName(guild, CHANNEL_NAME_PRIORITY);
        if (found) {
          resolvedAnnounceChannelId = found.id;
          console.log(`[bot] Salon d’annonces détecté : #${found.name} (${found.id}).`);
          break;
        }
      }
    }
    if (!resolvedWelcomeChannelId) resolvedWelcomeChannelId = resolvedAnnounceChannelId || null;
    if (!resolvedAnnounceChannelId && !warnedNoChannel && guilds.size > 0) {
      warnedNoChannel = true;
      console.warn(
        '[bot] Aucun salon d’annonces : définis BOT_ANNOUNCE_CHANNEL_ID (ou nomme un salon « annonces », « funzone » ou « général »). Les messages automatiques sont en pause.'
      );
    }
  }

  const gateway = new DiscordGateway({ token: config.token, intents: config.intents });

  gateway.on('ready', (data) => {
    console.log(`[bot] Passerelle prête : ${data.user?.username} (${data.user?.id}).`);
  });

  gateway.on('fatal', (err) => {
    console.error(`[bot] ${err.message}`);
    shutdown(1);
  });

  gateway.on('dispatch', async (eventName, payload) => {
    try {
      if (eventName === 'GUILD_CREATE') {
        guilds.set(payload.id, { id: payload.id, name: payload.name, channels: payload.channels || [] });
        resolveChannels();
      } else if (eventName === 'GUILD_MEMBER_ADD') {
        if (!config.memberIntent) return;
        resolveChannels();
        const channelId = resolvedWelcomeChannelId || config.welcomeChannelId || resolvedAnnounceChannelId;
        if (!channelId) return;
        const guild = guilds.get(payload.guild_id);
        const memberInfo = {
          id: payload.user?.id || payload.id,
          displayName: payload.nick || payload.user?.global_name || payload.user?.username || 'Nouveau membre',
        };
        if (!memberInfo.id) return;
        await rest.sendMessage(
          channelId,
          welcomeMessage(memberInfo, { siteUrl: config.siteUrl, guildName: guild?.name || null })
        );
      } else if (eventName === 'INTERACTION_CREATE') {
        if (payload.type !== 2) return;
        await handleInteraction(payload, {
          api,
          config,
          discord: {
            deferInteraction: (interaction, ephemeral) =>
              rest.deferInteraction(interaction.id, interaction.token, ephemeral),
            editOriginalResponse: (interaction, responsePayload) =>
              rest.editOriginalResponse(applicationId, interaction.token, responsePayload),
          },
        });
      }
    } catch (err) {
      console.error(`[bot] Erreur de traitement de ${eventName} : ${err.message}`);
    }
  });

  const weekly = createWeeklyRecap({
    config,
    api,
    rest,
    getAnnounceChannelId: () => resolvedAnnounceChannelId,
    stateFile: path.join(__dirname, '..', 'data', 'bot-state.json'),
  });

  let stopping = false;
  function shutdown(code = 0) {
    if (stopping) return;
    stopping = true;
    weekly.stop();
    try {
      gateway.stop();
    } catch {
      // Ignoré.
    }
    setTimeout(() => process.exit(code), 100);
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('unhandledRejection', (err) => console.error('[bot] Promesse rejetée non gérée :', err));

  try {
    await gateway.start();
    weekly.start();
    console.log('[bot] Bot FUNZONE démarré. Commandes : /profil, /classement, /defis, /lier.');
  } catch (err) {
    console.error(`[bot] Démarrage de la passerelle impossible : ${err.message}`);
    shutdown(1);
  }
}

main().catch((err) => {
  console.error('[bot] Erreur fatale :', err);
  process.exit(1);
});
