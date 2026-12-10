// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api/v1_client.dart';
import '../models/mobile_models.dart';
import '../models/v1_models.dart';

class AccountPage extends StatefulWidget {
  const AccountPage({
    required this.api,
    required this.user,
    required this.onSession,
    super.key,
  });
  final V1Client api;
  final Json? user;
  final Future<void> Function(String?, Json?) onSession;
  @override
  State<AccountPage> createState() => _AccountPageState();
}

class _AccountPageState extends State<AccountPage> {
  final email = TextEditingController(),
      password = TextEditingController(),
      name = TextEditingController();
  bool signup = false, busy = false;
  String error = '';

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    name.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    setState(() {
      busy = true;
      error = '';
    });
    try {
      if (widget.user != null) {
        try {
          await widget.api.logout();
        } on ApiFailure catch (e) {
          if (e.status != 401) rethrow;
        }
        await widget.onSession(null, null);
      } else {
        final (token, user) = await widget.api.signIn(
          email.text.trim(),
          password.text,
          name: signup ? name.text.trim() : null,
        );
        await widget.onSession(token, user);
      }
      if (mounted) Navigator.pop(context);
    } on ApiFailure catch (e) {
      if (mounted) setState(() => error = e.message);
    } on PlatformException {
      if (mounted)
        setState(() => error = 'Penyimpanan sesi aman tidak tersedia.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Akun SELIDIKI')),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (widget.user case final user?) ...[
            Text(text(user['full_name'], 'Akun aktif')),
            Text(text(user['email'])),
            FilledButton(
              onPressed: busy ? null : submit,
              child: const Text('Keluar dari akun'),
            ),
            TextButton(
              onPressed: () => launchUrl(
                Uri.https('selidiki.id', '/privacy'),
                mode: LaunchMode.externalApplication,
              ),
              child: const Text(
                'Kebijakan privasi dan permintaan penghapusan data',
              ),
            ),
          ] else ...[
            const Text(
              'Akun opsional. Cek dan direktori bisa digunakan tanpa masuk.',
            ),
            if (signup)
              TextField(
                controller: name,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Nama lengkap'),
              ),
            const SizedBox(height: 10),
            TextField(
              controller: email,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              decoration: const InputDecoration(labelText: 'Email'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: password,
              obscureText: true,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(labelText: 'Kata sandi'),
            ),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: busy ? null : submit,
              child: Text(signup ? 'Daftar' : 'Masuk'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () => setState(() {
                      signup = !signup;
                      error = '';
                    }),
              child: Text(
                signup ? 'Sudah punya akun? Masuk' : 'Buat akun SELIDIKI',
              ),
            ),
          ],
          if (busy) const LinearProgressIndicator(),
          if (error.isNotEmpty)
            Text(
              error,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
        ],
      ),
    ),
  );
}

class ReportPage extends StatefulWidget {
  const ReportPage({
    required this.api,
    required this.signedIn,
    required this.onSignIn,
    super.key,
  });
  final V1Client api;
  final bool signedIn;
  final VoidCallback onSignIn;
  @override
  State<ReportPage> createState() => _ReportPageState();
}

class _ReportPageState extends State<ReportPage> {
  static const categories = {
    'phishing': 'Phishing',
    'illegal_loan': 'Pinjaman ilegal',
    'fake_cs': 'CS palsu',
    'fake_investment': 'Investasi palsu',
    'apk_malware': 'APK berbahaya',
    'dp_scam': 'Penipuan uang muka',
    'other': 'Lainnya',
  };
  final value = TextEditingController(),
      code = TextEditingController(),
      notes = TextEditingController(),
      evidence = TextEditingController();
  String type = 'PHONE', category = 'phishing', message = '';
  bool consent = false, busy = false;
  @override
  void dispose() {
    value.dispose();
    code.dispose();
    notes.dispose();
    evidence.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    final url = evidence.text.trim();
    final uri = Uri.tryParse(url);
    if (value.text.trim().isEmpty ||
        notes.text.trim().isEmpty ||
        (type == 'BANK_ACCOUNT' && code.text.trim().isEmpty) ||
        (url.isNotEmpty &&
            (uri?.scheme != 'https' ||
                uri?.host.isEmpty != false ||
                uri?.userInfo.isNotEmpty == true))) {
      setState(
        () => message = 'Lengkapi target, kronologi, kode bank jika perlu, dan gunakan tautan bukti HTTPS.',
      );
      return;
    }
    setState(() {
      busy = true;
      message = '';
    });
    try {
      await widget.api.submitReport({
        'type': type,
        'value': value.text.trim(),
        'category': category,
        'description': notes.text.trim(),
        if (type == 'BANK_ACCOUNT') 'bankCode': code.text.trim(),
        if (url.isNotEmpty) 'evidenceRef': url,
        'evidenceMetadata': {'format': 'structured_text'},
      });
      if (mounted)
        setState(() {
          message = 'Laporan diterima untuk moderasi. Skor komunitas dapat berubah setelah laporan disetujui.';
          consent = false;
          value.clear();
          code.clear();
          notes.clear();
          evidence.clear();
        });
    } on ApiFailure catch (e) {
      if (mounted)
        setState(
          () => message = e.status == 401
              ? 'Laporan belum dikirim. Keluar lalu masuk kembali untuk memperbarui sesi.'
              : e.message,
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(18),
    children: [
      Text(
        'Lapor dugaan penipuan',
        style: Theme.of(context).textTheme.headlineMedium,
      ),
      const Text(
        'Nomor telepon dan rekening digunakan untuk pencocokan HMAC-SHA256 di server. Laporan ditinjau; jangan sertakan OTP atau informasi rahasia dalam bukti.',
      ),
      if (!widget.signedIn)
        TextButton(
          onPressed: widget.onSignIn,
          child: const Text('Masuk untuk melapor'),
        ),
      if (widget.signedIn)
        const Text(
          'Pelaporan dengan akun email masih bergantung pada dukungan server.',
        ),
      DropdownButton<String>(
        value: type,
        isExpanded: true,
        onChanged: busy ? null : (v) => setState(() => type = v!),
        items: const [
          DropdownMenuItem(value: 'PHONE', child: Text('Nomor HP')),
          DropdownMenuItem(value: 'BANK_ACCOUNT', child: Text('Rekening')),
          DropdownMenuItem(value: 'URL_DOMAIN', child: Text('Tautan/domain')),
        ],
      ),
      TextField(
        controller: value,
        enabled: !busy,
        maxLength: 2048,
        decoration: const InputDecoration(labelText: 'Target laporan'),
      ),
      if (type == 'BANK_ACCOUNT')
        TextField(
          controller: code,
          enabled: !busy,
          maxLength: 12,
          decoration: const InputDecoration(
            labelText: 'Singkatan bank (mis. BCA)',
          ),
        ),
      DropdownButton<String>(
        value: category,
        isExpanded: true,
        onChanged: busy ? null : (v) => setState(() => category = v!),
        items: [
          for (final e in categories.entries)
            DropdownMenuItem(value: e.key, child: Text(e.value)),
        ],
      ),
      TextField(
        controller: notes,
        enabled: !busy,
        minLines: 2,
        maxLines: 5,
        maxLength: 2000,
        decoration: const InputDecoration(labelText: 'Kronologi'),
      ),
      TextField(
        controller: evidence,
        enabled: !busy,
        maxLength: 500,
        decoration: const InputDecoration(
          labelText: 'Tautan bukti HTTPS (opsional)',
        ),
      ),
      CheckboxListTile(
        value: consent,
        onChanged: busy ? null : (v) => setState(() => consent = v ?? false),
        title: const Text('Saya menyetujui pemrosesan untuk moderasi.'),
      ),
      FilledButton(
        onPressed: widget.signedIn && consent && !busy ? submit : null,
        child: const Text('Kirim laporan'),
      ),
      if (busy) const LinearProgressIndicator(),
      if (message.isNotEmpty) Text(message),
    ],
  );
}
