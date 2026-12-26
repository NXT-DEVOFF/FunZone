import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, Bot, CheckCircle2, Code2, Copy, ExternalLink, Gamepad2, KeyRound, Link2, LoaderCircle, RefreshCw,
  Rocket, Save, Send, ShieldCheck, Terminal, Users, XCircle,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { copyToClipboard } from '../../utils.js';
import DynamicIcon from '../../components/Icon.jsx';
import { InlineLoader } from '../../components/UI.jsx';

const EMPTY_FORM = { clientId: '', clientSecret: '', redirectUri: '', guildId: '', inviteUrl: '', botToken: '' };

function EnvTag({ show }) {
  if (!show) return null;
  return <span className="env-tag" title="Cette valeur est définie dans le fichier .env et prioritaire sur la base de données.">variable d’environnement</span>;
}

export default function AdminDiscord() {
  const { toast } = useToast();
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [clearBot, setClearBot] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api('/admin/settings/discord');
      setSettings(res);
      setForm({
        clientId: res.clientId || '', clientSecret: '', redirectUri: res.redirectUri || '',
        guildId: res.guildId || '', inviteUrl: res.inviteUrl || '', botToken: '',
      });
      setClearSecret(false);
      setClearBot(false);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      const body = {
        clientId: form.clientId.trim(),
        redirectUri: form.redirectUri.trim(),
        guildId: form.guildId.trim(),
        inviteUrl: form.inviteUrl.trim(),
      };
      if (form.clientSecret.trim()) body.clientSecret = form.clientSecret.trim();
      if (form.botToken.trim()) body.botToken = form.botToken.trim();
      if (clearSecret) body.clearClientSecret = true;
      if (clearBot) body.clearBotToken = true;
      const res = await api('/admin/settings/discord', { method: 'PUT', body });
      setSettings(res.settings);
      setForm({
        clientId: res.settings.clientId || '', clientSecret: '', redirectUri: res.settings.redirectUri || '',
        guildId: res.settings.guildId || '', inviteUrl: res.settings.inviteUrl || '', botToken: '',
      });
      setClearSecret(false);
      setClearBot(false);
      setTestResult(null);
      toast(res.message || 'Paramètres Discord enregistrés.', 'success');
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const testBot = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api('/admin/settings/discord/test-bot', { method: 'POST' });
      setTestResult({ ok: Boolean(res.ok), message: res.message || res.error || 'Réponse inconnue.' });
    } catch (err) {
      setTestResult({ ok: false, message: err.message });
    } finally {
      setTesting(false);
    }
  };

  const copy = async (text, label) => {
    const ok = await copyToClipboard(text);
    toast(ok ? `${label} copié !` : 'Copie impossible sur ce navigateur.', ok ? 'success' : 'error');
  };

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement des paramètres Discord…" /></div>;
  if (error || !settings) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les paramètres Discord</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const env = settings.envOverrides || {};
  const callbackPreview = form.redirectUri.trim() || settings.callbackUrl;
  const botApiBase = `${window.location.origin}/api/bot`;
  const activityHost = window.location.hostname;

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Paramètres Discord</h2>
          <p>Configure la connexion OAuth2, le bot Discord et l’API sécurisée qui permet au bot de synchroniser points, niveaux et classements.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}><RefreshCw size={15} /> Actualiser</button>
      </div>

      <div className="discord-status-grid">
        <div className={`discord-status-card glass ${settings.oauthConfigured ? 'ok' : 'warn'}`}>
          <span className="ds-icon"><ShieldCheck size={24} /></span>
          <div>
            <small>Connexion OAuth2</small>
            <strong>{settings.oauthConfigured ? 'Configurée' : 'À configurer'}</strong>
            <span>{settings.oauthConfigured ? 'Le bouton « Connexion Discord » redirige vers Discord.' : 'Le bouton Discord affiche un message tant que Client ID et Secret ne sont pas renseignés.'}</span>
          </div>
        </div>
        <div className={`discord-status-card glass ${settings.apiBotConfigured ? 'ok' : 'warn'}`}>
          <span className="ds-icon"><Bot size={24} /></span>
          <div>
            <small>Bot & API bot</small>
            <strong>{settings.apiBotConfigured ? 'Jeton enregistré' : 'Aucun jeton'}</strong>
            <span>{settings.apiBotConfigured ? 'L’API /api/bot accepte le jeton configuré.' : 'Renseigne le jeton du bot pour activer l’API bot.'}</span>
          </div>
        </div>
        <div className="discord-status-card glass neutral">
          <span className="ds-icon"><Users size={24} /></span>
          <div>
            <small>Liaison des comptes</small>
            <strong>Via OAuth2</strong>
            <span>Un joueur connecté avec Discord est identifié par son <code>discord_id</code>. Un e-mail Discord vérifié identique lie le compte FunZone existant.</span>
          </div>
        </div>
      </div>

      <form className="discord-form" onSubmit={save}>
        {saveError && <div className="form-alert">{saveError}</div>}
        <div className="admin-grid two">
          <section className="panel">
            <div className="panel-head compact">
              <div>
                <h2><ShieldCheck size={19} /> OAuth2 Discord</h2>
                <p>Dans le portail Discord : Applications → ton application → OAuth2.</p>
              </div>
            </div>
            <div className="form-stack">
              <div className="callback-box">
                <div>
                  <span className="eyebrow"><Link2 size={13} /> URL de redirection (callback)</span>
                  <code>{callbackPreview}</code>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(callbackPreview, 'Callback')}><Copy size={14} /> Copier</button>
              </div>
              <p className="field-hint">Ajoute exactement cette URL dans <strong>OAuth2 → Redirects</strong> du portail développeur Discord, puis enregistre ici.</p>

              <label className="field">
                <span>Client ID <EnvTag show={env.clientId} /></span>
                <input type="text" value={form.clientId} onChange={update('clientId')} placeholder="Ex. 123456789012345678" autoComplete="off" />
              </label>
              <label className="field">
                <span>Client Secret <EnvTag show={env.clientSecret} /></span>
                <input
                  type="password"
                  value={form.clientSecret}
                  onChange={update('clientSecret')}
                  placeholder={settings.clientSecretConfigured ? '•••••••••••••••• (enregistré — laisser vide pour conserver)' : 'Colle le client secret de ton application Discord'}
                  autoComplete="new-password"
                />
                {settings.clientSecretConfigured && !env.clientSecret && (
                  <label className="check-field inline danger-check">
                    <input type="checkbox" checked={clearSecret} onChange={(e) => setClearSecret(e.target.checked)} />
                    <span>Supprimer le secret enregistré</span>
                  </label>
                )}
              </label>
              <label className="field">
                <span>URL de redirection personnalisée <EnvTag show={env.redirectUri} /><small>facultatif</small></span>
                <input type="url" value={form.redirectUri} onChange={update('redirectUri')} placeholder={settings.callbackUrl} />
                <small className="field-hint">Laisse vide pour utiliser automatiquement l’adresse du serveur. En production, renseigne ton URL HTTPS publique.</small>
              </label>
              <div className="field-row">
                <label className="field">
                  <span>ID du serveur Discord <EnvTag show={env.guildId} /><small>facultatif</small></span>
                  <input type="text" value={form.guildId} onChange={update('guildId')} placeholder="Ex. 987654321098765432" autoComplete="off" />
                </label>
                <label className="field">
                  <span>Lien d’invitation du serveur <EnvTag show={env.inviteUrl} /><small>facultatif</small></span>
                  <input type="url" value={form.inviteUrl} onChange={update('inviteUrl')} placeholder="https://discord.gg/…" />
                </label>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head compact">
              <div>
                <h2><Bot size={19} /> Bot Discord & API</h2>
                <p>Le même jeton sert à connecter ton bot à Discord et à appeler l’API bot FunZone.</p>
              </div>
            </div>
            <div className="form-stack">
              <label className="field">
                <span>Jeton du bot <EnvTag show={env.botToken} /></span>
                <input
                  type="password"
                  value={form.botToken}
                  onChange={update('botToken')}
                  placeholder={settings.botTokenConfigured ? '•••••••••••••••• (enregistré — laisser vide pour conserver)' : 'Colle le token du bot (Bot → Reset Token)'}
                  autoComplete="new-password"
                />
                <small className="field-hint">Le jeton est stocké côté serveur, n’est jamais renvoyé au navigateur et n’apparaît jamais dans les réponses API.</small>
              </label>
              {settings.botTokenConfigured && !env.botToken && (
                <label className="check-field inline danger-check">
                  <input type="checkbox" checked={clearBot} onChange={(e) => setClearBot(e.target.checked)} />
                  <span>Supprimer le jeton du bot enregistré</span>
                </label>
              )}

              <div className="discord-test-box">
                <div>
                  <strong>Tester la connexion à Discord</strong>
                  <span>Vérifie le jeton enregistré auprès de l’API Discord (GET /users/@me).</span>
                </div>
                <button type="button" className="btn btn-secondary" onClick={testBot} disabled={testing || !settings.apiBotConfigured}>
                  {testing ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />} Tester le bot
                </button>
              </div>
              {testResult && (
                <div className={`test-result ${testResult.ok ? 'ok' : 'ko'}`}>
                  {testResult.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                  <span>{testResult.message}</span>
                </div>
              )}
              {!settings.apiBotConfigured && (
                <div className="test-result info-note"><AlertTriangle size={17} /><span>Enregistre d’abord un jeton pour pouvoir tester le bot.</span></div>
              )}

              <div className="discord-steps">
                <h3><KeyRound size={17} /> Mise en place rapide</h3>
                <ol>
                  <li>Crée une application sur le <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">portail développeur Discord <ExternalLink size={12} /></a>.</li>
                  <li>Dans <strong>OAuth2 → Redirects</strong>, ajoute l’URL de redirection ci-contre.</li>
                  <li>Copie le <strong>Client ID</strong> et le <strong>Client Secret</strong>, colle-les ici puis enregistre.</li>
                  <li>Dans <strong>Bot</strong>, ajoute un bot, copie son jeton : colle-le ci-dessus pour l’API bot et dans <code>.env</code> (<code>DISCORD_BOT_TOKEN</code>) pour lancer le bot fourni.</li>
                  <li>Invite le bot sur ton serveur, puis connecte les joueurs via « Connexion Discord » sur FunZone ou avec la commande <code>/lier</code> (code généré sur leur profil).</li>
                  <li>Lance le bot fourni avec <code>npm run bot</code> (commandes <code>/profil</code>, <code>/classement</code>, <code>/defis</code>, <code>/lier</code> ; voir le README, section « Bot Discord FUNZONE »). Le bot lit le jeton dans <code>.env</code> et joint l’API via <code>FUNZONE_API_URL</code>.</li>
                </ol>
              </div>
            </div>
          </section>
        </div>

        <div className="admin-save-bar glass">
          <span><ShieldCheck size={16} /> Les valeurs définies dans le fichier <code>.env</code> sont prioritaires sur celles enregistrées ici.</span>
          <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="spin" /> : <Save size={18} />} Enregistrer les paramètres Discord
          </button>
        </div>
      </form>

      <section className="panel activity-panel">
        <div className="panel-head">
          <div>
            <h2><Gamepad2 size={19} /> Activité Discord : jouer directement dans Discord</h2>
            <p>Lance FunZone dans un salon vocal Discord. Les joueurs entrent dans l’arène et sont connectés automatiquement avec leur compte Discord, sans ressaisir de mot de passe.</p>
          </div>
        </div>
        <div className="callback-box">
          <div>
            <span className="eyebrow"><Link2 size={13} /> Hôte public à mapper dans le portail (URL Mappings)</span>
            <code>{activityHost}</code>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(activityHost, 'Hôte public')}><Copy size={14} /> Copier</button>
        </div>
        <div className="discord-steps">
          <h3><Rocket size={17} /> Mise en place de l’activité</h3>
          <ol>
            <li>Portail développeur Discord → ton application → <strong>Activities</strong> : active <strong>Enable Activities</strong> et sélectionne les plateformes (Windows, macOS, Linux, Web…).</li>
            <li><strong>URL Mappings</strong> : préfixe <code>/</code> → cible <code>{activityHost}</code> (sans <code>https://</code>). Toutes les routes (site, API, Socket.IO) passent par cette seule correspondance.</li>
            <li><strong>OAuth2 → Redirects</strong> : ajoute <code>https://127.0.0.1</code> (en plus de l’URL de callback ci-dessus), puis enregistre.</li>
            <li>Vérifie que le <strong>Client ID</strong> et le <strong>Client Secret</strong> sont renseignés ci-dessus ou dans <code>.env</code>.</li>
            <li>Dans Discord : salon vocal → bouton <strong>Activités</strong> → <strong>FunZone</strong> (ou l’entrée « Lancer » de l’application).</li>
          </ol>
        </div>
        <div className={`test-result ${settings.oauthConfigured ? 'ok' : 'info-note'}`}>
          {settings.oauthConfigured ? <CheckCircle2 size={18} /> : <AlertTriangle size={17} />}
          <span>
            {settings.oauthConfigured
              ? 'Connexion Discord prête : l’activité identifie automatiquement les joueurs.'
              : 'Renseigne Client ID et Client Secret pour activer la connexion automatique de l’activité.'}
            {' '}Le bot fourni conserve la commande d’entrée « Lancer » créée par Discord.
          </span>
        </div>
      </section>

      <section className="panel bot-api-panel">
        <div className="panel-head">
          <div>
            <h2><Terminal size={19} /> API du bot Discord</h2>
            <p>Architecture prête pour ton bot : il interroge ces routes avec le jeton configuré pour lire et synchroniser points, niveaux et classements.</p>
          </div>
        </div>
        <div className="bot-api-url">
          <span className="eyebrow">Base URL</span>
          <code>{botApiBase}</code>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(botApiBase, 'URL de l’API bot')}><Copy size={14} /> Copier</button>
          <span className="bot-auth-chip"><KeyRound size={13} /> Authorization: Bearer &lt;jeton du bot&gt;</span>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table bot-api-table">
            <thead><tr><th>Méthode</th><th>Route</th><th>Description</th><th>Corps / paramètres</th></tr></thead>
            <tbody>
              <tr><td><span className="method get">GET</span></td><td><code>/members/:discordId</code></td><td>Profil FunZone lié, niveau, points, classement, défis.</td><td>—</td></tr>
              <tr><td><span className="method post">POST</span></td><td><code>/link</code></td><td>Lie un compte Discord à un compte FUNZONE avec un code à usage unique généré sur le profil.</td><td><code>{'{ code, discordId, discordUsername, avatarUrl }'}</code></td></tr>
              <tr><td><span className="method get">GET</span></td><td><code>/leaderboard?period=week</code></td><td>Top 10 général, hebdomadaire ou mensuel.</td><td><code>period=all|week|month</code>, <code>limit</code></td></tr>
              <tr><td><span className="method post">POST</span></td><td><code>/points</code></td><td>Ajoute ou retire des points et de l’XP à un compte lié.</td><td><code>{'{ discordId, points, xp, reason }'}</code></td></tr>
              <tr><td><span className="method get">GET</span></td><td><code>/challenges/:discordId</code></td><td>Défis actifs et progression du joueur.</td><td>—</td></tr>
              <tr><td><span className="method post">POST</span></td><td><code>/events</code></td><td>Fait progresser les défis liés à un événement (ex. <code>quiz_complete</code>).</td><td><code>{'{ discordId, event, amount }'}</code></td></tr>
            </tbody>
          </table>
        </div>
        <div className="bot-api-examples">
          <div>
            <span className="eyebrow"><Code2 size={13} /> Exemple : récupérer un membre</span>
            <pre>{`curl -H "Authorization: Bearer $BOT_API_TOKEN" \\\n  ${botApiBase}/members/123456789012345678`}</pre>
          </div>
          <div>
            <span className="eyebrow"><Code2 size={13} /> Exemple : créditer un joueur</span>
            <pre>{`curl -X POST ${botApiBase}/points \\\n  -H "Authorization: Bearer $BOT_API_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d '{"discordId":"123456789012345678","points":20,"xp":50,"reason":"Victoire au quiz Discord"}'`}</pre>
          </div>
        </div>
        <p className="field-hint">Le jeton d’API peut aussi être défini séparément avec la variable d’environnement <code>BOT_API_TOKEN</code> (prioritaire sur le jeton du bot). Sans jeton configuré, l’API bot répond 503.</p>
      </section>
    </div>
  );
}
