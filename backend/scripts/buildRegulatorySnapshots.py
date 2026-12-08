"""Compile reviewed layout text (pdftotext -layout) from official PDFs. No network."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

src = Path(sys.argv[1])
out = Path(sys.argv[2])
urls = json.loads((src / 'urls.json').read_text(encoding='utf-8-sig'))


def text(name):
    return (src / f'{name}.txt').read_text(encoding='utf-8')


def save(name, payload):
    (out / f'{name}.json').write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def snapshot(name, category, date, reference, items):
    save(name, dict(category=category, verified_as_of=date, source_reference=reference, items=items))


def host(url):
    domain = urlsplit(url if '://' in url else 'https://' + url).hostname
    return domain.removeprefix('www.') if domain and re.fullmatch(r'[a-z0-9.-]+\.[a-z]{2,}', domain) else None


pindar = []
for line in text('pindar').splitlines():
    if not re.match(r'^\s*\d+\s+PT\b', line, re.I):
        continue
    cols = re.split(r'\s{2,}', line.strip())
    ix = next(i for i, field in enumerate(cols) if field.startswith('KEP-'))
    kind = next(i for i, field in enumerate(cols) if field in ('Konvensional', 'Syariah'))
    domain = host(cols[kind+1])
    assert int(cols[0]) == len(pindar) + 1
    pindar.append(dict(name=cols[ix-1], legal_entity_name=' '.join(cols[1:ix-1]), license_number=cols[ix],
                       entity_type=cols[kind], official_domains=[domain] if domain else []))
assert len(pindar) == 94
snapshot('ojk_legal_pindar', 'pindar_ojk', '2026-08-14', urls['pindar'], pindar)

crypto = []
blocks = re.split(r'Pedagang Aset Keuangan Digital \(\d\)', text('crypto'))[1:]
assert len(blocks) == 3
for block in blocks:
    columns = [[], []]
    for line in block.split('DAFTAR PENYELENGGARA')[0].splitlines():
        for ix, part in enumerate((line[:40], line[40:])):
            columns[ix].append(part.strip())
    for col in columns:
        parsed = re.findall(r'(PT\s+[^()]+?)\s*\(([^)]+)\)\s+((?:KEP|S)-\d+/D\.\d+/\d{4})', ' '.join(' '.join(col).split()))
        for legal, brand, license_number in parsed:
            # The OJK document lists licensees, but not website URLs.
            # Only include domains cross-checked against the provider's own legal notice.
            domains = {'Tokocrypto': ['tokocrypto.com'], 'Indodax': ['indodax.com']}
            crypto.append(dict(name=brand, legal_entity_name=legal, license_number=license_number,
                               entity_type='Pedagang Aset Keuangan Digital', official_domains=domains.get(brand, [])))
assert len(crypto) == 28, crypto
snapshot('ojk_legal_crypto', 'crypto_ojk', '2026-09-22', urls['crypto'], crypto)

# Public transfer codes are a separate field from BI-FAST BICs. Do not infer one from the other.
bank_details = {
    'CENAIDJA': ('BCA', '014', 'bca.co.id', 'Bank Umum', []),
    'BRINIDJA': ('BRI', '002', 'bri.co.id', 'Bank Umum', ['BRImo']),
    'BMRIIDJA': ('Mandiri', '008', 'bankmandiri.co.id', 'Bank Umum', ['Livin by Mandiri']),
    'BNINIDJA': ('BNI', '009', 'bni.co.id', 'Bank Umum', ['wondr by BNI']),
    'BSMDIDJA': ('BSI', '451', 'bankbsi.co.id', 'Syariah', []),
    'BBLUIDJA': ('blu', '501', 'blubybcadigital.id', 'Bank Digital', ['BCA Digital']),
    'SSPIIDJA': ('SeaBank', '535', 'seabank.co.id', 'Bank Digital', []),
    'JAGBIDJA': ('Jago', '542', 'jago.com', 'Bank Digital', ['Bank Jago']),
    'YUDBIDJ1': ('Neo', '490', 'bankneocommerce.co.id', 'Bank Digital', ['BNC', 'Bank Neo Commerce', 'neobank']),
    'BTANIDJA': ('BTN', '200', 'btn.co.id', 'Bank Umum', []),
}
banks = []
# The appendix also lists nonbanks and UUS (units of listed banks), not independent banks.
exclude = {'APIDIDJ1', 'DANAIDJ1', 'INDOIDJA', 'KSEIIDJ1'}
for bic, legal in re.findall(r'^\s*\d+\s+([A-Z0-9]{8})\s+(\S[^\n]*?)\s{2,}✓', text('banks'), re.M):
    if bic in exclude or re.search(r'\bUUS\b|AIRPAY|ESPAY|FINTEK|FINANCIAL TECHNOLOGY', legal):
        continue
    if not re.search(r'BANK|BPD|\bHSBC\b', legal, re.I):
        continue
    if bic in bank_details:
        abbr, code, domain, kind, aliases = bank_details[bic]
    else:
        abbr, code, domain, aliases = None, None, None, []
        kind = ('BPD' if re.search(r'\bBPD\b|BANK (NAGARI|SULSELBAR|NTB|DKI|ACEH|RIAU KEPRI)', legal)
                else 'Syariah' if 'SYARIAH' in legal else 'Bank Umum')
    name = re.sub(r'^PT\.?\s*', '', legal, flags=re.I)
    banks.append(dict(name=name, legal_entity_name=legal, bank_code=code, bank_abbreviation=abbr,
                      bank_bic=bic, entity_type=kind, aliases=aliases, official_domains=[domain] if domain else []))
snapshot('indonesia_banks', 'bank_id', '2026-09-24',
         'https://www.bi.go.id/id/fungsi-utama/sistem-pembayaran/ritel/infrastruktur/Documents/List-Peserta-BI-FAST.pdf', banks)

print('Whitelist:', len(pindar), len(crypto), len(banks))

# Keep official named businesses in the existing editorial directory. Web records are a
# separate collection: back-office aliases/developer names may not identify the operator.
seed = json.loads((out / 'ojk_satgas_pasti.json').read_text(encoding='utf-8'))
seed['items'] = [row for row in seed['items'] if row.get('source_reference') not in (urls['gadai'], urls['gadaiOct'])]
known_names = {re.sub(r'[^a-z0-9]+', ' ', row['name'].lower()).strip() for row in seed['items']}


def website_rows(raw, source, period, default_category):
    items = {}
    category = default_category
    for line in raw.splitlines():
        if line.strip() == 'Investasi Ilegal':
            category = 'investasi_ilegal'
        if line.strip() in ('Impersonasi', 'Pinjaman Pribadi Ilegal'):
            break
        match = re.match(r'^\s*\d+[.)]?\s+((?:(?:https?://|www\.)[^\s]+))', line)
        if not match:
            continue
        url = match[1].rstrip('.,;')
        actual = host(url)
        shared = 'facebook.com instagram.com linkedin.com x.com twitter.com tiktok.com threads.net t.me telegram.me telegram.org whatsapp.com wa.me youtube.com youtu.be google.com google.co.id share.google apple.com appsflyer.com bit.ly tinyurl.com linktr.ee s.id linkbio.co softonic.com medium.com'.split()
        if not actual or any(actual == h or actual.endswith('.'+h) for h in shared):
            continue
        parsed = urlsplit(url if '://' in url else 'https://' + url)
        if parsed.query or parsed.fragment or len(parsed.path.rstrip('/')) > 180:
            continue
        canonical = parsed.hostname + parsed.path.rstrip('/')
        items.setdefault(canonical, dict(category=category, urls=[canonical], releasePeriod=period, source_reference=source))
    return list(items.values())


for name, period, count in [('gadaiOct', '2026-10', 11), ('gadai', '2026-12', 23)]:
    rows = re.findall(r'^\s*\d{1,2}\s+(.+?)\s{2,}\S', text(name), re.M)
    assert len(rows) == count
    for name_value in rows:
        name_value = name_value.rstrip(' -')
        key = re.sub(r'[^a-z0-9]+', ' ', name_value.lower()).strip()
        if key not in known_names:
            seed['items'].append(dict(name=name_value, category='gadai_ilegal', releasePeriod=period, source_reference=urls[name]))
            known_names.add(key)
seed['url_indicators'] = website_rows(text('pinjol'), urls['pinjol'], '2026-10', 'pinjol_ilegal')
named = seed.pop('items')
website = seed.pop('url_indicators')
header = json.dumps(seed, indent=2, ensure_ascii=False)[:-2]
sections = [header]
for field, rows in [('items', named), ('url_indicators', website)]:
    records = ',\n'.join('    ' + json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in rows)
    sections.append(f'  "{field}": [\n{records}\n  ]')
(out / 'ojk_satgas_pasti.json').write_text(',\n'.join(sections) + '\n}\n', encoding='utf-8')
bappebti_ref = 'https://bappebti.go.id/resources/docs/siaran_pers_2025_05_23_cbkbtt2e_id.pdf'
bappebti = website_rows(text('bappebti25'), bappebti_ref, '2025-01–2025-05', 'pbk_ilegal')
save('bappebti_illegal', dict(source='bappebti_illegal', source_reference=bappebti_ref, items=bappebti))
print('Illegal:', len(named), len(website), len(bappebti))