// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/services/shield_bridge_service.dart';

class ShieldCenterScreen extends StatefulWidget {
  const ShieldCenterScreen({super.key});
  @override
  State<ShieldCenterScreen> createState() => _Center();
}

class _Center extends State<ShieldCenterScreen> with WidgetsBindingObserver {
  Map state = {};
  bool pending = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s == AppLifecycleState.resumed) refresh();
  }

  Future<void> refresh() async {
    final data = await ShieldBridgeService.call<Map>('status');
    if (mounted) setState(() => state = data ?? {});
  }

  Future<void> change(String key, bool on) async {
    if (pending) return;
    setState(() => pending = true);
    try {
      if (on && key == 'chat') {
        final ok = await showDialog<bool>(
          context: context,
          builder: (c) => AlertDialog(
            title: const Text('Aktifkan Perisai Notifikasi (Opsional)?'),
            content: const Text(
              'SELIDIKI membaca teks notifikasi pesan masuk HANYA di dalam HP Anda (100% pemindaian lokal, tanpa mengirim isi chat atau pengirim ke server SELIDIKI) untuk mendeteksi:\n'
              '• Indikasi tautan phishing/kloning bank, e-wallet, atau OJK\n'
              '• Permintaan OTP/PIN/CVV yang mendesak\n'
              '• Kecocokan nama entitas ilegal (snapshot offline Satgas PASTI)\n'
              '• Indikasi nama file .apk bila tampil di notifikasi\n\n'
              'Anda tetap dapat mengecek pesan lewat menu Bagikan → SELIDIKI tanpa izin ini, dan dapat mematikannya kapan saja.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(c, false),
                child: const Text('Nanti Saja'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(c, true),
                child: const Text('Saya Mengerti, Lanjutkan'),
              ),
            ],
          ),
        );
        if (ok != true) return;
      }
      if (on && await ShieldBridgeService.call<bool>('alerts') != true) {
        message(
          'Aktifkan izin notifikasi dan kanal peringatan di pengaturan HP.',
        );
        return;
      }
      final ok = await ShieldBridgeService.call<bool>(key, on);
      if (key == 'simulate') {
        message(
          ok == true
              ? 'Notifikasi simulasi dikirim (tidak menambah penghitung ancaman).'
              : 'Notifikasi tidak tersedia.',
        );
      }
      await refresh();
    } finally {
      if (mounted) setState(() => pending = false);
    }
  }

  void message(String s) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final enabled = state['chat'] == true;
    final alertsOk = state['alerts'] != false;
    final statusLabel = enabled && alertsOk
        ? 'Aktif'
        : enabled && !alertsOk
        ? 'Perlu Izin Notifikasi'
        : 'Mati (Opsional)';
    return Scaffold(
      appBar: AppBar(title: const Text('Perisai Notifikasi (Opsional)')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Card(
            child: ListTile(
              leading: Icon(Icons.share_outlined),
              title: Text('Alur Utama: Share Sheet (Tanpa Izin Notifikasi)'),
              subtitle: Text(
                'Tekan tahan pesan → Bagikan → SELIDIKI. Di aplikasi yang mendukung seleksi teks, Anda juga dapat menyorot teks lalu memilih "Cek di SELIDIKI".',
              ),
            ),
          ),
          const SizedBox(height: 8),
          Card(
            child: Column(
              children: [
                SwitchListTile(
                  title: const Text('Perisai Notifikasi (Opsional)'),
                  subtitle: Text(
                    'Status: $statusLabel · ${state['count'] ?? 0} peringatan lokal nyata.\n100% pemindaian lokal di HP; nol pengiriman isi chat ke server.',
                  ),
                  value: enabled,
                  onChanged: pending ? null : (v) => change('chat', v),
                ),
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 0, 16, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '4 pola yang dipindai lokal di notifikasi:',
                        style: TextStyle(fontWeight: FontWeight.w600),
                      ),
                      SizedBox(height: 4),
                      Text(
                        '• Tautan phishing/kloning domain bank, e-wallet, atau OJK\n'
                        '• Permintaan kode OTP/PIN/CVV disertai desakan\n'
                        '• Nama entitas ilegal dari snapshot offline Satgas PASTI\n'
                        '• Indikasi nama file .apk bila muncul di teks notifikasi',
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: pending ? null : () => change('simulate', true),
            icon: const Icon(Icons.notifications_active_outlined),
            label: const Text('Uji Simulasi Peringatan'),
          ),
          const Padding(
            padding: EdgeInsets.only(top: 6, bottom: 12),
            child: Text(
              'Simulasi hanya menguji tampilan notifikasi peringatan dan tidak menambah jumlah ancaman nyata.',
              style: TextStyle(fontSize: 12),
            ),
          ),
          const Card(
            color: Color(0xfff5f1e3),
            child: Padding(
              padding: EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(Icons.info_outline, size: 18),
                      SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Batasan & Tips HP (Xiaomi/Oppo/Vivo/Samsung)',
                          style: TextStyle(fontWeight: FontWeight.bold),
                        ),
                      ),
                    ],
                  ),
                  SizedBox(height: 6),
                  Text(
                    '• Android 15+ dapat menyembunyikan isi notifikasi sensitif atau kode OTP secara otomatis sehingga tidak dapat dibaca.\n'
                    '• Pesan pada chat yang sedang terbuka atau jika pratinjau notifikasi dimatikan tidak akan memicu peringatan.\n'
                    '• Penghemat baterai di Xiaomi (MIUI/HyperOS), Oppo (ColorOS), Vivo (FuntouchOS), dan Samsung (One UI) dapat menghentikan layanan latar. Untuk menjaga perisai tetap aktif, buka Pengaturan Aplikasi → SELIDIKI → Baterai → pilih "Tidak dibatasi" / kecualikan dari penghemat baterai.',
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class SmartClipboardBanner extends StatefulWidget {
  const SmartClipboardBanner({super.key, required this.onCheck});
  final ValueChanged<String> onCheck;
  @override
  State<SmartClipboardBanner> createState() => _Clipboard();
}

class _Clipboard extends State<SmartClipboardBanner>
    with WidgetsBindingObserver {
  String? candidate, ignored;
  int generation = 0;

  bool get visible {
    if (!mounted) return false;
    final state = WidgetsBinding.instance.lifecycleState;
    final isForeground = state == null || state == AppLifecycleState.resumed;
    final isCurrentRoute = ModalRoute.of(context)?.isCurrent ?? true;
    return isForeground && isCurrentRoute;
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => read());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    generation++;
    if (s == AppLifecycleState.resumed) {
      read();
    } else if (candidate != null) {
      setState(() => candidate = null);
    }
  }

  Future<void> read() async {
    if (!visible) return;
    final id = ++generation;
    try {
      final v =
          (await Clipboard.getData(Clipboard.kTextPlain))?.text?.trim() ?? '';
      if (!visible || id != generation) return;
      final uri = Uri.tryParse(v);
      final match =
          v.length <= 2048 &&
          (RegExp(r'^(?:(?:08|\+628)\d{7,12}|\d{8,16})$').hasMatch(v) ||
              (uri != null &&
                  {'https', 'http'}.contains(uri.scheme) &&
                  uri.host.isNotEmpty &&
                  !v.contains(RegExp(r'\s'))));
      setState(() => candidate = match && v != ignored ? v : null);
    } on PlatformException {
      return;
    } on MissingPluginException {
      return;
    }
  }

  @override
  Widget build(BuildContext context) => candidate == null
      ? const SizedBox.shrink()
      : Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            leading: const Icon(Icons.content_paste_search),
            title: TextButton(
              onPressed: () {
                final v = candidate!;
                dismiss();
                widget.onCheck(v);
              },
              child: const Text('Cek yang baru disalin?'),
            ),
            subtitle: const Text(
              'Hanya dikirim ke SELIDIKI setelah Anda mengetuk.',
              style: TextStyle(fontSize: 12),
            ),
            trailing: IconButton(
              tooltip: 'Abaikan',
              icon: const Icon(Icons.close),
              onPressed: dismiss,
            ),
          ),
        );

  void dismiss() => setState(() {
    ignored = candidate;
    candidate = null;
  });
}
