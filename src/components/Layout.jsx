import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, Brain, CircleDot, ExternalLink, Gamepad2, LayoutDashboard, LogOut, Menu, Music2, ShieldCheck,
  ShoppingBag, Sparkles, Target, Trophy, User, Users, X, Zap,
} from 'lucide-react';
import Logo from './Logo.jsx';
import Avatar from './Avatar.jsx';
import DiscordIcon from './DiscordIcon.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { api } from '../api.js';
import { formatNumber } from '../utils.js';

const NAV_GROUPS = [
  {
    label: 'Jouer',
    items: [
      { to: '/', label: 'Vue d’ensemble', icon: LayoutDashboard, end: true },
      { to: '/quiz', label: 'Quiz', icon: Brain },
      { to: '/mini-jeux', label: 'Mini-jeux', icon: Gamepad2 },
      { to: '/blind-test', label: 'Blind Test', icon: Music2 },
      { to: '/roulette', label: 'Roulette de défis', icon: CircleDot },
    ],
  },
  {
    label: 'Communauté',
    items: [
      { to: '/defis', label: 'Défis', icon: Target },
      { to: '/classement', label: 'Classement', icon: Trophy },
      { to: '/equipes', label: 'Jeux en équipe', icon: Users, badge: 'invites' },
    ],
  },
  {
    label: 'Mon compte',
    items: [
      { to: '/profil', label: 'Mon profil', icon: User },
      { to: '/boutique', label: 'Boutique', icon: ShoppingBag },
    ],
  },
];

function pageTitle(pathname) {
  if (pathname === '/') return 'Vue d’ensemble';
  if (pathname.startsWith('/quiz')) return 'Quiz';
  if (pathname.startsWith('/mini-jeux/')) return 'Mini-jeu';
  if (pathname.startsWith('/mini-jeux')) return 'Mini-jeux';
  if (pathname.startsWith('/defis')) return 'Défis';
  if (pathname.startsWith('/classement')) return 'Classement';
  if (pathname.startsWith('/blind-test')) return 'Blind Test';
  if (pathname.startsWith('/equipes/')) return 'Salon de jeu';
  if (pathname.startsWith('/equipes')) return 'Jeux en équipe';
  if (pathname.startsWith('/roulette')) return 'Roulette de défis';
  if (pathname.startsWith('/profil')) return 'Profil';
  if (pathname.startsWith('/boutique')) return 'Boutique';
  if (pathname.startsWith('/admin')) return 'Administration';
  return 'FunZone';
}

export default function Layout({ children }) {
  const { user, logout, activityActive } = useAuth();
  const { invites } = useLive();
  const inviteCount = invites.length;
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');

  useEffect(() => { setOpen(false); }, [location.pathname]);

  useEffect(() => {
    api('/public/overview').then((d) => setInviteUrl(d.discordInviteUrl || '')).catch(() => {});
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-top">
          <Logo to="/" />
          <button type="button" className="icon-btn sidebar-close" onClick={() => setOpen(false)} aria-label="Fermer le menu">
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Navigation principale">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <item.icon size={18} />
                  <span>{item.label}</span>
                  {item.badge === 'invites' && inviteCount > 0 && <span className="nav-badge">{inviteCount}</span>}
                </NavLink>
              ))}
            </div>
          ))}
          {user?.role === 'admin' && (
            <div className="nav-group">
              <div className="nav-label">Administration</div>
              <NavLink to="/admin" className={({ isActive }) => `nav-item nav-admin ${isActive ? 'active' : ''}`}>
                <ShieldCheck size={18} />
                <span>Panneau admin</span>
              </NavLink>
            </div>
          )}
        </nav>

        <div className="sidebar-promo">
          <div className="promo-glow" />
          <div className="promo-icon"><DiscordIcon size={20} /></div>
          <strong>La communauté vit sur Discord</strong>
          <p>Retrouve les annonces, les soirées jeux et tes coéquipiers.</p>
          {activityActive ? (
            <span className="promo-activity-tag"><DiscordIcon size={15} /> Activité Discord</span>
          ) : (
            <a className="btn btn-discord btn-sm btn-block" href="/api/auth/discord">
              <DiscordIcon size={16} /> Connexion Discord
            </a>
          )}
          {inviteUrl && (
            <a className="promo-link" href={inviteUrl} target="_blank" rel="noreferrer">
              Rejoindre le serveur <ExternalLink size={12} />
            </a>
          )}
        </div>
        <div className="sidebar-foot">{activityActive ? 'FunZone · Activité Discord' : 'FunZone · Saison 2026'}</div>
      </aside>

      {open && <div className="sidebar-overlay" onClick={() => setOpen(false)} aria-hidden="true" />}

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="icon-btn mobile-menu-btn" onClick={() => setOpen(true)} aria-label="Ouvrir le menu">
              <Menu size={21} />
            </button>
            <div className="topbar-title">
              <span className="topbar-eyebrow">FunZone · Arène</span>
              <strong>{pageTitle(location.pathname)}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <Link to="/profil" className="chip chip-points" title="Tes points FunZone">
              <Sparkles size={15} />
              <span>{formatNumber(user?.points || 0)}</span>
              <small>pts</small>
            </Link>
            <Link to="/profil" className="chip chip-level" title="Ton niveau">
              <Zap size={15} />
              <span>Niv. {user?.level || 1}</span>
            </Link>
            <Link to="/equipes" className="icon-btn bell-btn" aria-label={`Invitations : ${inviteCount}`}>
              <Bell size={19} />
              {inviteCount > 0 && <span className="bell-dot">{inviteCount}</span>}
            </Link>
            <Link to="/profil" className="topbar-user">
              <Avatar user={user} size={38} />
              <span className="topbar-user-name">{user?.displayName}</span>
            </Link>
            <button type="button" className="icon-btn logout-btn" onClick={handleLogout} aria-label="Se déconnecter" title="Se déconnecter">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
