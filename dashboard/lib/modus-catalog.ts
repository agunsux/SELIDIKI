export type ModusPatternRow = {
  pattern: string;
  example: string;
  riskSignal: string;
};

export type ModusFaq = {
  question: string;
  answer: string;
};

export type ModusEntry = {
  slug: string;
  code: string;
  title: string;
  shortTitle: string;
  answerFirst: string;
  summary: string;
  keywords: string;
  patternRows: ModusPatternRow[];
  redFlags: string[];
  emergencySteps: string[];
  faq: ModusFaq[];
  sampleText: string;
  relatedSlugs: string[];
  updatedAt: string;
};

export const modusCatalog: ModusEntry[] = [
  {
    slug: 'file-apk-undangan-kurir-tilang',
    code: '01 / LAMPIRAN APK',
    title: 'File .APK Undangan Nikah, Kurir Paket & Surat Tilang Palsu',
    shortTitle: 'File .APK Undangan & Resi',
    answerFirst:
      'Modus file .APK menyamar sebagai undangan pernikahan, foto resi kurir, atau surat tilang elektronik (ETLE) lewat WhatsApp. Jika dipasang, aplikasi ilegal tersebut meminta izin baca SMS dan notifikasi untuk mencuri kode OTP mobile banking serta mengambil alih akun.',
    summary:
      'Pengirim tidak dikenal mengirim file berekstensi .APK dengan ikon menyerupai PDF atau foto agar korban memasang aplikasi peretas SMS/OTP di ponsel Android.',
    keywords: 'penipuan file apk whatsapp, undangan nikah apk, resi paket apk, surat tilang apk',
    patternRows: [
      {
        pattern: 'Ekstensi ganda atau akhir .apk',
        example: 'Undangan_Pernikahan_PDF.apk atau Foto_Resi_JNE.apk',
        riskSignal: 'APK_MALWARE_LURE (+35)',
      },
      {
        pattern: 'Desakan segera membuka lampiran',
        example: 'Paket Anda gagal kirim karena alamat kurang jelas, buka resi sekarang.',
        riskSignal: 'URGENCY_IMPERSONATION (+15)',
      },
      {
        pattern: 'Pengirim tidak terverifikasi',
        example: 'Nomor pribadi mengatasnamakan kurir, panitia acara, atau kepolisian.',
        riskSignal: 'Unverified sender',
      },
    ],
    redFlags: [
      'File yang dikirim berakhiran .apk meski ikon atau namanya tertulis PDF atau foto.',
      'Android memunculkan peringatan izin memasang aplikasi dari sumber tidak dikenal.',
      'Aplikasi meminta izin akses membaca SMS, kontak, atau layanan aksesibilitas (Accessibility Service).',
    ],
    emergencySteps: [
      'Jangan pernah mengetuk tombol Install/Pasang pada file .apk dari chat WhatsApp atau SMS.',
      'Jika terlanjur terpasang, segera matikan Wi-Fi dan data seluler (Mode Pesawat).',
      'Hapus aplikasi mencurigakan melalui Pengaturan -> Aplikasi, lalu ganti PIN m-banking dan kata sandi email dari perangkat lain yang bersih.',
      'Hubungi call center resmi bank untuk memblokir sementara kartu/akun dan periksa mutasi rekening.',
    ],
    faq: [
      {
        question: 'Apakah hanya mengunduh file .APK tanpa memasangnya sudah berbahaya?',
        answer:
          'Selama file .apk belum dibuka dan belum diberi izin instalasi (Install Unknown Apps), aplikasi tersebut belum berjalan. Segera hapus file dari folder Downloads.',
      },
      {
        question: 'Bagaimana cara mengecek resi atau tilang yang asli?',
        answer:
          'Salin nomor resi teks lalu cek langsung di situs atau aplikasi resmi ekspedisi. Untuk tilang elektronik, periksa langsung di portal resmi ETLE Korlantas Polri.',
      },
    ],
    sampleText:
      'Permisi kak, paket atas nama kakak tertahan di gudang. Silakan buka foto resi terlampir resi-paket.apk dan hubungi kurir +6281100000001 segera.',
    relatedSlugs: ['phishing-mobile-banking-tarif-transfer', 'pengambilalihan-whatsapp-otp-call-forwarding'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'pinjol-ilegal-teror-dc',
    code: '02 / PINJOL ILEGAL',
    title: 'Pinjol Ilegal, Jebakan Transfer Tak Diminta & Teror DC Tanpa Izin OJK',
    shortTitle: 'Pinjol Ilegal & Teror DC',
    answerFirst:
      'Pinjol ilegal adalah layanan pinjaman online yang tidak berizin OJK, sering disebarkan lewat tautan SMS/WA atau file .APK di luar Play Store. Ciri utamanya adalah bunga sangat tinggi, pencairan jauh lebih kecil dari tagihan, serta akses kontak untuk mengintimidasi peminjam.',
    summary:
      'Aplikasi atau situs pinjaman tidak berizin OJK yang memaksa penagihan disertai ancaman penyebaran data pribadi dan mengakses seluruh daftar kontak ponsel.',
    keywords: 'pinjol ilegal ojk, teror dc pinjol ilegal, cek legalitas pinjol, satgas pasti ojk',
    patternRows: [
      {
        pattern: 'Penawaran pinjaman via SMS/WA pribadi',
        example: 'Dana cair 10 menit tanpa BI checking, klik link berikut untuk instal APK.',
        riskSignal: 'APK_MALWARE_LURE / PHISHING_LINK',
      },
      {
        pattern: 'Meminta izin kontak, galeri, dan lokasi',
        example: 'Aplikasi mewajibkan seluruh izin akses perangkat sebelum pengajuan.',
        riskSignal: 'Pelanggaran privasi UU PDP',
      },
      {
        pattern: 'Nama mirip fintech legal (impersonasi)',
        example: 'Mencatut nama platform berizin dengan tambahan kata atau domain palsu.',
        riskSignal: 'ILLEGAL_ENTITY (OJK Satgas PASTI)',
      },
    ],
    redFlags: [
      'Tidak terdaftar dalam direktori penyelenggara fintech P2P lending berizin OJK.',
      'Menawarkan pinjaman melalui pesan singkat pribadi (SMS/WhatsApp) atau tautan APK.',
      'Syarat pencairan mengharuskan transfer biaya admin atau deposit ke rekening perorangan.',
    ],
    emergencySteps: [
      'Periksa nama aplikasi di direktori OJK Satgas PASTI SELIDIKI atau hubungi Kontak OJK 157 (WhatsApp 081-157-157-157).',
      'Jika mengalami ancaman atau penyebaran data, simpan bukti tangkapan layar dan laporkan ke Satgas PASTI (satgaspasti@ojk.go.id) dan Patroli Siber Polri.',
      'Cabut seluruh izin aplikasi (Kontak, Penyimpanan, Lokasi) lalu hapus aplikasi jika tidak resmi.',
    ],
    faq: [
      {
        question: 'Bagaimana membedakan pinjol legal OJK dan pinjol ilegal?',
        answer:
          'Pinjol legal berizin OJK tidak menawarkan pinjaman lewat SMS/WA pribadi, hanya boleh mengakses kamera, mikrofon, dan lokasi (CAMILAN), serta terdaftar resmi di situs ojk.go.id.',
      },
      {
        question: 'Apakah pinjol legal boleh menyebarkan kontak peminjam?',
        answer:
          'Tidak. Penagihan dengan intimidasi atau penyebaran data pribadi melanggar ketentuan OJK dan UU PDP No. 27/2022.',
      },
    ],
    sampleText:
      'Selamat! Limit pinjaman Dana Siap 15 juta langsung cair tanpa syarat, instal aplikasi di https://pinjol-demo.invalid/app.apk atau hubungi admin +6281100000002.',
    relatedSlugs: ['file-apk-undangan-kurir-tilang', 'investasi-bodong-trading-crypto-scam'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'phishing-mobile-banking-tarif-transfer',
    code: '03 / PHISHING BANK',
    title: 'Phishing Mobile Banking (BRImo, BCA, Mandiri, BNI) & Perubahan Tarif Transfer',
    shortTitle: 'Phishing M-Banking & Tarif',
    answerFirst:
      'Phishing mobile banking biasanya berbentuk pesan WhatsApp atau iklan palsu yang mengklaim kenaikan tarif transfer antarbank menjadi Rp150.000/bulan, pemblokiran rekening, atau undian poin. Korban diarahkan ke situs tiruan untuk mengisi nomor kartu, PIN, dan kode OTP.',
    summary:
      'Situs web tiruan menyerupai halaman resmi bank atau e-wallet yang memancing pengguna memasukkan kredensial akun, PIN, CVV, dan OTP dengan dalih pembatalan tarif.',
    keywords: 'phishing mobile banking, penipuan tarif transfer bank, link phishing brimo bca mandiri',
    patternRows: [
      {
        pattern: 'Klaim tarif transaksi Rp150.000/bulan',
        example: 'Jika tidak setuju tarif baru Rp150rb/bln, isi formulir pembatalan di link ini.',
        riskSignal: 'URGENCY_IMPERSONATION + PHISHING_LINK',
      },
      {
        pattern: 'Formulir meminta PIN, OTP, dan CVV',
        example: 'Masukkan 16 digit kartu ATM, masa berlaku, PIN, dan kode OTP SMS.',
        riskSignal: 'OTP_PIN_REQUEST (+35)',
      },
      {
        pattern: 'Domain menyerupai merek bank',
        example: 'Domain tambahan seperti .my.id, .xyz, atau subdomain gratis non-resmi.',
        riskSignal: 'URL_DOMAIN threat feed match',
      },
    ],
    redFlags: [
      'Pesan datang dari nomor WhatsApp pribadi (bukan akun centang biru resmi bank).',
      'Alamat tautan bukan domain resmi bank Indonesia (.co.id / .id resmi bank terkait).',
      'Halaman web meminta kode OTP, PIN, kata sandi, atau kode CVV kartu.',
    ],
    emergencySteps: [
      'Jangan pernah mengisi data kartu, PIN, atau OTP pada tautan yang diterima dari chat.',
      'Periksa tautan terlebih dahulu di SELIDIKI Check sebelum diklik.',
      'Jika sudah telanjur mengisi data, segera blokir kartu/m-banking lewat call center resmi bank dan ubah seluruh PIN serta kata sandi.',
    ],
    faq: [
      {
        question: 'Apakah bank pernah meminta nasabah mengisi formulir pembatalan tarif lewat tautan WhatsApp?',
        answer:
          'Tidak pernah. Informasi resmi perubahan tarif hanya diumumkan melalui situs resmi bank, aplikasi resmi, dan kanal pengumuman terverifikasi.',
      },
      {
        question: 'Apa yang harus dilakukan jika tautan phishing sudah terlanjur dibuka tetapi belum diisi?',
        answer:
          'Jika Anda hanya membuka halaman web tanpa memasukkan data apa pun dan tanpa mengunduh file, cukup tutup tab browser dan bersihkan riwayat browser.',
      },
    ],
    sampleText:
      'Info CS resmi bank: perubahan tarif transaksi Rp150.000/bulan berlaku hari ini. Klik link berikut https://tarif-demo.invalid/verifikasi dan sebutkan kode OTP agar akun Anda tidak diblokir.',
    relatedSlugs: ['file-apk-undangan-kurir-tilang', 'pengambilalihan-whatsapp-otp-call-forwarding'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'investasi-bodong-trading-crypto-scam',
    code: '04 / INVESTASI & CRYPTO',
    title: 'Investasi Bodong, Robot Trading & Crypto Scam Berkedok Tugas Harian',
    shortTitle: 'Investasi Bodong & Crypto',
    answerFirst:
      'Investasi bodong dan crypto scam menjanjikan imbal hasil tetap harian tanpa risiko (seperti profit 5%–30% per hari) melalui grup Telegram atau WhatsApp. Setelah korban menyetor dana atau menghubungkan dompet kripto ke situs phishing, penarikan saldo selalu ditahan dengan syarat deposit tambahan.',
    summary:
      'Penawaran titip dana saham, robot trading, atau situs dApp Web3 tiruan yang memikat korban dengan profit awal kecil lalu mengunci dana saat nominal setoran membesar.',
    keywords: 'investasi bodong ojk, crypto scam indonesia, penipuan grup telegram saham, satgas pasti',
    patternRows: [
      {
        pattern: 'Janji profit tetap harian tanpa risiko',
        example: 'Modal Rp1 juta cair Rp1,5 juta dalam 3 jam, dijamin aman.',
        riskSignal: 'FAKE_PRIZE / fake_investment',
      },
      {
        pattern: 'Mencatut nama perusahaan sekuritas atau tokoh',
        example: 'Grup Telegram VIP mengatasnamakan analis sekuritas atau bank resmi.',
        riskSignal: 'ILLEGAL_ENTITY (OJK Satgas PASTI)',
      },
      {
        pattern: 'Syarat biaya pajak/aktivasi sebelum withdraw',
        example: 'Transfer 20% lagi agar saldo keuntungan bisa dicairkan.',
        riskSignal: 'NON_ESCROW_DP_PRESSURE',
      },
    ],
    redFlags: [
      'Menjanjikan keuntungan tetap dan pasti tanpa menjelaskan risiko kerugian pasar.',
      'Penyetoran dana diarahkan ke rekening pribadi atau dompet kripto yang tidak terverifikasi Bappebti/OJK.',
      'Mengharuskan deposit berulang kali sebagai syarat pencairan keuntungan (withdraw).',
    ],
    emergencySteps: [
      'Hentikan seluruh setoran tambahan — permintaan biaya pajak/unlock adalah ciri khas skema penipuan.',
      'Cek nama platform di direktori OJK Satgas PASTI dan domain web di SELIDIKI Check.',
      'Jika menggunakan dompet kripto, segera cabut persetujuan token (revoke token approval) dan pindahkan aset tersisa ke dompet baru.',
    ],
    faq: [
      {
        question: 'Apakah ada investasi saham atau kripto yang menjanjikan untung tetap setiap hari?',
        answer:
          'Tidak ada. Instrumen investasi legal selalu memiliki fluktuasi dan risiko; janji profit tetap tinggi tanpa risiko adalah indikator utama skema ilegal.',
      },
      {
        question: 'Bagaimana mengecek legalitas platform kripto atau sekuritas di Indonesia?',
        answer:
          'Periksa daftar entitas berizin di OJK dan Bappebti, serta cocokan apakah nama tersebut termasuk dalam daftar penghentian Satgas PASTI.',
      },
    ],
    sampleText:
      'Gabung grup VIP investasi pasti untung 20% harian! Cukup deposit ke DANA 00000000009 dan daftar lewat situs https://invest-demo.invalid/claim.',
    relatedSlugs: ['lowongan-kerja-paruh-waktu-like-subscribe', 'pinjol-ilegal-teror-dc'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'penipuan-segitiga-jual-beli-rekening-mencurigakan',
    code: '05 / TRANSAKSI SEGITIGA',
    title: 'Penipuan Segitiga Jual-Beli Online & Rekening Mencurigakan',
    shortTitle: 'Jual-Beli & Rekening Segitiga',
    answerFirst:
      'Dalam penipuan segitiga, pelaku menyamar sebagai pembeli sekaligus penjual di dua percakapan terpisah agar pembeli asli mentransfer uang ke rekening pihak ketiga atau pelaku. Tanda utamanya adalah harga jauh di bawah pasar, desakan uang muka (DP), penolakan COD/escrow, dan nama rekening penerima yang berbeda.',
    summary:
      'Skema transaksi di marketplace media sosial yang memanipulasi posisi penjual dan pembeli sehingga dana transfer masuk ke rekening yang tidak sesuai dengan pemilik barang.',
    keywords: 'penipuan segitiga marketplace, cek rekening mencurigakan, desakan dp tolak cod',
    patternRows: [
      {
        pattern: 'Desakan DP & menolak COD/Rekber',
        example: 'Sudah banyak yang antre kak, wajib DP 50% sekarang, tidak bisa COD.',
        riskSignal: 'NON_ESCROW_DP_PRESSURE_COD_REFUSAL (+30)',
      },
      {
        pattern: 'Nama pemilik rekening berbeda',
        example: 'Rekening toko sedang limit, transfer ke rekening staf/keluarga a/n lain.',
        riskSignal: 'Mismatch identitas usaha',
      },
      {
        pattern: 'Pengalihan dari platform ke chat pribadi',
        example: 'Biar bebas ongkir dan cepat, transaksi lewat WA saja jangan di aplikasi.',
        riskSignal: 'Bypass perlindungan escrow',
      },
    ],
    redFlags: [
      'Harga barang (motor, ponsel, kamera, tiket) jauh lebih murah daripada harga wajar pasar.',
      'Penjual melarang konfirmasi video call bersama barang atau menolak pembayaran lewat escrow resmi.',
      'Nomor rekening yang diberikan tidak cocok dengan nama pemilik barang/toko.',
    ],
    emergencySteps: [
      'Selalu bayar melalui fitur checkout resmi marketplace atau rekening bersama terpercaya.',
      'Jika COD, pastikan Anda berkomunikasi langsung dengan orang yang memegang fisik barang di lokasi.',
      'Periksa nomor HP dan rekening tujuan di SELIDIKI Check, dan segera laporkan rekening jika terjadi transaksi mencurigakan agar bank dapat memproses pemblokiran.',
    ],
    faq: [
      {
        question: 'Bagaimana cara menghindari penipuan segitiga saat COD?',
        answer:
          'Saat bertemu di lokasi COD, pastikan langsung kepada pemilik barang bahwa nomor rekening yang ditransfer adalah milik orang yang hadir atau telah disepakati langsung di tempat.',
      },
      {
        question: 'Apakah cek nomor rekening di SELIDIKI bisa membuktikan keamanan penjual?',
        answer:
          'Tidak. Hasil bersih berarti belum ada laporan tercatat di sistem, bukan jaminan aman. Tetap gunakan metode pembayaran dengan perlindungan pembeli (escrow).',
      },
    ],
    sampleText:
      'Barang masih mulus kak, sudah banyak yang antre. Wajib DP dulu 50% sekarang biar saya simpan, tidak bisa COD. Transfer langsung ke BCA 0000000007.',
    relatedSlugs: ['social-engineering-mengaku-keluarga-polisi-pajak', 'investasi-bodong-trading-crypto-scam'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'lowongan-kerja-paruh-waktu-like-subscribe',
    code: '06 / TUGAS PARUH WAKTU',
    title: 'Lowongan Kerja Paruh Waktu (Misi Like, Subscribe & Top-Up Berjenjang)',
    shortTitle: 'Loker Paruh Waktu & Misi Top-Up',
    answerFirst:
      'Modus lowongan kerja paruh waktu diawali dengan tawaran komisi Rp20.000–Rp50.000 hanya untuk menyukai video, mengikuti akun, atau memberi ulasan toko. Setelah komisi awal benar-benar dibayar untuk membangun kepercayaan, korban diminta masuk ke grup tugas berbayar yang mensyaratkan top-up dana semakin besar.',
    summary:
      'Skema perekrutan kerja daring fiktif di WhatsApp dan Telegram yang memancing korban lewat komisi tugas ringan lalu menjebak korban dalam tugas prabayar (prepaid task).',
    keywords: 'penipuan kerja paruh waktu like subscribe, modus tugas telegram top up, loker palsu',
    patternRows: [
      {
        pattern: 'Chat acak menawarkan gaji harian mudah',
        example: 'Kerja paruh waktu 15 menit dari HP, komisi Rp300rb–Rp1jt per hari.',
        riskSignal: 'FAKE_PRIZE / task scam',
      },
      {
        pattern: 'Transisi dari tugas gratis ke misi deposit',
        example: 'Untuk membuka tugas komisi 30%, pilih paket top-up terlebih dahulu.',
        riskSignal: 'Skema tugas berbayar ilegal',
      },
      {
        pattern: 'Tangkapan layar testimoni palsu di grup',
        example: 'Akun lain di grup Telegram berlomba mengirim bukti transfer profit.',
        riskSignal: 'Social proof rekayasa',
      },
    ],
    redFlags: [
      'Perusahaan resmi tidak pernah mewajibkan pelamar kerja menyetor uang atau melakukan top-up agar menerima gaji.',
      'Undangan kerja datang tiba-tiba lewat WhatsApp dari nomor luar negeri atau nomor tak dikenal.',
      'Alasan kesalahan sistem atau poin kurang dipakai untuk memaksa transfer susulan.',
    ],
    emergencySteps: [
      'Berhenti segera begitu tugas mulai meminta transfer uang pribadi atau pembelian produk.',
      'Jangan percaya tangkapan layar bukti cair di grup Telegram karena sebagian besar akun di grup tersebut dikendalikan oleh sindikat yang sama.',
      'Laporkan nomor rekening pengumpul dana dan domain tautan tugas di SELIDIKI.',
    ],
    faq: [
      {
        question: 'Kenapa di awal komisi memang benar-benar ditransfer ke rekening saya?',
        answer:
          'Transfer kecil di awal (umpan) sengaja dilakukan untuk menumbuhkan rasa percaya sehingga korban berani menyetor uang pribadi dalam jumlah jauh lebih besar pada tahap misi berbayar.',
      },
      {
        question: 'Apakah dana yang sudah disetor di misi top-up bisa kembali jika saya menyelesaikan tugas terakhir?',
        answer:
          'Dalam pola skema tugas berbayar, nominal syarat penarikan akan terus dinaikkan dengan berbagai alasan teknis. Hentikan transfer dan laporkan ke bank serta kepolisian.',
      },
    ],
    sampleText:
      'Halo kak, ada kerja paruh waktu cukup like & follow toko online penghasilan 500rb/hari. Gabung grup misi dan selesaikan deposit awal ke DANA 00000000009.',
    relatedSlugs: ['investasi-bodong-trading-crypto-scam', 'pinjol-ilegal-teror-dc'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'pengambilalihan-whatsapp-otp-call-forwarding',
    code: '07 / PEMBAJAKAN WHATSAPP',
    title: 'Pengambilalihan Akun WhatsApp via Kode OTP & Call Forwarding',
    shortTitle: 'Pembajakan WA & OTP',
    answerFirst:
      'Pengambilalihan akun WhatsApp terjadi ketika pelaku memancing korban membagikan kode verifikasi 6 digit (OTP) atau mengetik kode dial pengalihan panggilan (*21* / **21*). Setelah akun dikuasai, pelaku menghubungi keluarga dan rekan kerja korban untuk meminjam uang menggunakan rekening pihak ketiga.',
    summary:
      'Teknik rekayasa sosial yang mencuri kode OTP WhatsApp atau mengalihkan panggilan verifikasi suara agar pelaku bisa login ke akun korban dari perangkat lain.',
    keywords: 'whatsapp dibajak otp, penipuan call forwarding, cara mengamankan whatsapp verifikasi dua langkah',
    patternRows: [
      {
        pattern: 'Pura-pura salah kirim kode SMS 6 digit',
        example: 'Maaf kak, kode OTP saya nyasar ke nomor kakak, boleh minta tolong kirimkan?',
        riskSignal: 'OTP_PIN_REQUEST (+35)',
      },
      {
        pattern: 'Instruksi mengetik kode dial *21* atau **21*',
        example: 'Tekan **21*08xxx# untuk mengaktifkan paket bonus/pembatalan.',
        riskSignal: 'Call forwarding hijack',
      },
      {
        pattern: 'Pesan pinjam uang mendesak dari akun teman',
        example: 'Lagi butuh dana darurat sebentar, transfer ke rekening teman dulu nanti diganti.',
        riskSignal: 'Account takeover impersonation',
      },
    ],
    redFlags: [
      'Ada permintaan menyebutkan kode 6 digit yang baru masuk lewat SMS atau WhatsApp.',
      'Diminta menekan kode panggilan berawalan *21*, **21*, *61*, atau *67* diikuti nomor asing.',
      'Akun kenalan tiba-tiba meminjam uang mendesak ke rekening dengan nama berbeda.',
    ],
    emergencySteps: [
      'Aktifkan Verifikasi Dua Langkah (Two-Step Verification / PIN 6 digit) dan email pemulihan di Pengaturan WhatsApp.',
      'Untuk membatalkan seluruh pengalihan panggilan yang mungkin aktif, tekan ##002# di menu telepon.',
      'Jika akun sudah terlanjur keluar, login ulang dengan nomor Anda dan masukkan OTP baru; beri tahu kontak terdekat agar mengabaikan permintaan transfer.',
    ],
    faq: [
      {
        question: 'Apa fungsi kode ##002# di ponsel?',
        answer:
          'Kode ##002# adalah standar jaringan seluler GSM untuk menonaktifkan seluruh pengalihan panggilan (call forwarding) sehingga verifikasi suara OTP tidak diteruskan ke nomor lain.',
      },
      {
        question: 'Apakah PIN Verifikasi Dua Langkah WhatsApp mencegah pembajakan meski OTP bocor?',
        answer:
          'Ya. Meski seseorang mengetahui OTP SMS 6 digit, mereka tetap tidak bisa masuk tanpa memasukkan PIN Verifikasi Dua Langkah yang hanya Anda ketahui.',
      },
    ],
    sampleText:
      'Maaf kak tadi saya salah ketik nomor pas daftar akun, ada SMS kode 6 digit masuk ke HP kakak? Tolong kirim segera ya penting sekali.',
    relatedSlugs: ['social-engineering-mengaku-keluarga-polisi-pajak', 'phishing-mobile-banking-tarif-transfer'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    slug: 'social-engineering-mengaku-keluarga-polisi-pajak',
    code: '08 / REKAYASA SOSIAL',
    title: 'Mengaku Keluarga, Polisi, atau Pegawai Pajak (Social Engineering & Voice Scam)',
    shortTitle: 'Impersonasi Pejabat & Keluarga',
    answerFirst:
      'Modus rekayasa sosial (social engineering) memanfaatkan kepanikan atau rasa hormat korban dengan mengaku sebagai anggota keluarga yang terkena musibah, aparat kepolisian, atau pegawai pajak/bea cukai. Pelaku menekan korban agar tidak menutup telepon dan segera mentransfer uang tebusan atau penyelesaian masalah.',
    summary:
      'Manipulasi psikologis melalui telepon atau chat yang menciptakan skenario darurat palsu (kecelakaan, penangkapan, tagihan pajak/bea cukai) untuk memaksa transfer cepat.',
    keywords: 'penipuan mengaku polisi pajak, penipuan keluarga kecelakaan, voice scam social engineering',
    patternRows: [
      {
        pattern: 'Panggilan mendesak dengan nomor baru',
        example: 'Ini nomor baru, jangan tutup teleponnya, anak/adik sedang di kantor polisi.',
        riskSignal: 'URGENCY_IMPERSONATION (+15)',
      },
      {
        pattern: 'Permintaan biaya tebusan atau pajak paket',
        example: 'Paket tertahan bea cukai, bayar denda sekarang ke rekening petugas.',
        riskSignal: 'Impersonasi instansi resmi',
      },
      {
        pattern: 'Larangan menghubungi pihak keluarga lain',
        example: 'Jangan beri tahu siapa-siapa dulu agar prosesnya cepat selesai.',
        riskSignal: 'Isolasi korban',
      },
    ],
    redFlags: [
      'Pembayaran instansi resmi diminta ditransfer ke rekening bank atas nama pribadi, bukan kode billing negara (MPN/VA resmi).',
      'Penelepon melarang Anda menutup telepon untuk melakukan pengecekan silang.',
      'Suara atau gaya bicara terdengar terburu-buru dengan klaim sedang berganti nomor.',
    ],
    emergencySteps: [
      'Tutup telepon dan lakukan verifikasi langsung ke nomor asli anggota keluarga atau call center resmi instansi terkait.',
      'Ingat bahwa pembayaran pajak, denda tilang, dan bea cukai resmi hanya menggunakan kode billing/Virtual Account negara, tidak pernah ke rekening perorangan.',
      'Cek nomor telepon dan rekening tujuan pada SELIDIKI Check sebelum mengambil tindakan apa pun.',
    ],
    faq: [
      {
        question: 'Bagaimana memastikan telepon dari keluarga atau instansi bukan rekayasa suara (AI voice cloning)?',
        answer:
          'Putus panggilan terlebih dahulu, lalu hubungi langsung nomor kontak asli yang tersimpan di buku telepon Anda atau lakukan panggilan video.',
      },
      {
        question: 'Apakah bea cukai atau polisi meminta transfer ke rekening pribadi?',
        answer:
          'Tidak pernah. Seluruh penerimaan negara bukan pajak (PNBP), denda, maupun bea masuk disetor melalui kode billing resmi negara.',
      },
    ],
    sampleText:
      'Halo pak, paket kiriman dari luar negeri tertahan di bea cukai. Segera bayar denda admin Rp3,5 juta hari ini ke BRI 000000000000008 atau hubungi +6281100000008.',
    relatedSlugs: ['pengambilalihan-whatsapp-otp-call-forwarding', 'penipuan-segitiga-jual-beli-rekening-mencurigakan'],
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
];

export function getModusBySlug(slug: string): ModusEntry | undefined {
  return modusCatalog.find((item) => item.slug === slug);
}
