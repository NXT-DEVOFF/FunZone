/**
 * Crée ou met à jour un compte administrateur FunZone.
 * Sans --password, un mot de passe solide est généré et affiché une seule fois
 * (ADMIN_PASSWORD du fichier .env n'est jamais réutilisé par cette commande).
 * Le compte est retrouvé par e-mail ou par pseudo ; l'e-mail, le pseudo et le nom
 * affiché ne sont modifiés que s'ils sont fournis explicitement en option.
 *
 * Exemples :
 *   npm run admin -- --email chef@exemple.fr --username chef
 *   npm run admin -- --email chef@exemple.fr --password 'mon-mot-de-passe-solide'
 *   npm run admin -- --email nouveau@exemple.fr          (met à jour l'admin existant)
 */
require('dotenv').config({ quiet: true });
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { db, nowIso } = require('../server/db');
const { validateAdminFields } = require('../server/seed');

function getOption(name) {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) return process.argv[idx + 1];
  return '';
}

function main() {
  const emailFlag = getOption('email');
  const usernameFlag = getOption('username');
  const displayNameFlag = getOption('display-name');
  let password = getOption('password');
  const generated = !password;
  if (generated) password = crypto.randomBytes(18).toString('base64url');

  const fields = validateAdminFields({
    email: emailFlag || process.env.ADMIN_EMAIL || '',
    password,
    username: usernameFlag || process.env.ADMIN_USERNAME || 'admin',
    displayName: displayNameFlag || process.env.ADMIN_DISPLAY_NAME || 'Administrateur',
  });

  const byEmail = db.prepare('SELECT * FROM users WHERE email = ?').get(fields.email);
  const byUsername = byEmail ? null : db.prepare('SELECT * FROM users WHERE username = ?').get(fields.username);
  const existing = byEmail || byUsername;
  const hash = bcrypt.hashSync(fields.password, 12);

  if (existing) {
    const nextEmail = emailFlag ? fields.email : existing.email;
    const nextUsername = usernameFlag ? fields.username : existing.username;
    const nextDisplayName = displayNameFlag ? fields.displayName : existing.display_name;
    const conflict = db
      .prepare('SELECT id FROM users WHERE id != ? AND (username = ? OR email = ?)')
      .get(existing.id, nextUsername, nextEmail);
    if (conflict) throw new Error('Le pseudo ou l’e-mail choisi est déjà utilisé par un autre compte.');
    db.prepare(
      "UPDATE users SET username = ?, email = ?, password_hash = ?, role = 'admin', banned = 0, is_demo = 0, display_name = ? WHERE id = ?"
    ).run(nextUsername, nextEmail, hash, nextDisplayName, existing.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    console.log(`Compte administrateur mis à jour : @${nextUsername} <${nextEmail}>.`);
  } else {
    db.prepare(
      `INSERT INTO users (username, email, password_hash, display_name, role, xp, points, is_demo, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, 'admin', 0, 0, 0, ?, ?)`
    ).run(fields.username, fields.email, hash, fields.displayName, nowIso(), nowIso());
    console.log(`Compte administrateur créé : @${fields.username} <${fields.email}>.`);
  }
  if (generated) console.log(`Mot de passe généré (affiché une seule fois) : ${fields.password}`);
  else console.log('Mot de passe : celui fourni avec --password.');
}

try {
  main();
} catch (err) {
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
}
