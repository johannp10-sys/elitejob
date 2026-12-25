import {
  confirmerPaiement,
  creerCommande,
  derniereOuverturePaiement,
  enregistrerOuverturePaiement,
  jetonsPaiement,
  libererOuverturePaiement,
  lireCommande,
  reserverOuverturePaiement,
} from '../agent-21-supabase';
import type { DepotPaiements } from '.';

/** Accès base réels de l'Agent #17 : le même dépôt pour les espaces, la notification et la relance. */
export const depotPaiementsServeur: DepotPaiements = {
  creerCommande,
  lireCommande,
  confirmerPaiement,
  enregistrerOuverture: enregistrerOuverturePaiement,
  jetonsPaiement,
  derniereOuverture: derniereOuverturePaiement,
  reserverOuverture: reserverOuverturePaiement,
  libererOuverture: libererOuverturePaiement,
};
