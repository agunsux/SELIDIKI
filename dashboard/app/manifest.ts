import type { MetadataRoute } from 'next';

type ShareTarget = {
  action: string;
  method: 'GET' | 'POST';
  enctype?: string;
  params: {
    title?: string;
    text?: string;
    url?: string;
  };
};

type SelidikiManifest = MetadataRoute.Manifest & {
  share_target: ShareTarget;
};

export default function manifest(): SelidikiManifest {
  return {
    id: '/',
    name: 'SELIDIKI — Cek Penipuan Indonesia',
    short_name: 'SELIDIKI',
    description:
      'Cek nomor rekening, nomor HP/WA, link phishing, file .APK, serta daftar resmi OJK & BI sebelum bertransaksi.',
    lang: 'id',
    start_url: '/check?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f4f2e8',
    theme_color: '#12342d',
    icons: [
      { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      {
        name: 'Cek Rekening',
        short_name: 'Rekening',
        description: 'Periksa nomor rekening bank & e-wallet Indonesia',
        url: '/check?mode=rekening&source=shortcut',
        icons: [{ src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Cek Nomor HP',
        short_name: 'Nomor HP',
        description: 'Periksa nomor HP & WhatsApp sebelum transaksi',
        url: '/check?mode=phone&source=shortcut',
        icons: [{ src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Lapor Penipuan',
        short_name: 'Lapor',
        description: 'Laporkan dugaan penipuan secara aman',
        url: '/lapor?source=shortcut',
        icons: [{ src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
      },
    ],
    share_target: {
      action: '/check',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
      params: {
        title: 'title',
        text: 'text',
        url: 'url',
      },
    },
  };
}
