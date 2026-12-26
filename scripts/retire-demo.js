/**
 * Retire les comptes de démonstration (is_demo = 1) de la base et leurs données
 * (sessions, historique, salons, invitations… supprimés par cascades), puis crée
 * le compte administrateur de production défini par ADMIN_EMAIL / ADMIN_PASSWORD.
 * Le contenu (quiz, défis, extraits audio, mini-jeux, cases de roulette) est conservé.
 *
 * Usage : npm run retire-demo
 */
require('dotenv').config({ quiet: true });
const { db, transaction } = require('../server/db');
const { createAdminFromEnv, normalizeAdminEnv } = require('../server/seed');

function main() {
  const demoUsers = db.prepare('SELECT id, username, email FROM users WHERE is_demo = 1').all();
  const realUsers = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_demo = 0').get().c;
  const realAdmins = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_demo = 0").get().c;

  if (demoUsers.length === 0 && realAdmins > 0) {
    console.log('Aucun compte de démonstration à retirer.');
    return;
  }
  if (realAdmins === 0) normalizeAdminEnv();

  const ids = demoUsers.map((u) => u.id);
  const marks = ids.map(() => '?').join(', ');
  let admin = null;

  transaction(() => {
    if (ids.length > 0) {
      db.prepare(`DELETE FROM users WHERE id IN (${marks})`).run(...ids);
      // La progression communautaire de démo n'est effacée que si la base ne contient
      // aucun vrai joueur (pour ne pas perdre la progression de vrais utilisateurs).
      if (realUsers === 0) db.prepare('DELETE FROM community_progress').run();
      db.prepare('DELETE FROM oauth_states').run();
    }
    admin = createAdminFromEnv();
  });

  if (ids.length > 0) {
    console.log(`Comptes de démonstration retirés : ${ids.length} (${demoUsers.map((u) => u.username).join(', ')}).`);
  }
  if (admin) console.log(`Compte administrateur créé : @${admin.username} <${admin.email}>.`);
  const quizzes = db.prepare('SELECT COUNT(*) AS c FROM quizzes').get().c;
  const challenges = db.prepare('SELECT COUNT(*) AS c FROM challenges').get().c;
  const tracks = db.prepare('SELECT COUNT(*) AS c FROM blind_tracks').get().c;
  console.log(`Contenu conservé : ${quizzes} quiz, ${challenges} défis, ${tracks} extraits audio.`);
}

try {
  main();
} catch (err) {
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
}
