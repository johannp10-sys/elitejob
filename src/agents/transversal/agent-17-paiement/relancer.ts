import {
  commandesARelancer,
  confirmerPaiement,
  creerCommande,
  enregistrerOuverturePaiement,
  jetonsPaiement,
  libererReservationsEchues,
  lireCommande,
  noterRelancePaiement,
} from '../agent-21-supabase';
import { agregateursDuServeur, relancerPaiementsEnAttente } from '.';

// Relance des paiements (F2, F3, DT-049), lancée par le planificateur du serveur toutes les
// 5 minutes, par exemple :  */5 * * * *
// Relit chez l'agrégateur les commandes ouvertes restées en attente (notification perdue) et rend
// les avoirs des réservations échues. N'affiche que des nombres.
// Variables du serveur (définies par le fondateur, jamais dans le code) : SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY et les clés de l'agrégateur.

relancerPaiementsEnAttente(
  {
    depot: { creerCommande, lireCommande, confirmerPaiement, enregistrerOuverture: enregistrerOuverturePaiement, jetonsPaiement },
    agregateurs: agregateursDuServeur(),
  },
  { commandesARelancer, noterRelance: noterRelancePaiement, libererReservationsEchues }
)
  .then((b) => console.log(`Relance : ${b.relancees} relue(s), ${b.reglees} réglée(s), ${b.erreurs} erreur(s), ${b.avoirsRendus} avoir(s) rendu(s)`))
  .catch((e: unknown) => {
    console.error('Relance des paiements échouée :', e instanceof Error ? e.name : 'erreur');
    process.exitCode = 1;
  });
