// Largeur et hauteur d'une photo, lues dans son en-tête (JPEG, PNG, WebP), sans la décoder.
// null si l'en-tête est illisible.

export interface Dimensions {
  largeur: number;
  hauteur: number;
}

function u16be(o: Uint8Array, i: number): number {
  return (o[i] << 8) | o[i + 1];
}
function u32be(o: Uint8Array, i: number): number {
  return ((o[i] << 24) >>> 0) + (o[i + 1] << 16) + (o[i + 2] << 8) + o[i + 3];
}
function u16le(o: Uint8Array, i: number): number {
  return o[i] | (o[i + 1] << 8);
}
function u24le(o: Uint8Array, i: number): number {
  return o[i] | (o[i + 1] << 8) | (o[i + 2] << 16);
}

function jpeg(o: Uint8Array): Dimensions | null {
  let i = 2;
  while (i + 9 < o.length) {
    if (o[i] !== 0xff) return null;
    const marqueur = o[i + 1];
    if (marqueur === 0xff) {
      i += 1; // octet de remplissage
      continue;
    }
    if (marqueur === 0xd8 || (marqueur >= 0xd0 && marqueur <= 0xd7) || marqueur === 0x01) {
      i += 2;
      continue;
    }
    const longueur = u16be(o, i + 2);
    // SOF0 à SOF15, sauf DHT (C4), JPG (C8) et DAC (CC) : début d'image, avec ses dimensions.
    if (marqueur >= 0xc0 && marqueur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marqueur)) {
      return { hauteur: u16be(o, i + 5), largeur: u16be(o, i + 7) };
    }
    if (marqueur === 0xda || longueur < 2) return null; // données de l'image atteintes sans en-tête
    i += 2 + longueur;
  }
  return null;
}

function png(o: Uint8Array): Dimensions | null {
  if (o.length < 24) return null;
  return { largeur: u32be(o, 16), hauteur: u32be(o, 20) };
}

function webp(o: Uint8Array): Dimensions | null {
  if (o.length < 30) return null;
  const morceau = String.fromCharCode(o[12], o[13], o[14], o[15]);
  if (morceau === 'VP8 ') {
    if (o[23] !== 0x9d || o[24] !== 0x01 || o[25] !== 0x2a) return null;
    return { largeur: u16le(o, 26) & 0x3fff, hauteur: u16le(o, 28) & 0x3fff };
  }
  if (morceau === 'VP8L') {
    if (o[20] !== 0x2f) return null;
    const b = o[21] | (o[22] << 8) | (o[23] << 16) | (o[24] << 24);
    return { largeur: (b & 0x3fff) + 1, hauteur: ((b >>> 14) & 0x3fff) + 1 };
  }
  if (morceau === 'VP8X') {
    return { largeur: u24le(o, 24) + 1, hauteur: u24le(o, 27) + 1 };
  }
  return null;
}

export function dimensionsImage(octets: Uint8Array, format: 'jpeg' | 'png' | 'webp'): Dimensions | null {
  const d = format === 'jpeg' ? jpeg(octets) : format === 'png' ? png(octets) : webp(octets);
  return d && d.largeur > 0 && d.hauteur > 0 ? d : null;
}
