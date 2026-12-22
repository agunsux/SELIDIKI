import 'dart:async';

// Keep Flutter's bundled Material compatibility API on the pinned SDK.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'core/api/v1_client.dart';
import 'core/services/shield_bridge_service.dart';
import 'core/storage/mobile_store.dart';
import 'features/account_report.dart';
import 'features/check_result_card.dart';
import 'features/delete_account.dart';
import 'features/onboarding_cards.dart';
import 'features/shield_center.dart';
import 'models/mobile_models.dart';
import 'models/v1_models.dart';

const native = MethodChannel('id.selidiki.selidiki/native');
const vault = FlutterSecureStorage();
const sessionKey = 'selidiki_session_v19';
const onboardingKey = 'onboarding_done';
void main() => runApp(const ProviderScope(child: SelidikiApp()));

Future<void> openOfficial(BuildContext context, String path) async {
  if (!await launchUrl(
        Uri.https('selidiki.id', path),
        mode: LaunchMode.externalApplication,
      ) &&
      context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Tidak dapat membuka browser.')),
    );
  }
}

class SelidikiApp extends StatelessWidget {
  const SelidikiApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'SELIDIKI',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff165443)),
      scaffoldBackgroundColor: const Color(0xfffaf8ef),
      inputDecorationTheme: const InputDecorationThemeData(
        border: OutlineInputBorder(),
      ),
    ),
    home: const Desk(),
  );
}

class Desk extends ConsumerStatefulWidget {
  const Desk({super.key});
  @override
  ConsumerState<Desk> createState() => _DeskState();
}

class _DeskState extends ConsumerState<Desk> with WidgetsBindingObserver {
  final query = TextEditingController();
  final filter = TextEditingController();
  final number = TextEditingController();
  final feedbackKey = GlobalKey();
  bool retryCheck = false;
  Map protection = {};
  String localDetail = '';
  DirectorySnapshot? snapshot;
  MobileStore? store;
  PublicStats? stats;
  Json? radar, user;
  CheckResult? result;
  DirectoryEntry? bank;
  String folder = 'pindar_ojk',
      error = '',
      directoryError = '',
      radarError = '';
  int tab = 0, request = 0;
  bool busy = false,
      fetching = false,
      bankMode = false,
      keepHistory = true,
      onboardingDone = true;
  Timer? refreshTimer;
  V1Client get api => ref.read(v1ClientProvider);

  Future<void> shieldStatus() async {
    final data = await ShieldBridgeService.call<Map>('status');
    if (mounted) setState(() => protection = data ?? {});
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    native.setMethodCallHandler((call) async {
      if (call.method == 'sharedText') receive(call.arguments);
      if (mounted && call.method == 'localDetail') {
        Navigator.of(context).popUntil((route) => route.isFirst);
        setState(() {
          tab = 0;
          bankMode = false;
          request++;
          busy = false;
          result = null;
          error = '';
          localDetail = (call.arguments as List).whereType<String>().join(
            ' · ',
          );
        });
      }
    });
    unawaited(start());
    unawaited(shieldStatus());
    refreshTimer = Timer.periodic(
      const Duration(hours: 1),
      (_) => unawaited(refresh()),
    );
  }

  Future<void> start() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      store = MobileStore(prefs);
      snapshot = store!.read();
      keepHistory = prefs.getBool('keep_scan_history') ?? true;
      onboardingDone = prefs.getBool(onboardingKey) ?? false;
    });
    unawaited(refresh());
    unawaited(restoreSession());
    try {
      receive(await native.invokeMethod<String>('takeSharedText'));
    } on MissingPluginException {
      /* Tests and non-Android previews. */
    }
  }

  Future<void> completeOnboarding() async {
    if (mounted) setState(() => onboardingDone = true);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(onboardingKey, true);
  }

  Future<void> openShieldCenter() async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(builder: (_) => const ShieldCenterScreen()),
    );
    await shieldStatus();
  }

  void openGuideSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: OnboardingCards(
            onDone: () {
              Navigator.pop(sheetContext);
              unawaited(completeOnboarding());
            },
            onOpenShield: () {
              Navigator.pop(sheetContext);
              unawaited(completeOnboarding());
              unawaited(openShieldCenter());
            },
          ),
        ),
      ),
    );
  }

  Future<void> restoreSession() async {
    try {
      final token = await vault.read(key: sessionKey);
      if (!mounted || token == null) return;
      ref.read(userJwtProvider.notifier).state = token;
      final restored = await api.me();
      if (mounted) setState(() => user = restored);
    } on ApiFailure catch (e) {
      if (mounted && e.status == 401) {
        ref.read(userJwtProvider.notifier).state = null;
        await vault.delete(key: sessionKey);
      }
    } on PlatformException {
      /* Stay in guest mode if the vault is unavailable. */
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(refresh());
      unawaited(shieldStatus());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    native.setMethodCallHandler(null);
    refreshTimer?.cancel();
    query.dispose();
    filter.dispose();
    number.dispose();
    super.dispose();
  }

  void receive(Object? raw) {
    if (!mounted) return;
    final value = parseSharedText(raw);
    if (value == null) return;
    Navigator.of(context).popUntil((route) => route.isFirst);
    setState(() {
      tab = 0;
      bankMode = false;
      query.text = value;
      localDetail = '';
    });
    unawaited(check());
  }

  Future<void> refresh({bool force = false}) async {
    if (fetching || store == null) return;
    setState(() {
      fetching = true;
      directoryError = '';
    });
    final client = api;
    unawaited(() async {
      try {
        final next = PublicStats(await client.publicGet('stats/public'));
        if (mounted) setState(() => stats = next);
      } on ApiFailure {
        /* Keep the last available counts. */
      }
    }());
    try {
      final next = await store!.refresh(client, force: force);
      if (mounted) setState(() => snapshot = next);
      if (next != null) unawaited(ShieldBridgeService.sync(next));
    } on ApiFailure catch (e) {
      if (mounted) setState(() => directoryError = e.message);
    } finally {
      if (mounted) setState(() => fetching = false);
    }
  }

  Future<void> check() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final id = ++request;
    void reveal() => WidgetsBinding.instance.addPostFrameCallback((_) {
      final anchor = feedbackKey.currentContext;
      if (mounted && tab == 0 && id == request && anchor != null) {
        Scrollable.ensureVisible(anchor, alignment: 0.12);
      }
    });
    final value = (bankMode ? number.text : query.text).trim();
    final code = bank?.lookupBankCode ?? '';
    if (value.isEmpty ||
        value.length > 10000 ||
        (bankMode &&
            (code.isEmpty || !RegExp(r'^\d{6,20}$').hasMatch(value)))) {
      setState(() {
        busy = false;
        retryCheck = false;
        result = null;
        error = bankMode && code.isEmpty
            ? 'Pilih nama bank terlebih dahulu'
            : bankMode
            ? 'Pilih bank dan masukkan nomor rekening (6–20 digit).'
            : 'Isi kueri hingga 10.000 karakter.';
      });
      reveal();
      return;
    }
    setState(() {
      retryCheck = false;
      busy = true;
      error = '';
      result = null;
    });
    reveal();
    try {
      final data = bankMode
          ? await api.bankLookup(code, value)
          : await api.search(value);
      if (!mounted || id != request) return;
      final next = CheckResult(data);
      setState(() => result = next);
      if (keepHistory) await store?.remember(next);
    } on ApiFailure catch (e) {
      if (mounted && id == request)
        setState(() {
          error = e.message;
          retryCheck = true;
        });
    } finally {
      if (mounted && id == request) setState(() => busy = false);
      reveal();
    }
  }

  Future<void> speech() async {
    try {
      final speech = await native.invokeMethod<String>('dictate');
      if (mounted && speech != null) query.text = speech;
    } on PlatformException catch (e) {
      if (mounted) {
        setState(() => error = e.message ?? 'Dikte suara tidak tersedia.');
      }
    } on MissingPluginException {
      if (mounted) {
        setState(
          () => error = 'Dikte suara tersedia pada Android yang mendukungnya.',
        );
      }
    }
  }

  Future<void> loadRadar() async {
    try {
      final data = await api.publicGet('radar');
      if (mounted) {
        setState(() {
          radar = data;
          radarError = '';
        });
      }
    } on ApiFailure catch (e) {
      if (mounted) setState(() => radarError = e.message);
    }
  }

  void account() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => AccountPage(
          api: api,
          user: user,
          onSession: (token, data) async {
            if (token == null) {
              await vault.delete(key: sessionKey);
            } else {
              await vault.write(key: sessionKey, value: token);
            }
            if (mounted) {
              ref.read(userJwtProvider.notifier).state = token;
              setState(() => user = data);
            }
          },
        ),
      ),
    );
  }

  Future<void> clearDeletedAccount() async {
    ref.read(userJwtProvider.notifier).state = null;
    setState(() {
      user = null;
      request++;
      busy = false;
      result = null;
      error = '';
      bank = null;
      query.clear();
      number.clear();
    });
    await Future.wait([vault.delete(key: sessionKey), store!.clearHistory()]);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text(
        'SELIDIKI',
        style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 2),
      ),
      actions: [
        IconButton(
          tooltip: 'Panduan cepat',
          onPressed: openGuideSheet,
          icon: const Icon(Icons.help_outline),
        ),
        TextButton.icon(
          onPressed: account,
          icon: const Icon(Icons.person_outline),
          label: Text(user == null ? 'Masuk' : 'Akun'),
        ),
      ],
    ),
    body: SafeArea(
      top: false,
      child: IndexedStack(
        index: tab,
        children: [
          home(),
          directory(),
          radarPage(),
          ReportPage(api: api, signedIn: user != null, onSignIn: account),
          privacy(),
        ],
      ),
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: tab,
      onDestinationSelected: (i) {
        setState(() => tab = i);
        if (i == 2) unawaited(loadRadar());
      },
      destinations: const [
        NavigationDestination(icon: Icon(Icons.manage_search), label: 'Cek'),
        NavigationDestination(
          icon: Icon(Icons.menu_book_outlined),
          label: 'Direktori',
        ),
        NavigationDestination(icon: Icon(Icons.radar), label: 'Radar'),
        NavigationDestination(icon: Icon(Icons.flag_outlined), label: 'Lapor'),
        NavigationDestination(
          icon: Icon(Icons.shield_outlined),
          label: 'Privasi',
        ),
      ],
    ),
  );

  Widget home() => ListView(
    padding: const EdgeInsets.all(18),
    children: [
      if (!onboardingDone)
        OnboardingCards(
          onDone: () => unawaited(completeOnboarding()),
          onOpenShield: () {
            unawaited(completeOnboarding());
            unawaited(openShieldCenter());
          },
        ),
      if (localDetail.isNotEmpty)
        Card(
          color: const Color(0xfffdecef),
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            leading: const Icon(Icons.warning_amber, color: Color(0xff981f30)),
            title: const Text('Detail peringatan lokal'),
            subtitle: Text(localDetail),
          ),
        ),
      if (tab == 0) SmartClipboardBanner(onCheck: receive),
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: const Color(0xff153e33),
          borderRadius: BorderRadius.circular(20),
        ),
        child: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '01  /  MEJA CEK',
              style: TextStyle(
                color: Color(0xffc9ed9f),
                letterSpacing: 2,
                fontWeight: FontWeight.bold,
              ),
            ),
            SizedBox(height: 10),
            Text(
              'Cek dulu.\nBaru bertindak.',
              style: TextStyle(
                color: Colors.white,
                fontSize: 34,
                height: 1.05,
                fontWeight: FontWeight.w800,
              ),
            ),
            SizedBox(height: 10),
            Text(
              'Ada pesan, link, nomor, atau rekening yang bikin ragu? Cek dulu di SELIDIKI sebelum bertindak.',
              style: TextStyle(color: Colors.white),
            ),
            SizedBox(height: 6),
            Text(
              'Cek sebagai tamu, tanpa membuat akun.',
              style: TextStyle(color: Color(0xffd7ebe2)),
            ),
          ],
        ),
      ),
      const SizedBox(height: 14),
      Card(
        child: ListTile(
          leading: const Icon(Icons.shield_outlined),
          title: Text(
            'Perisai Notifikasi (Opsional) · ${protection['chat'] == true && protection['alerts'] != false
                ? 'Aktif'
                : protection['chat'] == true && protection['alerts'] == false
                ? 'Perlu Izin Notifikasi'
                : 'Mati'}',
          ),
          subtitle: Text(
            '${protection['count'] ?? 0} peringatan lokal · 100% di HP\nSinkron: ${snapshot?.syncedAt == null ? 'belum tersedia' : formatStamp(snapshot!.syncedAt!)}',
          ),
          trailing: const Icon(Icons.chevron_right),
          onTap: openShieldCenter,
        ),
      ),
      const SizedBox(height: 14),
      SegmentedButton<bool>(
        segments: const [
          ButtonSegment(value: false, label: Text('Cek universal')),
          ButtonSegment(value: true, label: Text('Rekening')),
        ],
        selected: {bankMode},
        onSelectionChanged: (s) => setState(() {
          bankMode = s.single;
          result = null;
          error = '';
          request++;
          busy = false;
        }),
      ),
      const SizedBox(height: 12),
      if (bankMode) ...[
        OutlinedButton.icon(
          onPressed: selectBank,
          icon: const Icon(Icons.account_balance),
          label: Text(bank?.name ?? 'Cari dan pilih bank'),
        ),
        TextField(
          controller: number,
          keyboardType: TextInputType.number,
          maxLength: 25,
          decoration: const InputDecoration(labelText: 'Nomor rekening'),
        ),
      ] else ...[
        TextField(
          controller: query,
          minLines: 2,
          maxLines: 5,
          maxLength: 10000,
          decoration: const InputDecoration(
            labelText: 'Tautan, nama, nomor HP atau teks chat',
            alignLabelWithHint: true,
          ),
        ),
        Wrap(
          spacing: 8,
          children: [
            TextButton.icon(
              onPressed: () async {
                final value = parseSharedText(
                  (await Clipboard.getData(Clipboard.kTextPlain))?.text,
                );
                if (mounted && value != null) query.text = value;
              },
              icon: const Icon(Icons.paste),
              label: const Text('Tempel'),
            ),
            TextButton.icon(
              onPressed: speech,
              icon: const Icon(Icons.mic_none),
              label: const Text('Dikte suara'),
            ),
          ],
        ),
      ],
      const Text(
        'Isian cek dikirim ke SELIDIKI. Jangan sertakan OTP, PIN, atau kata sandi.',
      ),
      const SizedBox(height: 8),
      FilledButton.icon(
        onPressed: busy ? null : check,
        icon: const Icon(Icons.search),
        label: Text(busy ? 'Sedang memeriksa…' : 'Periksa sekarang'),
      ),
      SizedBox(key: feedbackKey, height: 1),
      if (busy)
        const LinearProgressIndicator(semanticsLabel: 'Sedang memeriksa'),
      if (error.isNotEmpty)
        Text(
          error,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      if (result case final found?) CheckResultCard(result: found),
      if (error.isNotEmpty && retryCheck)
        OutlinedButton(onPressed: check, child: const Text('Coba Lagi')),
      const SizedBox(height: 20),
      Text('CAKUPAN DATA', style: Theme.of(context).textTheme.labelLarge),
      ListTile(
        title: const Text('Lokal Indonesia'),
        trailing: Text('${stats?.total('indonesia_local') ?? '—'}'),
      ),
      ListTile(
        title: const Text('Indikator global'),
        trailing: Text('${stats?.total('global_threat_intel') ?? '—'}'),
      ),
      ListTile(
        title: const Text('Direktori resmi OJK/BI'),
        trailing: Text(
          snapshot == null
              ? '—'
              : '${snapshot!.meta.counts.values.whereType<int>().fold(0, (a, b) => a + b)}',
        ),
      ),
    ],
  );

  Future<void> selectBank() async {
    final selected = await showSearch<DirectoryEntry?>(
      context: context,
      delegate: BankSearch(snapshot?.entries('bank_id') ?? []),
    );
    if (mounted && selected != null) {
      setState(() {
        bank = selected;
        error = '';
      });
    }
  }

  Widget directory() {
    final entries = snapshot?.entries(folder) ?? [];
    final visible = entries
        .where((e) => e.index.contains(filter.text.trim().toLowerCase()))
        .toList();
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Direktori regulator',
                style: Theme.of(context).textTheme.headlineMedium,
              ),
              Text(
                snapshot?.syncedAt == null
                    ? 'Belum ada cache di perangkat.'
                    : 'Terakhir sinkron: ${formatStamp(snapshot!.syncedAt!)} • tersedia offline',
              ),
              if (fetching) const LinearProgressIndicator(),
              if (directoryError.isNotEmpty) Text(directoryError),
              Wrap(
                spacing: 6,
                children: [
                  for (final entry in MobileStore.folders.entries)
                    ChoiceChip(
                      label: Text(
                        '${entry.value}${snapshot == null ? '' : ' (${snapshot!.entries(entry.key).length})'}',
                      ),
                      selected: folder == entry.key,
                      onSelected: (_) => setState(() => folder = entry.key),
                    ),
                ],
              ),
              TextField(
                controller: filter,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  prefixIcon: Icon(Icons.search),
                  labelText: 'Cari nama atau singkatan',
                ),
              ),
              TextButton(
                onPressed: fetching ? null : () => refresh(force: true),
                child: const Text('Sinkronkan sekarang'),
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView.builder(
            itemCount: visible.length,
            itemBuilder: (_, i) {
              final e = visible[i];
              return ListTile(
                title: Text(e.name),
                subtitle: Text(
                  [
                    e.company,
                    ...e.domains,
                    text(e.json['verified_as_of']),
                    text(e.json['category_label']),
                  ].where((s) => s.isNotEmpty).join(' · '),
                ),
                onTap: () => showDialog<void>(
                  context: context,
                  builder: (context) => AlertDialog(
                    title: Text(e.name),
                    content: SelectableText(
                      [
                        e.company,
                        ...e.domains,
                        text(e.json['source_reference']),
                        'Snapshot bukan jaminan keamanan; cocokkan domain dan periksa status terkini.',
                      ].where((s) => s.isNotEmpty).join('\n\n'),
                    ),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(context),
                        child: const Text('Tutup'),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget radarPage() => ListView(
    padding: const EdgeInsets.all(18),
    children: [
      Text('Radar modus', style: Theme.of(context).textTheme.headlineMedium),
      Text(
        text(
          radar?['privacyNotice'],
          'Statistik agregat tanpa identitas pelapor.',
        ),
      ),
      if (radar?['categoriesVerifiedOnly'] == false)
        const Text('Tren dapat mencakup laporan yang belum diverifikasi.'),
      if (radarError.isNotEmpty) Text(radarError),
      for (final row in items(radar?['topCategories']))
        ListTile(
          title: Text(text(row['category']).replaceAll('_', ' ')),
          trailing: Text('${row['count']}'),
        ),
      TextButton(onPressed: loadRadar, child: const Text('Muat ulang Radar')),
    ],
  );

  Widget privacy() => ListView(
    padding: const EdgeInsets.all(18),
    children: [
      Text('Pusat privasi', style: Theme.of(context).textTheme.headlineMedium),
      const SizedBox(height: 8),
      const Text(
        'Riwayat lokal berisi status, waktu, dan label terbatas. Teks chat dan nomor utuh tidak disimpan di riwayat.',
      ),
      const SizedBox(height: 6),
      const Text(
        'Dikte suara menggunakan layanan pengenal suara bawaan perangkat Android Anda. SELIDIKI tidak mengunggah atau menyimpan rekaman audio ke server SELIDIKI.',
      ),
      SwitchListTile(
        title: const Text('Simpan riwayat pada perangkat'),
        value: keepHistory,
        onChanged: (value) async {
          setState(() => keepHistory = value);
          await (await SharedPreferences.getInstance()).setBool(
            'keep_scan_history',
            value,
          );
        },
      ),
      ListTile(
        leading: const Icon(Icons.help_outline),
        title: const Text('Buka panduan cepat (2 kartu)'),
        onTap: openGuideSheet,
      ),
      ListTile(
        leading: const Icon(Icons.shield_outlined),
        title: const Text('Atur Perisai Notifikasi (Opsional)'),
        onTap: openShieldCenter,
      ),
      ListTile(
        title: const Text('Cari riwayat lokal'),
        onTap: () => showSearch<void>(
          context: context,
          delegate: HistorySearch(store?.history() ?? []),
        ),
      ),
      ListTile(
        title: const Text('Hapus riwayat lokal'),
        onTap: () async {
          await store?.clearHistory();
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(content: Text('Riwayat lokal dihapus.')),
            );
          }
        },
      ),
      ListTile(
        title: const Text('Kebijakan privasi'),
        onTap: () => openOfficial(context, '/privacy'),
      ),
      if (user == null)
        ListTile(
          title: const Text('Hapus akun lewat web'),
          onTap: () => openOfficial(context, '/hapus-akun'),
        )
      else
        ListTile(
          title: const Text('Hapus Akun Permanen'),
          leading: const Icon(Icons.person_remove_outlined),
          subtitle: user?['role'] == 'admin'
              ? const Text('Akun administrator dilindungi.')
              : null,
          onTap: store == null || user?['role'] == 'admin'
              ? null
              : () => confirmAccountDeletion(
                  context,
                  api: api,
                  clearLocalData: clearDeletedAccount,
                ),
        ),
      ListTile(
        title: const Text('Ajukan sanggahan'),
        onTap: () => openOfficial(context, '/sanggah'),
      ),
      const Text(
        'Menghapus riwayat lokal tidak menghapus akun atau data server.',
      ),
    ],
  );
}

String formatStamp(DateTime t) => t.toLocal().toString().substring(0, 16);

class BankSearch extends SearchDelegate<DirectoryEntry?> {
  BankSearch(this.banks)
    : super(searchFieldLabel: 'Nama, singkatan atau kode bank');
  final List<DirectoryEntry> banks;
  @override
  List<Widget> buildActions(BuildContext context) => [
    IconButton(onPressed: () => query = '', icon: const Icon(Icons.clear)),
  ];
  @override
  Widget buildLeading(BuildContext context) =>
      BackButton(onPressed: () => close(context, null));
  @override
  Widget buildResults(BuildContext context) => buildSuggestions(context);
  @override
  Widget buildSuggestions(BuildContext context) => banks.isEmpty
      ? const Center(child: Text('Sinkronkan direktori bank terlebih dahulu.'))
      : ListView(
          children: [
            for (final e in banks.where(
              (b) => b.index.contains(query.trim().toLowerCase()),
            ))
              ListTile(
                title: Text(e.name),
                enabled: e.lookupBankCode.isNotEmpty,
                subtitle: Text(
                  e.lookupBankCode.isEmpty
                      ? 'Lookup rekening belum tersedia'
                      : e.bankCode.isNotEmpty
                      ? 'Kode transfer ${e.bankCode}'
                      : 'BIC ${e.json['bank_bic'] ?? e.lookupBankCode}',
                ),
                onTap: e.lookupBankCode.isEmpty
                    ? null
                    : () => close(context, e),
              ),
          ],
        );
}

class HistorySearch extends SearchDelegate<void> {
  HistorySearch(this.rows)
    : super(searchFieldLabel: 'Cari status, jenis, atau label');
  final List<Json> rows;
  @override
  List<Widget> buildActions(BuildContext context) => [
    IconButton(onPressed: () => query = '', icon: const Icon(Icons.clear)),
  ];
  @override
  Widget buildLeading(BuildContext context) =>
      BackButton(onPressed: () => close(context, null));
  @override
  Widget buildResults(BuildContext context) => buildSuggestions(context);
  @override
  Widget buildSuggestions(BuildContext context) => ListView(
    children: [
      if (rows.isEmpty) const ListTile(title: Text('Riwayat lokal kosong.')),
      for (final row in rows.where(
        (r) => r.values.join(' ').toLowerCase().contains(query.toLowerCase()),
      ))
        ListTile(
          title: Text(text(row['verdict'])),
          subtitle: Text(
            [
              row['type'],
              row['label'],
              text(row['at']).replaceFirst('T', ' ').split('.').first,
            ].whereType<String>().join(' · '),
          ),
        ),
    ],
  );
}
