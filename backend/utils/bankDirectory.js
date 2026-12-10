'use strict';

const { items } = require('../seeds/indonesia_banks.json');
const normalize = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Preserve canonical keys already used by the HMAC index.
const legacy = {
  BBBAIDJA: 'PERMATA', BDINIDJA: 'DANAMON', BNIAIDJA: 'CIMB',
  MEGAIDJA: 'MEGA', NISPIDJA: 'OCBC', PINBIDJA: 'PANIN',
};
const popular = {
  ABALIDBS: ['Bank BPD Bali'], AGTBIDJA: ['Bank Raya', 'Raya'], ALOBIDJA: ['Allo Bank'],
  BDKIIDJ1: ['Bank Jakarta'], BUSTIDJ1: ['Krom'], FAMAIDJ1: ['Superbank'],
  NETBIDJA: ['Bank Aladin'], PDJBIDJA: ['BJB', 'Bank BJB'], PDJGIDJ1: ['Bank Jateng'],
  PDJTIDJ1: ['Bank Jatim'], PDSUIDJ1: ['Bank Sumut'], PDYKIDJ1: ['BPD DIY', 'Bank BPD Jogja'],
  SUNIIDJA: ['SMBC', 'Bank BTPN', 'Jenius'], JSABIDJ1: ['Bank Saqu'],
};
const aliases = new Map();
const banks = new Map();
for (const item of items) {
  const bic = item.bank_bic;
  const code = normalize(legacy[bic] || item.bank_abbreviation || bic);
  const name = item.name.replace(/[,\s]+TBK\.?$/i, '').trim();
  const lookup = { code: item.bank_code || bic, lookup_code: code, short_name: item.bank_abbreviation || legacy[bic] || popular[bic]?.[0] || name, can_lookup: true };
  banks.set(bic, lookup);
  for (const alias of [code, bic, item.bank_code, item.name, name, item.legal_entity_name, ...item.aliases, ...(popular[bic] || [])]) {
    const key = normalize(alias);
    if (key) aliases.set(key, aliases.has(key) && aliases.get(key) !== code ? null : code);
  }
}

module.exports = { bankLookupFields: (bic) => banks.get(bic), bankAliases: (bic) => popular[bic] || [], resolveBankAlias: (input) => aliases.get(normalize(input)) };