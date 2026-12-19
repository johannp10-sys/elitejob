// Orchestration maison (DT-022) : lancer plusieurs tâches IA en même temps (par
// exemple les pièces d'un même dossier), avec un plafond de tâches simultanées et
// un délai par tâche. L'échec d'une tâche n'arrête pas les autres ; les résultats
// reviennent dans l'ordre des tâches. Une tâche hors délai est notée en échec ; son
// appel réseau a déjà son propre délai côté client DeepSeek (route IA).
//
// I2 (audit du 19/12/2026, DT-048) : à l'expiration, la tâche reçoit un signal d'annulation
// (AbortSignal) qu'elle peut écouter, et sa place reste occupée jusqu'à ce qu'elle se termine
// vraiment : le plafond de tâches simultanées est tenu même avec des réponses tardives.

export type ResultatParallele<T> = { statut: 'ok'; valeur: T } | { statut: 'echec'; erreur: unknown };

export class DelaiTacheDepasseError extends Error {}

export async function executerEnParallele<T>(
  taches: ReadonlyArray<(signal: AbortSignal) => Promise<T>>,
  options: { plafond: number; delaiMs: number }
): Promise<ResultatParallele<T>[]> {
  if (!Number.isInteger(options.plafond) || options.plafond < 1) {
    throw new RangeError('Le plafond de tâches simultanées doit être un entier positif');
  }
  if (!(options.delaiMs > 0)) {
    throw new RangeError('Le délai par tâche doit être positif');
  }

  const resultats: ResultatParallele<T>[] = new Array(taches.length);
  let prochaine = 0;

  async function travailleur(): Promise<void> {
    while (prochaine < taches.length) {
      const indice = prochaine++;
      const controle = new AbortController();
      let minuteur: ReturnType<typeof setTimeout> | undefined;
      let travail: Promise<T>;
      try {
        travail = Promise.resolve(taches[indice](controle.signal));
      } catch (erreur) {
        resultats[indice] = { statut: 'echec', erreur };
        continue;
      }
      const delai = new Promise<never>((_, rejeter) => {
        minuteur = setTimeout(() => {
          controle.abort();
          rejeter(new DelaiTacheDepasseError(`Tâche IA hors délai (${options.delaiMs} ms)`));
        }, options.delaiMs);
      });
      try {
        resultats[indice] = { statut: 'ok', valeur: await Promise.race([travail, delai]) };
      } catch (erreur) {
        resultats[indice] = { statut: 'echec', erreur };
        // La place reste prise tant que le travail hors délai n'est pas vraiment fini.
        await travail.then(() => undefined, () => undefined);
      } finally {
        clearTimeout(minuteur);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(options.plafond, taches.length) }, travailleur));
  return resultats;
}
