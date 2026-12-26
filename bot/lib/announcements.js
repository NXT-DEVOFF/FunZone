'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { weeklyRecapMessage } = require('./embeds');

const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Heure locale (fuseau horaire choisi) : weekday 1 = lundi … 7 = dimanche. */
function getZonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  const weekday = WEEKDAY_INDEX[parts.weekday];
  const isoDay = weekday === 0 ? 7 : weekday;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: isoDay,
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/**
 * Fenêtre d'envoi du récap : le jour et l'heure configurés (toute la minute 00–59 de l'heure).
 * Le créneau est identifié par la date locale pour n'envoyer qu'un récap par semaine.
 */
function isWeeklyWindow(date, { timeZone, weeklyDay, weeklyHour, alreadySentKey = null }) {
  const parts = getZonedParts(date, timeZone);
  const due = parts.weekday === weeklyDay && parts.hour === weeklyHour;
  return {
    due,
    key: parts.dateKey,
    shouldSend: due && alreadySentKey !== parts.dateKey,
    parts,
  };
}

function readState(stateFile) {
  if (!stateFile) return {};
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeState(stateFile, state) {
  if (!stateFile) return;
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const tmp = `${stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, stateFile);
  } catch {
    // État non critique : on réessaiera au prochain démarrage.
  }
}

function createWeeklyRecap({
  config,
  api,
  rest,
  getAnnounceChannelId,
  stateFile = null,
  now = () => new Date(),
  checkIntervalMs = 60000,
  fetchLeaderboard = null,
  logger = console,
}) {
  const state = readState(stateFile);
  let timer = null;
  let running = false;
  let warnedNoChannel = false;

  async function tick() {
    if (running || !config.weeklyAnnounce) return;
    const { shouldSend, key } = isWeeklyWindow(now(), {
      timeZone: config.timeZone,
      weeklyDay: config.weeklyDay,
      weeklyHour: config.weeklyHour,
      alreadySentKey: state.lastWeeklyKey || null,
    });
    if (!shouldSend) return;

    const channelId = getAnnounceChannelId();
    if (!channelId) {
      if (!warnedNoChannel) {
        warnedNoChannel = true;
        logger.warn(
          '[bot] Récap hebdomadaire en attente : aucun salon d’annonces (BOT_ANNOUNCE_CHANNEL_ID, ou salon nommé « annonces », « funzone » ou « général »).'
        );
      }
      return;
    }
    warnedNoChannel = false;

    running = true;
    try {
      const loader = fetchLeaderboard || (() => api.getLeaderboard('week', 5));
      const data = await loader();
      await rest.sendMessage(channelId, weeklyRecapMessage(data, { siteUrl: config.siteUrl }));
      state.lastWeeklyKey = key;
      writeState(stateFile, state);
      logger.info(`[bot] Récap hebdomadaire envoyé dans le salon ${channelId}.`);
    } catch (err) {
      logger.error(`[bot] Échec de l’envoi du récap hebdomadaire : ${err.message}`);
    } finally {
      running = false;
    }
  }

  return {
    start() {
      if (timer || !config.weeklyAnnounce) return;
      timer = setInterval(() => {
        tick().catch((err) => logger.error(`[bot] Erreur du récap hebdomadaire : ${err.message}`));
      }, checkIntervalMs);
      if (typeof timer.unref === 'function') timer.unref();
      tick().catch((err) => logger.error(`[bot] Erreur du récap hebdomadaire : ${err.message}`));
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    tick,
  };
}

module.exports = { getZonedParts, isWeeklyWindow, readState, writeState, createWeeklyRecap, WEEKDAY_INDEX };
