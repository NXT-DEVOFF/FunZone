import { Link, useSearchParams } from 'react-router-dom';
import {
  BarChart3, Bot, Brain, Gamepad2, Gift, LayoutDashboard, Lock, ShieldCheck, ShoppingBag, Target, Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import AdminOverview from './admin/AdminOverview.jsx';
import AdminQuestions from './admin/AdminQuestions.jsx';
import AdminGames from './admin/AdminGames.jsx';
import AdminChallenges from './admin/AdminChallenges.jsx';
import AdminRewards from './admin/AdminRewards.jsx';
import AdminUsers from './admin/AdminUsers.jsx';
import AdminStats from './admin/AdminStats.jsx';
import AdminDiscord from './admin/AdminDiscord.jsx';
import AdminShop from './admin/AdminShop.jsx';

const TABS = [
  { key: 'overview', label: 'Vue d’ensemble', icon: LayoutDashboard },
  { key: 'questions', label: 'Quiz & questions', icon: Brain },
  { key: 'games', label: 'Mini-jeux', icon: Gamepad2 },
  { key: 'challenges', label: 'Défis', icon: Target },
  { key: 'rewards', label: 'Récompenses', icon: Gift },
  { key: 'shop', label: 'Boutique', icon: ShoppingBag },
  { key: 'users', label: 'Utilisateurs', icon: Users },
  { key: 'stats', label: 'Statistiques', icon: BarChart3 },
  { key: 'discord', label: 'Discord', icon: Bot },
];

export default function Admin() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const activeKey = params.get('tab') || 'overview';
  const activeTab = TABS.some((t) => t.key === activeKey) ? activeKey : 'overview';

  if (user?.role !== 'admin') {
    return (
      <div className="panel error-panel admin-denied">
        <div className="empty-icon"><Lock size={30} /></div>
        <h2>Accès réservé aux administrateurs</h2>
        <p>Cette zone est protégée. Si tu penses qu’il s’agit d’une erreur, contacte un administrateur de la FunZone.</p>
        <Link to="/" className="btn btn-primary">Retour au tableau de bord</Link>
      </div>
    );
  }

  const go = (key) => setParams({ tab: key }, { replace: true });

  return (
    <div className="admin-page">
      <header className="admin-header glass">
        <div className="admin-header-glow" />
        <div className="admin-header-copy">
          <span className="eyebrow"><ShieldCheck size={14} /> Administration FunZone</span>
          <h1>Panneau de <span className="grad-text">contrôle</span></h1>
          <p>Gère le contenu, les joueurs, les récompenses et l’intégration Discord. Toutes les modifications sont enregistrées immédiatement dans la base de données.</p>
        </div>
        <div className="admin-header-badge">
          <span className="live-dot" /> Connecté en tant que <strong>{user.displayName}</strong>
        </div>
      </header>

      <nav className="admin-tabs" aria-label="Sections d’administration">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.key}
            className={`admin-tab ${activeTab === t.key ? 'active' : ''}`}
            onClick={() => go(t.key)}
          >
            <t.icon size={17} /> {t.label}
          </button>
        ))}
      </nav>

      <div className="admin-content">
        {activeTab === 'overview' && <AdminOverview onNavigate={go} />}
        {activeTab === 'questions' && <AdminQuestions />}
        {activeTab === 'games' && <AdminGames />}
        {activeTab === 'challenges' && <AdminChallenges />}
        {activeTab === 'rewards' && <AdminRewards />}
        {activeTab === 'shop' && <AdminShop />}
        {activeTab === 'users' && <AdminUsers />}
        {activeTab === 'stats' && <AdminStats />}
        {activeTab === 'discord' && <AdminDiscord />}
      </div>
    </div>
  );
}
