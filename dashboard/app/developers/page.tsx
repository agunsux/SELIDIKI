import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { CodeBlock } from '@/components/code-block';

export const metadata: Metadata = {
  title: 'Portal Developer & API B2B',
  description: 'Dokumentasi integrasi SELIDIKI Fraud Intelligence API untuk UMKM, toko online, dan mitra fintech di Indonesia.',
  alternates: { canonical: '/developers' },
};

const apiBaseExample = 'https://selidiki-api-id.fly.dev';

const curlEntityExample = `curl -X POST "${apiBaseExample}/api/v1/entity/check" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: slk_b2b_ganti_dengan_kunci_anda" \\
  -d '{
    "type": "BANK_ACCOUNT",
    "bankCode": "BCA",
    "value": "0000000007"
  }'`;

const curlScamExample = `curl -X POST "${apiBaseExample}/api/v1/scam/analyze" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: slk_b2b_ganti_dengan_kunci_anda" \\
  -d '{
    "text": "Undangan nikah terlampir undangan.apk. Wajib DP dulu, tidak bisa COD. BCA 0000000007.",
    "source": "chat"
  }'`;

const nodeExample = `const baseUrl = '${apiBaseExample}';
const apiKey = process.env.SELIDIKI_API_KEY; // Simpan di server, jangan di browser

async function cekRekeningDanPesan() {
  const checkRes = await fetch(\`\${baseUrl}/api/v1/entity/check\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify({
      type: 'PHONE',
      value: '+6281100000001',
    }),
  });

  console.log('Sisa kuota:', checkRes.headers.get('X-Quota-Remaining'));
  const checkData = await checkRes.json();

  const scanRes = await fetch(\`\${baseUrl}/api/v1/scam/analyze\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify({
      text: 'Wajib DP dulu sebelum kirim barang, tidak bisa COD.',
      source: 'chat',
    }),
  });

  return { checkData, scanData: await scanRes.json() };
}`;

const phpExample = `<?php
$apiKey = getenv('SELIDIKI_API_KEY');
$baseUrl = '${apiBaseExample}';

function postSelidiki(string $url, string $apiKey, array $payload): array {
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
      'Content-Type: application/json',
      'X-API-Key: ' . $apiKey,
    ],
    CURLOPT_POSTFIELDS => json_encode($payload),
    CURLOPT_TIMEOUT => 10,
  ]);
  $body = curl_exec($ch);
  $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
  curl_close($ch);
  return ['status' => $status, 'body' => json_decode((string)$body, true)];
}

$cekEntitas = postSelidiki("$baseUrl/api/v1/entity/check", $apiKey, [
  'type' => 'BANK_ACCOUNT',
  'bankCode' => 'BCA',
  'value' => '0000000007',
]);

$pindaiPesan = postSelidiki("$baseUrl/api/v1/scam/analyze", $apiKey, [
  'text' => 'Klik tautan verifikasi dan kirim kode OTP segera.',
  'source' => 'chat',
]);`;

const riskLabels = [
  ['BELUM_ADA_LAPORAN', 'Skor 0 — belum terdapat laporan terverifikasi. Tetap lakukan verifikasi mandiri.'],
  ['PERLU_DIWASPADAI', 'Skor 1–39 — indikator awal yang perlu dicermati sebelum meneruskan transaksi.'],
  ['INDIKASI_RISIKO', 'Skor 40–69 — terdapat beberapa sinyal atau laporan terverifikasi yang relevan.'],
  ['RISIKO_TINGGI', 'Skor 70–100 — akumulasi sinyal kuat; sangat disarankan menunda transaksi dan memverifikasi lewat kanal resmi.'],
];

export default async function DevelopersPage() {
  await connection();
  const contact = process.env.SELIDIKI_INTEREST_EMAIL?.trim();
  const inbox = contact && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(contact) ? contact : undefined;

  return (
    <div className="stack">
      <section className="hero">
        <p className="eyebrow">SELIDIKI API v1.1 · Integrasi B2B &amp; Pilot</p>
        <h1>API Intelijen Risiko Transaksi Indonesia.</h1>
        <p>
          Periksa indikasi risiko nomor HP, rekening bank/e-wallet, dan teks pesan secara otomatis di alur
          checkout UMKM, toko online, marketplace, maupun sistem pencegahan risiko fintech.
        </p>
        <div className="form-actions" style={{ marginTop: '1.2rem' }}>
          <Link href="/#demo" className="btn accent">Minta Kunci API Pilot</Link>
          <a href="/api/selidiki/openapi.json" target="_blank" rel="noreferrer" className="btn secondary" style={{ color: '#fffef7', borderColor: '#a6ca89' }}>
            Lihat OpenAPI 3.1 JSON ↗
          </a>
          {inbox && (
            <a href={`mailto:${inbox}?subject=${encodeURIComponent('Permintaan Kunci API Pilot SELIDIKI')}`} className="btn secondary" style={{ color: '#fffef7', borderColor: '#a6ca89' }}>
              Email Tim Integrasi
            </a>
          )}
        </div>
      </section>

      <section className="paper-card stack" aria-labelledby="auth-quota-title">
        <p className="eyebrow">01 / Autentikasi &amp; Kuota Bulanan</p>
        <h2 id="auth-quota-title">Header X-API-Key dan Pemantauan Kuota</h2>
        <p>
          Semua endpoint intelijen B2B (<code>POST /api/v1/entity/check</code> dan <code>POST /api/v1/scam/analyze</code>)
          menggunakan header <code>X-API-Key</code> dari sisi server backend Anda. Jangan pernah menanamkan kunci API di kode browser atau aplikasi klien.
        </p>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Header Respons</th>
                <th>Keterangan</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="mono">X-Quota-Limit</td>
                <td>Batas maksimum pemeriksaan bulanan sesuai paket kunci API Anda.</td>
              </tr>
              <tr>
                <td className="mono">X-Quota-Remaining</td>
                <td>Sisa kuota pemeriksaan pada periode bulan UTC berjalan.</td>
              </tr>
              <tr>
                <td className="mono">X-Quota-Reset</td>
                <td>Waktu reset kuota berikutnya dalam format ISO-8601 UTC (tanggal 1 bulan berikutnya).</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="note">
          Jika kuota bulanan habis, API mengembalikan HTTP <strong>429</strong> dengan kode <code>QUOTA_EXCEEDED</code> beserta
          informasi <code>quotaLimit</code>, <code>quotaUsed</code>, dan <code>billingPeriod</code>.
        </p>
      </section>

      <section className="paper-card stack" aria-labelledby="examples-title">
        <p className="eyebrow">02 / Contoh Integrasi Siap Pakai</p>
        <h2 id="examples-title">cURL, Node.js, dan PHP</h2>
        <p className="muted">
          Ganti kunci contoh dengan kunci <code>slk_b2b_...</code> milik organisasi Anda. Nomor dan rekening di bawah adalah data sintetis untuk uji coba.
        </p>
        <div className="pair">
          <CodeBlock label="cURL · POST /api/v1/entity/check" code={curlEntityExample} />
          <CodeBlock label="cURL · POST /api/v1/scam/analyze" code={curlScamExample} />
        </div>
        <CodeBlock label="Node.js (fetch)" code={nodeExample} />
        <CodeBlock label="PHP (cURL)" code={phpExample} />
      </section>

      <section className="paper-card stack" aria-labelledby="labels-title">
        <p className="eyebrow">03 / Standar Bahasa Risiko (UU PDP)</p>
        <h2 id="labels-title">Label Indikasi Risiko Non-Definitif</h2>
        <p>
          Sesuai kebijakan kepatuhan UU PDP dan perlindungan dari tuduhan definitif, SELIDIKI hanya menerbitkan label
          tingkat risiko berjenjang disertai rincian skor (<code>base</code>, <code>content</code>, <code>reports</code>, <code>velocity</code>)
          dan tautan sanggahan resmi.
        </p>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kode Label</th>
                <th>Makna &amp; Panduan Tindak Lanjut</th>
              </tr>
            </thead>
            <tbody>
              {riskLabels.map(([code, desc]) => (
                <tr key={code}>
                  <td className="mono"><strong>{code}</strong></td>
                  <td>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="stack" aria-labelledby="pricing-title">
        <header className="section-head">
          <p className="eyebrow">04 / Paket Pilot B2B</p>
          <h2 id="pricing-title">Paket Akses Uji Coba</h2>
          <p className="muted">Harga uji coba pilot untuk validasi integrasi awal bersama UMKM, toko online, dan mitra fintech.</p>
        </header>
        <div className="tier-grid">
          <article className="paper-card stack">
            <span className="pill">UMKM_100</span>
            <h3>UMKM &amp; Toko Online</h3>
            <p className="tier-price">Rp99.000<small className="muted" style={{ fontSize: '0.9rem' }}> / bln</small></p>
            <p><strong>100 cek / bulan</strong> untuk verifikasi nomor, rekening, dan pesan pesanan sebelum proses kirim atau refund.</p>
            <p className="muted" style={{ fontSize: '0.82rem' }}><em>Harga uji coba pilot.</em></p>
            <Link href="/#demo" className="btn">Ajukan Pilot UMKM</Link>
          </article>

          <article className="paper-card stack">
            <span className="pill">BUSINESS_500</span>
            <h3>Business API</h3>
            <p className="tier-price">Rp299.000<small className="muted" style={{ fontSize: '0.9rem' }}> / bln</small></p>
            <p><strong>500 cek / bulan</strong> dengan header kuota otomatis, dukungan integrasi OpenAPI 3.1, dan penyesuaian kuota fleksibel.</p>
            <p className="muted" style={{ fontSize: '0.82rem' }}><em>Harga uji coba pilot.</em></p>
            <Link href="/#demo" className="btn accent">Ajukan Pilot Business</Link>
          </article>
        </div>
      </section>
    </div>
  );
}
