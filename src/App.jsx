import { lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Ban, LogOut } from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import { isDiscordActivityClient } from './api.js';
import { LogoMark } from './components/Logo.jsx';
import Layout from './components/Layout.jsx';
import { Spinner } from './components/UI.jsx';

// Les pages sont chargées à la demande : le bundle initial ne contient que
// l'enveloppe de l'application (React, routeur, authentification, mise en page).
// L'espace administrateur est lui aussi chargé à la demande, dans son propre fichier.
const Landing = lazy(() => import('./pages/Landing.jsx'));
const Login = lazy(() => import('./pages/Login.jsx'));
const Home = lazy(() => import('./pages/Home.jsx'));
const Quiz = lazy(() => import('./pages/Quiz.jsx'));
const MiniGames = lazy(() => import('./pages/MiniGames.jsx'));
const GameRps = lazy(() => import('./pages/GameRps.jsx'));
const GameRiddles = lazy(() => import('./pages/GameRiddles.jsx'));
const GameMemory = lazy(() => import('./pages/GameMemory.jsx'));
const GameReflex = lazy(() => import('./pages/GameReflex.jsx'));
const GameTicTacToe = lazy(() => import('./pages/GameTicTacToe.jsx'));
const Challenges = lazy(() => import('./pages/Challenges.jsx'));
const Leaderboard = lazy(() => import('./pages/Leaderboard.jsx'));
const BlindTest = lazy(() => import('./pages/BlindTest.jsx'));
const Rooms = lazy(() => import('./pages/Rooms.jsx'));
const Room = lazy(() => import('./pages/Room.jsx'));
const Roulette = lazy(() => import('./pages/Roulette.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Shop = lazy(() => import('./pages/Shop.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function Splash() {
  return (
    <div className="app-splash">
      <LogoMark size={64} />
      <Spinner label={isDiscordActivityClient() ? 'Connexion à Discord…' : 'Chargement de FunZone…'} />
    </div>
  );
}

function BannedScreen() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="banned-screen">
      <div className="banned-card glass">
        <span className="banned-icon"><Ban size={34} /></span>
        <h1>Compte suspendu</h1>
        <p>Ton compte FunZone a été suspendu par un administrateur. Tu ne peux plus accéder aux jeux ni au classement pour le moment.</p>
        <button type="button" className="btn btn-primary" onClick={async () => { await logout(); navigate('/login'); }}>
          <LogOut size={17} /> Se déconnecter
        </button>
      </div>
    </div>
  );
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.banned) return <BannedScreen />;
  return children;
}

/** Affiché dans la mise en page pendant le téléchargement du code d'une page. */
function PageFallback() {
  return (
    <div className="page-loading">
      <Spinner label="Chargement de la page…" />
    </div>
  );
}

function HomeRoute() {
  const { user, loading, activityActive } = useAuth();
  if (loading) return <Splash />;
  if (!user) {
    // Dans une activité Discord, on affiche directement la connexion (ou l'erreur
    // de connexion automatique) au lieu de la page publique.
    if (activityActive) {
      return (
        <Suspense fallback={<Splash />}>
          <Login />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<Splash />}>
        <Landing />
      </Suspense>
    );
  }
  if (user.banned) return <BannedScreen />;
  return (
    <Layout>
      <Suspense fallback={<PageFallback />}>
        <Home />
      </Suspense>
    </Layout>
  );
}

function NotFound() {
  const { user } = useAuth();
  return (
    <div className="notfound-page">
      <div className="notfound-card glass">
        <span className="notfound-code grad-text">404</span>
        <h1>Cette page n’existe pas</h1>
        <p>Le lien que tu as suivi est introuvable ou a été déplacé. Retourne dans l’arène pour continuer à jouer.</p>
        <Link to={user ? '/' : '/login'} className="btn btn-primary">{user ? 'Retour au tableau de bord' : 'Se connecter'}</Link>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/login" element={<Suspense fallback={<Splash />}><Login /></Suspense>} />
        <Route element={<Protected><Layout><Suspense fallback={<PageFallback />}><Outlet /></Suspense></Layout></Protected>}>
          <Route path="/quiz" element={<Quiz />} />
          <Route path="/mini-jeux" element={<MiniGames />} />
          <Route path="/mini-jeux/rps" element={<GameRps />} />
          <Route path="/mini-jeux/riddles" element={<GameRiddles />} />
          <Route path="/mini-jeux/memory" element={<GameMemory />} />
          <Route path="/mini-jeux/reflex" element={<GameReflex />} />
          <Route path="/mini-jeux/tictactoe" element={<GameTicTacToe />} />
          <Route path="/mini-jeux/:slug" element={<MiniGames />} />
          <Route path="/defis" element={<Challenges />} />
          <Route path="/classement" element={<Leaderboard />} />
          <Route path="/blind-test" element={<BlindTest />} />
          <Route path="/equipes" element={<Rooms />} />
          <Route path="/equipes/:code" element={<Room />} />
          <Route path="/roulette" element={<Roulette />} />
          <Route path="/profil" element={<Profile />} />
          <Route path="/profil/:id" element={<Profile />} />
          <Route path="/boutique" element={<Shop />} />
          <Route path="/admin" element={<Admin />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
