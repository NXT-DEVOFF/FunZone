import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Brain, Circle, Gamepad2, Music2, Sparkles, Target, Trophy, Users, Zap,
} from 'lucide-react';
import Logo from '../components/Logo.jsx';
import Avatar from '../components/Avatar.jsx';
import DiscordIcon from '../components/DiscordIcon.jsx';
import { api } from '../api.js';
import { formatNumber } from '../utils.js';

const MODULES = [
  { n: '01', title: 'Quiz', icon: Brain, tone: 'violet', text: 'Questions à choix multiples, chronomètre, 3 niveaux de difficulté et XP à la clé.', tags: ['Chronométré', '3 niveaux'] },
  { n: '02', title: 'Mini-jeux', icon: Gamepad2, tone: 'blue', text: 'Pierre-feuille-ciseaux, devinettes, jeu de mémoire, test de réflexes et morpion.', tags: ['5 jeux', 'Récompenses'] },
  { n: '03', title: 'Défis', icon: Target, tone: 'cyan', text: 'Défis quotidiens, hebdomadaires et missions communautaires à réclamer.', tags: ['Quotidien', 'Communauté'] },
  { n: '04', title: 'Classement', icon: Trophy, tone: 'amber', text: 'Top 10 général, classements hebdomadaire et mensuel, profils et statistiques.', tags: ['Top 10', 'Profils'] },
  { n: '05', title: 'Blind Test', icon: Music2, tone: 'pink', text: 'Reconnais des extraits musicaux autorisés. Plus tu réponds vite, plus tu gagnes.', tags: ['Chronométré', 'Bonus rapidité'] },
  { n: '06', title: 'Jeux en équipe', icon: Users, tone: 'green', text: 'Crée un salon, invite tes membres, personnalise tes équipes et suivez les scores en direct.', tags: ['Temps réel', 'Invitations'] },
  { n: '07', title: 'Roulette de défis', icon: Circle, tone: 'rose', text: 'Une roue animée, des défis aléatoires, des récompenses variables et ton historique.', tags: ['Aléatoire', 'Historique'] },
];

export default function Landing() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api('/public/overview')
      .then((data) => { if (active) setOverview(data); })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const top = overview?.topPlayers || [];
  const stats = overview?.stats;
  const n = (v) => (loading || v === undefined ? '…' : formatNumber(v));

  return (
    <div className="landing">
      <header className="landing-nav">
        <Logo to="/" />
        <nav className="landing-links" aria-label="Navigation du site">
          <a href="#modules">Les modules</a>
          <a href="#classement">Classement</a>
          <a href="#communaute">Communauté</a>
        </nav>
        <div className="landing-actions">
          <Link to="/login" className="btn btn-ghost">Se connecter</Link>
          <a href="/api/auth/discord" className="btn btn-discord">
            <DiscordIcon size={17} /> <span>Connexion Discord</span>
          </a>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="hero-badge"><span className="live-dot" /> La plateforme gaming de ta communauté Discord</span>
            <h1 className="hero-title">
              JOUE. DÉFIE.
              <br />
              <span className="grad-text">DOMINE.</span>
            </h1>
            <p className="hero-lead">
              Quiz, mini-jeux, blind test, parties en équipe et roulette de défis.
              Une seule arène pour transformer ta communauté Discord en véritable ligue de joueurs.
            </p>
            <div className="hero-cta">
              <Link to="/login" className="btn btn-primary btn-lg">
                Entrer dans l’arène <ArrowRight size={19} />
              </Link>
              <a href="/api/auth/discord" className="btn btn-discord btn-lg">
                <DiscordIcon size={20} /> Connexion Discord
              </a>
            </div>
            <div className="hero-mini-proof">
              <span><Sparkles size={15} /> XP, niveaux et points synchronisés</span>
              <span><Zap size={15} /> Compte FunZone ou connexion Discord</span>
            </div>
          </div>

          <div className="hero-visual" aria-label="Aperçu du tableau de bord FunZone">
            <div className="preview-orbit orbit-one" />
            <div className="preview-orbit orbit-two" />
            <div className="preview-card glass">
              <div className="preview-head">
                <span className="preview-label">TABLEAU DE BORD</span>
                <span className="preview-live"><span className="live-dot" /> EN DIRECT</span>
              </div>

              {top[0] ? (
                <>
                  <div className="preview-profile">
                    <Avatar user={top[0]} size={58} />
                    <div className="preview-profile-text">
                      <strong>{top[0].displayName}</strong>
                      <span>@{top[0].username} · Niveau {top[0].level}</span>
                    </div>
                    <span className="chip chip-points"><Sparkles size={14} /> {formatNumber(top[0].points)}</span>
                  </div>
                  <div className="xp-wrap preview-xp">
                    <div className="xp-top">
                      <span className="xp-level"><Zap size={13} /> Niveau {top[0].level}</span>
                      <span className="xp-numbers">{formatNumber(top[0].xpIntoLevel)} / {formatNumber(top[0].xpForNext)} XP</span>
                    </div>
                    <div className="xp-track"><div className="xp-fill" style={{ width: `${top[0].xpProgress}%` }} /></div>
                  </div>
                  <div className="preview-stats">
                    <div><small>Points</small><strong>{formatNumber(top[0].points)}</strong></div>
                    <div><small>Niveau</small><strong>{top[0].level}</strong></div>
                    <div><small>Classement</small><strong>#1</strong></div>
                  </div>
                  <div className="preview-ranking">
                    <div className="preview-ranking-title"><Trophy size={14} /> Top joueurs</div>
                    {top.map((p) => (
                      <div className="preview-rank-row" key={p.id}>
                        <span className={`rank-num rank-${p.rank}`}>{p.rank}</span>
                        <Avatar user={p} size={30} />
                        <span className="preview-rank-name">{p.displayName}</span>
                        <span className="preview-rank-xp">{formatNumber(p.xp)} XP</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="preview-skeleton">
                  <div className="sk sk-avatar" />
                  <div className="sk sk-line" />
                  <div className="sk sk-line short" />
                  <div className="sk sk-block" />
                </div>
              )}
            </div>

            <div className="float-card float-a glass">
              <div className="float-icon violet"><Target size={17} /></div>
              <div><strong>Défis disponibles</strong><span>{n(stats?.challenges)} défis actifs</span></div>
            </div>
            <div className="float-card float-b glass">
              <div className="float-icon cyan"><Gamepad2 size={17} /></div>
              <div><strong>{n(stats?.gamesPlayed)} parties</strong><span>déjà jouées sur FunZone</span></div>
            </div>
          </div>
        </section>

        <section className="hero-stats" aria-label="FunZone en chiffres">
          <div><strong>{n(stats?.players)}</strong><span>joueurs dans l’arène</span></div>
          <div><strong>{n(stats?.gamesPlayed)}</strong><span>parties jouées</span></div>
          <div><strong>{n(stats?.challenges)}</strong><span>défis actifs</span></div>
          <div><strong>7</strong><span>modules de jeu</span></div>
        </section>

        <section className="landing-section" id="modules">
          <div className="section-head">
            <span className="eyebrow">Les modules</span>
            <h2>7 modules. <span className="grad-text">Une seule arène.</span></h2>
            <p>Tout ce qu’il faut pour animer ta communauté : des parties rapides, des défis quotidiens et un classement qui donne envie de revenir.</p>
          </div>
          <div className="modules-grid">
            {MODULES.map((m) => (
              <Link to="/login" className={`module-card glass tone-${m.tone}`} key={m.n}>
                <div className="module-top">
                  <span className="module-num">{m.n}</span>
                  <span className="module-icon"><m.icon size={24} /></span>
                </div>
                <h3>{m.title}</h3>
                <p>{m.text}</p>
                <div className="module-tags">
                  {m.tags.map((t) => <span key={t}>{t}</span>)}
                </div>
                <span className="module-link">Découvrir <ArrowRight size={14} /></span>
              </Link>
            ))}
            <div className="module-card module-cta glass">
              <div className="module-cta-glow" />
              <span className="eyebrow">Prêt à jouer ?</span>
              <h3>Ta communauté n’attend que toi.</h3>
              <p>Connecte ton compte Discord ou crée ton compte FunZone en quelques secondes.</p>
              <Link to="/login" className="btn btn-primary">Lancer une partie <ArrowRight size={16} /></Link>
            </div>
          </div>
        </section>

        <section className="landing-section ranking-section" id="classement">
          <div className="ranking-copy">
            <span className="eyebrow">Classement</span>
            <h2>Ils font déjà trembler <span className="grad-text">l’arène.</span></h2>
            <p>Chaque quiz, chaque mini-jeu et chaque défi fait grimper ton XP. Le classement général, hebdomadaire et mensuel se met à jour avec tes vraies performances.</p>
            <ul className="check-list">
              <li><Trophy size={17} /> Top 10 général, hebdomadaire et mensuel</li>
              <li><Target size={17} /> Profils détaillés, badges et activité récente</li>
              <li><Zap size={17} /> Points, niveaux et XP synchronisés partout</li>
            </ul>
            <Link to="/login" className="btn btn-secondary">Voir le classement complet <ArrowRight size={16} /></Link>
          </div>
          <div className="podium-card glass">
            <div className="podium-head">
              <span><Trophy size={16} /> Hall of Fame</span>
              <small>Classement général</small>
            </div>
            {top.length === 0 && <div className="preview-skeleton"><div className="sk sk-line" /><div className="sk sk-line" /><div className="sk sk-line" /></div>}
            {top.map((p) => (
              <div className="podium-row" key={p.id}>
                <span className={`podium-rank rank-${p.rank}`}>{p.rank}</span>
                <Avatar user={p} size={44} />
                <div className="podium-info">
                  <strong>{p.displayName}</strong>
                  <span>Niveau {p.level} · @{p.username}</span>
                </div>
                <div className="podium-xp">
                  <strong>{formatNumber(p.xp)}</strong>
                  <span>XP</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="landing-section community-section" id="communaute">
          <div className="community-band glass">
            <div>
              <span className="eyebrow">Communauté</span>
              <h2>Ton serveur Discord mérite <span className="grad-text">sa propre arène.</span></h2>
              <p>FunZone est pensée pour les communautés : compte Discord, invitations entre membres, salons de jeu en temps réel et API prête pour ton bot. Lance-la comme activité dans ton salon vocal Discord : chacun arrive connecté avec son compte Discord.</p>
            </div>
            <div className="community-actions">
              <Link to="/login" className="btn btn-primary btn-lg">Rejoindre l’arène <ArrowRight size={18} /></Link>
              <a href="/api/auth/discord" className="btn btn-discord btn-lg"><DiscordIcon size={19} /> Connexion Discord</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="footer-brand">
          <Logo to="/" />
          <p>La plateforme de divertissement gaming de ta communauté.</p>
        </div>
        <div className="footer-meta">
          <span>© 2026 FunZone</span>
          <span>Jeu responsable · Extraits audio originaux</span>
        </div>
      </footer>
    </div>
  );
}
