import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, LoaderCircle, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import DiscordIcon from '../components/DiscordIcon.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const AUTH_ERRORS = {
  discord_not_configured: 'La connexion Discord n’est pas encore configurée. Utilise ton compte FunZone ou demande à un administrateur de la configurer.',
  discord_cancelled: 'La connexion Discord a été annulée.',
  discord_state: 'La session Discord a expiré. Relance la connexion.',
  discord_token: 'Discord n’a pas pu valider la connexion. Réessaie dans un instant.',
  discord_profile: 'Impossible de récupérer ton profil Discord.',
  discord_failed: 'La connexion Discord a échoué. Réessaie ou utilise un compte FunZone.',
  discord_email_conflict: 'Cette adresse e-mail Discord est déjà liée à un autre compte FunZone.',
  banned: 'Ce compte a été suspendu. Contacte un administrateur.',
};

export default function Login() {
  const { user, login, register, activityActive, activityError, activityBusy, activityLogin } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ identifier: '', password: '', username: '', email: '', displayName: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const authError = params.get('auth_error');

  if (user && !user.banned) return <Navigate to="/" replace />;

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const doLogin = async (identifier, password, label = 'form') => {
    setError('');
    setBusy(label);
    try {
      await login(identifier, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (mode === 'login') {
      if (!form.identifier.trim() || !form.password) {
        setError('Renseigne ton pseudo (ou e-mail) et ton mot de passe.');
        return;
      }
      await doLogin(form.identifier.trim(), form.password);
    } else {
      setError('');
      setBusy('form');
      try {
        await register({
          username: form.username.trim(),
          email: form.email.trim(),
          displayName: form.displayName.trim(),
          password: form.password,
        });
        navigate('/', { replace: true });
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy('');
      }
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-topbar">
        <Logo to="/" />
        {!activityActive && (
          <Link to="/" className="btn btn-ghost btn-sm"><ArrowLeft size={16} /> Retour à l’accueil</Link>
        )}
      </div>

      <div className="auth-card glass">
        <aside className="auth-side">
          <span className="eyebrow">Accès à l’arène</span>
          <h1>Prêt à <span className="grad-text">jouer ?</span></h1>
          <p>Connecte-toi pour retrouver ton profil, tes points et tes défis.</p>

          {/* Comptes de démonstration réservés au développement local (jamais dans le build de production). */}
          {import.meta.env.DEV && (
            <div className="demo-box">
              <div className="demo-title"><span className="live-dot" /> Comptes de démonstration</div>
              <button type="button" className="demo-btn" onClick={() => doLogin('nova@funzone.gg', 'Funzone2026!', 'nova')} disabled={Boolean(busy)}>
                <span className="demo-ico violet"><UserRound size={18} /></span>
                <span className="demo-text">
                  <strong>Joueur démo — Nova</strong>
                  <small>nova@funzone.gg · niveau 15, 1 240 pts</small>
                </span>
                {busy === 'nova' ? <LoaderCircle size={17} className="spin" /> : <ArrowRight size={17} />}
              </button>
              <button type="button" className="demo-btn" onClick={() => doLogin('admin@funzone.gg', 'Funzone2026!', 'admin')} disabled={Boolean(busy)}>
                <span className="demo-ico cyan"><ShieldCheck size={18} /></span>
                <span className="demo-text">
                  <strong>Admin démo — Rayan</strong>
                  <small>admin@funzone.gg · accès au panneau admin</small>
                </span>
                {busy === 'admin' ? <LoaderCircle size={17} className="spin" /> : <ArrowRight size={17} />}
              </button>
              <p className="demo-hint">Mot de passe des deux comptes : <code>Funzone2026!</code></p>
            </div>
          )}

          <div className="auth-divider"><span>ou avec Discord</span></div>
          {activityActive ? (
            <>
              <button type="button" className="btn btn-discord btn-block" onClick={activityLogin} disabled={Boolean(busy) || activityBusy}>
                {activityBusy ? <LoaderCircle size={18} className="spin" /> : <DiscordIcon size={18} />} Connexion Discord
              </button>
              <p className="auth-note"><ShieldCheck size={13} /> Activité Discord · connexion automatique avec ton compte Discord.</p>
            </>
          ) : (
            <>
              <a href="/api/auth/discord" className="btn btn-discord btn-block">
                <DiscordIcon size={18} /> Connexion Discord
              </a>
              <p className="auth-note"><LockKeyhole size={13} /> Connexion sécurisée · session chiffrée · aucune donnée revendue.</p>
            </>
          )}
        </aside>

        <section className="auth-form-panel">
          <div className="auth-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>
              Connexion
            </button>
            <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>
              Créer un compte
            </button>
          </div>

          <h2>{mode === 'login' ? 'Content de te revoir !' : 'Bienvenue dans l’arène'}</h2>
          <p className="auth-sub">{mode === 'login' ? 'Entre tes identifiants FunZone pour continuer.' : 'Crée ton compte joueur en quelques secondes.'}</p>

          {activityError && !error && (
            <div className="form-alert" role="alert">{activityError}</div>
          )}
          {authError && !error && !activityError && (
            <div className="form-alert" role="alert">{AUTH_ERRORS[authError] || 'La connexion a échoué. Réessaie.'}</div>
          )}
          {error && <div className="form-alert" role="alert">{error}</div>}

          <form onSubmit={submit} className="form-stack">
            {mode === 'login' ? (
              <>
                <label className="field">
                  <span>Pseudo ou e-mail</span>
                  <input type="text" value={form.identifier} onChange={update('identifier')} placeholder="TonPseudo ou toi@exemple.fr" autoComplete="username" />
                </label>
                <label className="field">
                  <span>Mot de passe</span>
                  <input type="password" value={form.password} onChange={update('password')} placeholder="••••••••" autoComplete="current-password" />
                </label>
              </>
            ) : (
              <>
                <div className="field-row">
                  <label className="field">
                    <span>Pseudo</span>
                    <input type="text" value={form.username} onChange={update('username')} placeholder="TonPseudo" autoComplete="username" />
                  </label>
                  <label className="field">
                    <span>Nom affiché</span>
                    <input type="text" value={form.displayName} onChange={update('displayName')} placeholder="Ton nom" autoComplete="nickname" />
                  </label>
                </div>
                <label className="field">
                  <span>E-mail</span>
                  <input type="email" value={form.email} onChange={update('email')} placeholder="toi@exemple.fr" autoComplete="email" />
                </label>
                <label className="field">
                  <span>Mot de passe</span>
                  <input type="password" value={form.password} onChange={update('password')} placeholder="8 caractères minimum" autoComplete="new-password" />
                </label>
              </>
            )}
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={Boolean(busy)}>
              {busy === 'form' ? <><LoaderCircle size={18} className="spin" /> Un instant…</> : mode === 'login' ? <>Se connecter <ArrowRight size={18} /></> : <>Créer mon compte <ArrowRight size={18} /></>}
            </button>
          </form>

          <div className="auth-switch">
            {mode === 'login' ? (
              <>Pas encore de compte ? <button type="button" onClick={() => { setMode('register'); setError(''); }}>Crée le tien</button></>
            ) : (
              <>Déjà inscrit ? <button type="button" onClick={() => { setMode('login'); setError(''); }}>Connecte-toi</button></>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
