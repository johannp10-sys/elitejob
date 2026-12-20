// Découpage d'un texte de loi en articles (Agent #19, DT-035), sans IA.
// Un article commence en début de ligne par « Article 12 », « Art. 12 », « Article premier »,
// « Article 1er », « Article 12 bis »… Le texte qui précède le premier article (intitulé,
// visas, préambule) n'est pas un article et n'est pas gardé.

export interface ArticleDecoupe {
  ordre: number;
  numero: string;
  texte: string;
}

export const LONGUEUR_MAX_ARTICLE = 20000;

const DEBUT_ARTICLE =
  /^[ \t]*(?:ARTICLE|Article|Art\.)[ \t]+(premier|PREMIER|1er|1ER|\d{1,4}(?:[ \t-]?(?:bis|ter|quater|quinquies|BIS|TER|QUATER|QUINQUIES))?)\b(?:[ \t]*[.:\-–—])*[ \t]*/gm;

function numeroNormalise(brut: string): string {
  const n = brut.toLowerCase().replace(/[\t ]+/g, ' ').trim();
  return n === 'premier' || n === '1er' ? '1' : n.replace(/(\d)[ -]?(bis|ter|quater|quinquies)$/, '$1 $2');
}

export function decouperEnArticles(texteDeLoi: string): ArticleDecoupe[] {
  const texte = texteDeLoi.replace(/\r\n?/g, '\n');
  const debuts = [...texte.matchAll(DEBUT_ARTICLE)];
  const articles: ArticleDecoupe[] = [];
  debuts.forEach((m, i) => {
    const fin = i + 1 < debuts.length ? debuts[i + 1].index : texte.length;
    const corps = texte.slice(m.index + m[0].length, fin).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!corps) return;
    if (corps.length > LONGUEUR_MAX_ARTICLE) {
      throw new Error(`Article ${numeroNormalise(m[1])} trop long pour être importé`);
    }
    articles.push({ ordre: articles.length + 1, numero: numeroNormalise(m[1]), texte: corps });
  });
  return articles;
}
