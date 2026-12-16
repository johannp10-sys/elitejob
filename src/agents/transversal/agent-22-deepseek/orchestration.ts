// Orchestration maison (DT-022) : lancer plusieurs tâches IA en même temps (par
// exemple les pièces d'un même dossier), avec un plafond de tâches simultanées et
// un délai par tâche. L'échec d'une tâche n'arrête pas les autres ; les résultats
// reviennent dans l'ordre des tâches. Une tâche hors délai est notée en échec ; son
// appel réseau a déjà son propre délai côté client DeepSeek (route IA).

export type ResultatParallele<T> = { statut: 'ok'; valeur: T } | { statut: 'echec'; erreur: unknown };

export class DelaiTacheDepasseError extends Error {}

export async function executerEnParallele<T>(
  taches: ReadonlyArray<() => Promise<T>>,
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

  async function avecDelai(tache: () => Promise<T>): Promise<T> {
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    const delai = new Promise<never>((_, rejeter) => {
      minuteur = setTimeout(
        () => rejeter(new DelaiTacheDepasseError(`Tâche IA hors délai (${options.delaiMs} ms)`)),
        options.delaiMs
      );
    });
    try {
      return await Promise.race([tache(), delai]);
    } finally {
      clearTimeout(minuteur);
    }
  }

  async function travailleur(): Promise<void> {
    while (prochaine < taches.length) {
      const indice = prochaine++;
      try {
        resultats[indice] = { statut: 'ok', valeur: await avecDelai(taches[indice]) };
      } catch (erreur) {
        resultats[indice] = { statut: 'echec', erreur };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(options.plafond, taches.length) }, travailleur));
  return resultats;
}
