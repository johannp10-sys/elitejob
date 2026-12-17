import JSZip from 'jszip';

// Petits fichiers réels fabriqués pour les tests (aucun fichier binaire dans le dépôt).

function echapperPdf(t: string): string {
  return t.replace(/[\\()]/g, (c) => `\\${c}`);
}

/** PDF valide d'une page par ligne de texte donnée (police standard Helvetica). */
export function pdfAvecTexte(pages: string[][]): Uint8Array {
  const objets: string[] = [];
  const idsPages: number[] = [];
  // 1 : catalogue, 2 : arbre des pages, 3 : police ; puis pour chaque page, la page et son contenu.
  let prochain = 4;
  const corps: Record<number, string> = {};
  for (const lignes of pages) {
    const idPage = prochain++;
    const idContenu = prochain++;
    idsPages.push(idPage);
    const flux = ['BT', '/F1 12 Tf', '14 TL', '72 720 Td', ...lignes.map((l) => `(${echapperPdf(l)}) Tj T*`), 'ET'].join('\n');
    corps[idPage] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${idContenu} 0 R >>`;
    corps[idContenu] = `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`;
  }
  corps[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  corps[2] = `<< /Type /Pages /Kids [${idsPages.map((i) => `${i} 0 R`).join(' ')}] /Count ${idsPages.length} >>`;
  corps[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  let sortie = '%PDF-1.4\n';
  const positions: number[] = [];
  for (let i = 1; i < prochain; i++) {
    positions[i] = sortie.length;
    objets.push(`${i} 0 obj\n${corps[i]}\nendobj\n`);
    sortie += objets[objets.length - 1];
  }
  const xref = sortie.length;
  sortie += `xref\n0 ${prochain}\n0000000000 65535 f \n`;
  for (let i = 1; i < prochain; i++) sortie += `${String(positions[i]).padStart(10, '0')} 00000 n \n`;
  sortie += `trailer\n<< /Size ${prochain} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(sortie);
}

/** Document Word .docx minimal, un paragraphe par ligne. */
export async function docxAvecTexte(lignes: string[]): Promise<Uint8Array> {
  const echapper = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      lignes.map((l) => `<w:p><w:r><w:t xml:space="preserve">${echapper(l)}</w:t></w:r></w:p>`).join('') +
      '</w:body></w:document>'
  );
  return zip.generateAsync({ type: 'uint8array' });
}

/** Archive ZIP qui n'est pas un Word (un tableur, par exemple). */
export async function zipQuelconque(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<workbook/>');
  return zip.generateAsync({ type: 'uint8array' });
}

export const JPEG_MINIMAL = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
export const PNG_MINIMAL = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
export const WEBP_MINIMAL = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
/** En-tête d'un ancien Word (.doc, format OLE). */
export const DOC_ANCIEN = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);
