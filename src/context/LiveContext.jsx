import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, socketAuthOptions } from '../api.js';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './ToastContext.jsx';

const LiveContext = createContext(null);

/**
 * Connexion temps réel unique du joueur connecté : invitations de salon et défis
 * terminés arrivent sans recharger la page. Le socket est créé au-dessus des routes
 * (il survit aux changements de page) et Socket.IO est chargé à la demande pour ne
 * pas alourdir l'enveloppe publique.
 */
export function LiveProvider({ children }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [invites, setInvites] = useState([]);
  const [liveVersion, setLiveVersion] = useState(0);
  const userId = user?.id || null;

  const refreshInvites = useCallback(async () => {
    try {
      const data = await api('/rooms/invites');
      setInvites(Array.isArray(data.invites) ? data.invites : []);
    } catch { /* silencieux : le socket ou le prochain rafraîchissement réessaiera */ }
  }, []);

  useEffect(() => {
    if (!userId) {
      setInvites([]);
      return undefined;
    }
    let active = true;
    let socket = null;
    refreshInvites();
    const timer = window.setInterval(refreshInvites, 30000);

    import('socket.io-client')
      .then(({ io }) => {
        if (!active) return;
        // forceNew : connexion dédiée, distincte du socket utilisé par la page d'un salon.
        // Dans une activité Discord, la session voyage en jeton (auth.token).
        socket = io(socketAuthOptions({ forceNew: true }));

        socket.on('room:invites', (payload) => {
          if (!active) return;
          setInvites(Array.isArray(payload?.invites) ? payload.invites : []);
          setLiveVersion((v) => v + 1);
        });

        socket.on('room:invite', (payload) => {
          const invite = payload?.invite;
          if (!active || !invite) return;
          toast(
            `Invitation de ${invite.hostName} pour le salon « ${invite.name} ».`,
            'info',
            7000,
            { label: 'Voir', to: '/equipes' }
          );
        });

        socket.on('challenge:completed', (payload) => {
          const challenge = payload?.challenge;
          if (!active || !challenge) return;
          const label = challenge.scope === 'community' ? 'Mission communautaire terminée' : 'Défi terminé';
          const reward = challenge.claimable
            ? ` Récompense prête à réclamer : +${challenge.rewardPoints} pts et +${challenge.rewardXp} XP.`
            : '';
          toast(
            `${label} : « ${challenge.title} ».${reward}`,
            'success',
            7000,
            { label: 'Voir les défis', to: '/defis' }
          );
          setLiveVersion((v) => v + 1);
        });

        socket.on('connect', () => {
          // Connexion initiale ou reconnexion : on resynchronise invitations et pages en direct.
          if (!active) return;
          refreshInvites();
          setLiveVersion((v) => v + 1);
        });
      })
      .catch(() => { /* Socket.IO indisponible : le rafraîchissement périodique reste actif. */ });

    return () => {
      active = false;
      window.clearInterval(timer);
      if (socket) {
        socket.off();
        socket.disconnect();
      }
    };
  }, [userId, refreshInvites, toast]);

  const value = useMemo(
    () => ({ invites, refreshInvites, liveVersion }),
    [invites, refreshInvites, liveVersion]
  );

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive() {
  const ctx = useContext(LiveContext);
  if (!ctx) throw new Error('useLive doit être utilisé dans LiveProvider');
  return ctx;
}
