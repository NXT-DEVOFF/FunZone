require('dotenv').config({ quiet: true });
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const express = require('express');
const multer = require('multer');

const { DATA_DIR } = require('./db');
const { ensureSeeded, ensureShopCatalog } = require('./seed');
const { attachUser, requireAuth, requireAdmin, secureCookies } = require('./auth');
const { initRealtime } = require('./realtime');

const authRoutes = require('./routes/auth');
const publicRoutes = require('./routes/public');
const dashboardRoutes = require('./routes/dashboard');
const quizRoutes = require('./routes/quiz');
const minigameRoutes = require('./routes/minigames');
const challengeRoutes = require('./routes/challenges');
const leaderboardRoutes = require('./routes/leaderboard');
const blindtestRoutes = require('./routes/blindtest');
const rouletteRoutes = require('./routes/roulette');
const userRoutes = require('./routes/users');
const shopRoutes = require('./routes/shop');
const roomRoutes = require('./routes/rooms');
const adminRoutes = require('./routes/admin');
const botRoutes = require('./routes/bot');

const PORT = parseInt(process.env.PORT, 10) || 3001;
const HOST = process.env.HOST || '127.0.0.1';

try {
  ensureSeeded();
  ensureShopCatalog();
} catch (err) {
  console.error(`Impossible d’initialiser la base : ${err.message}`);
  process.exit(1);
}

if (process.env.NODE_ENV === 'production' && !secureCookies()) {
  console.warn('⚠️  COOKIE_SECURE n’est pas activé : mets COOKIE_SECURE=true dans .env derrière HTTPS.');
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Le site peut être intégré uniquement dans Discord (activité) ou sur lui-même :
  // les autres sites ne peuvent pas l'afficher dans une iframe.
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com"
  );
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Derrière le proxy HTTPS (Caddy), req.secure vaut true grâce à X-Forwarded-Proto.
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// API JSON uniquement (les uploads audio passent par multipart) : pas de formulaires
// urlencoded, ce qui évite les soumissions de formulaire cross-site sur /api/auth/*.
app.use(express.json({ limit: '1mb' }));

// Fichiers audio envoyés par l'administration
app.use(
  '/uploads',
  express.static(path.join(DATA_DIR, 'uploads'), {
    fallthrough: true,
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
    },
  })
);

app.use('/api', attachUser);

app.get('/api/health', (req, res) => {
  res.json({ ok: true, name: 'FunZone API', time: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/dashboard', requireAuth, dashboardRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/minigames', minigameRoutes);
app.use('/api/challenges', challengeRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/blindtest', blindtestRoutes);
app.use('/api/roulette', rouletteRoutes);
app.use('/api/users', requireAuth, userRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/admin', requireAdmin, adminRoutes);
app.use('/api/bot', botRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Route API introuvable.' });
});

// Build de production (frontend compilé par Vite)
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) return next();
    return res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Gestion centralisée des erreurs
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (10 Mo maximum).' : 'Erreur lors de l’envoi du fichier.';
    return res.status(400).json({ error: message });
  }
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Corps de requête JSON invalide.' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Requête trop volumineuse.' });
  if (err?.message && /Format audio non supporté/.test(err.message)) return res.status(400).json({ error: err.message });
  console.error('Erreur serveur inattendue :', err);
  return res.status(500).json({ error: 'Erreur interne du serveur. Réessaie dans un instant.' });
});

const server = http.createServer(app);
initRealtime(server);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Le port ${PORT} est déjà utilisé. Arrête l'autre processus ou définis PORT dans .env.`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`⚡ FunZone API démarrée sur http://${HOST}:${PORT}`);
  if (!fs.existsSync(distDir)) {
    console.log('   Mode développement : lance aussi « vite » (ou utilise « npm run dev ») pour l’interface.');
  } else {
    console.log('   Interface compilée servie depuis /dist.');
  }
});
