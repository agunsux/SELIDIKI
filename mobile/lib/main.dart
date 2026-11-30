import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/api/v1_client.dart';
import 'features/entity_check_screen.dart';
import 'features/report_screen.dart';
import 'features/scan_screen.dart';

void main() => runApp(const ProviderScope(child: SelidikiApp()));

class SelidikiApp extends StatelessWidget {
  const SelidikiApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'SELIDIKI Check',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff175743)),
      scaffoldBackgroundColor: const Color(0xfff9f7ef),
      inputDecorationTheme: const InputDecorationThemeData(border: OutlineInputBorder()),
    ),
    home: const _MvpHome(),
  );
}

class _MvpHome extends ConsumerStatefulWidget {
  const _MvpHome();
  @override
  ConsumerState<_MvpHome> createState() => _MvpHomeState();
}

class _MvpHomeState extends ConsumerState<_MvpHome> {
  int _tab = 0;
  int _session = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('SELIDIKI / CHECK'),
      actions: [IconButton(
        icon: Icon(ref.watch(userJwtProvider) == null ? Icons.lock_outline : Icons.lock_open),
        tooltip: 'Akses API',
        onPressed: () async {
          final token = await showDialog<String>(context: context, builder: (_) => const _AccessDialog());
          if (!mounted || token == null) return;
          ref.read(userJwtProvider.notifier).state = token.isEmpty ? null : token;
          setState(() => _session++);
        },
      )],
    ),
    body: SafeArea(top: false, child: IndexedStack(
      key: ValueKey(_session), index: _tab,
      children: const [ScanScreen(), EntityCheckScreen(), ReportScreen()],
    )),
    bottomNavigationBar: NavigationBar(
      selectedIndex: _tab, onDestinationSelected: (value) => setState(() => _tab = value),
      destinations: const [
        NavigationDestination(icon: Icon(Icons.text_snippet_outlined), label: 'Pindai'),
        NavigationDestination(icon: Icon(Icons.search), label: 'Cek'),
        NavigationDestination(icon: Icon(Icons.flag_outlined), label: 'Lapor'),
      ],
    ),
  );
}

class _AccessDialog extends StatefulWidget {
  const _AccessDialog();
  @override
  State<_AccessDialog> createState() => _AccessDialogState();
}

class _AccessDialogState extends State<_AccessDialog> {
  final _token = TextEditingController();
  final _form = GlobalKey<FormState>();

  @override
  void dispose() { _token.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Akses API'),
    content: Form(key: _form, child: Column(mainAxisSize: MainAxisSize.min, children: [
      const Text('Gunakan JWT pengguna berumur pendek dari operator SELIDIKI. Token hanya disimpan selama sesi aplikasi.'),
      const SizedBox(height: 12),
      TextFormField(controller: _token, obscureText: true, autocorrect: false,
        enableSuggestions: false, decoration: const InputDecoration(labelText: 'JWT pengguna'),
        validator: (value) => RegExp(r'^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$').hasMatch(value?.trim() ?? '')
          ? null : 'Masukkan JWT pengguna yang valid.'),
    ])),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Batal')),
      TextButton(onPressed: () => Navigator.pop(context, ''), child: const Text('Hapus token')),
      FilledButton(onPressed: () { if (_form.currentState!.validate()) Navigator.pop(context, _token.text.trim()); }, child: const Text('Gunakan')),
    ],
  );
}