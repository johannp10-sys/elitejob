// DOM minimal pour tester un écran de web/ sous Node (aucune bibliothèque de DOM installée) :
// éléments, texte, attributs, `hidden`, `disabled`, clics et focus. Suffisant pour la boîte
// « Mes messages » ; ne couvre ni le style ni la mise en page.

type Enfant = ElementFactice | string;

export class ElementFactice {
  enfants: Enfant[] = [];
  attributs = new Map<string, string>();
  className = '';
  disabled = false;
  private ecouteurs = new Map<string, ((e: unknown) => unknown)[]>();
  private cache = false;

  constructor(readonly tagName: string, private readonly doc: DocumentFactice) {}

  get hidden(): boolean { return this.cache; }
  set hidden(v: boolean) { this.cache = Boolean(v); }

  setAttribute(nom: string, valeur: string): void {
    if (nom === 'hidden') this.cache = true;
    else this.attributs.set(nom, String(valeur));
  }
  getAttribute(nom: string): string | null { return this.attributs.get(nom) ?? null; }
  append(...e: Enfant[]): void { this.enfants.push(...e); }
  replaceChildren(...e: Enfant[]): void { this.enfants = [...e]; }
  get children(): ElementFactice[] { return this.enfants.filter((e): e is ElementFactice => typeof e !== 'string'); }
  get textContent(): string { return this.enfants.map((e) => (typeof e === 'string' ? e : e.textContent)).join(''); }
  set textContent(v: string) { this.enfants = [String(v)]; }
  addEventListener(type: string, f: (e: unknown) => unknown): void {
    this.ecouteurs.set(type, [...(this.ecouteurs.get(type) ?? []), f]);
  }
  focus(): void { this.doc.activeElement = this; }
  /** Clic de l'utilisateur : focus sur l'élément, puis attente des gestionnaires (asynchrones compris). */
  async cliquer(): Promise<void> {
    this.focus();
    await Promise.all((this.ecouteurs.get('click') ?? []).map((f) => f({ type: 'click' })));
  }
  /** Descendants (profondeur d'abord) qui vérifient le test. */
  trouver(test: (e: ElementFactice) => boolean): ElementFactice[] {
    return this.children.flatMap((e) => [...(test(e) ? [e] : []), ...e.trouver(test)]);
  }
}

export class DocumentFactice {
  activeElement: ElementFactice | null = null;
  createElement(nom: string): ElementFactice { return new ElementFactice(nom, this); }
}

/** Installe un document factice global ; rend la fonction qui le retire. */
export function installerDomFactice(): { document: DocumentFactice; retirer: () => void } {
  const document = new DocumentFactice();
  const g = globalThis as unknown as { document?: unknown };
  const avant = g.document;
  g.document = document;
  return { document, retirer: () => { g.document = avant; } };
}
