// La MRZ code la nationalité en ICAO alpha-3 (CIV, SEN…) ; l'inscription la stocke en
// alpha-2 (CI, SN…, DT-015). Correspondance de DONNÉES (pas une contrainte SQL) : la
// liste couvre les pays pilotes et l'Afrique francophone envisagée (DT-011), et
// s'étend en ajoutant une ligne, sans migration. Code absent = nationalité non
// reconnue (anomalie), jamais une valeur devinée.
const ALPHA3_VERS_ALPHA2: Record<string, string> = {
  CIV: 'CI', SEN: 'SN', MLI: 'ML', BFA: 'BF', NER: 'NE',
  BEN: 'BJ', TGO: 'TG', GIN: 'GN', CMR: 'CM', TCD: 'TD', GAB: 'GA', COG: 'CG',
  COD: 'CD', RWA: 'RW', BDI: 'BI', MDG: 'MG', DJI: 'DJ', COM: 'KM', CAF: 'CF',
  MRT: 'MR', FRA: 'FR',
};

export function alpha3VersAlpha2(code: string): string | undefined {
  return ALPHA3_VERS_ALPHA2[code.toUpperCase()];
}
