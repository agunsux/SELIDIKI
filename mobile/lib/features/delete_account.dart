// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/api/v1_client.dart';

Future<void> confirmAccountDeletion(
  BuildContext context, {
  required V1Client api,
  required Future<void> Function() clearLocalData,
}) async {
  final proceed = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('Hapus akun permanen?'),
      content: const Text(
        'Nama, email, kredensial, semua sesi, dan riwayat pada perangkat ini akan dihapus. Indikator komunitas tidak lagi ditautkan ke akun Anda.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Batal'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          child: const Text('Lanjutkan'),
        ),
      ],
    ),
  );
  if (proceed != true || !context.mounted) return;
  final message = await showDialog<String>(
    context: context,
    barrierDismissible: false,
    builder: (_) => _PasswordDialog(api: api, clearLocalData: clearLocalData),
  );
  if (context.mounted && message != null) {
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }
}

class _PasswordDialog extends StatefulWidget {
  const _PasswordDialog({required this.api, required this.clearLocalData});
  final V1Client api;
  final Future<void> Function() clearLocalData;

  @override
  State<_PasswordDialog> createState() => _PasswordDialogState();
}

class _PasswordDialogState extends State<_PasswordDialog> {
  final password = TextEditingController();
  bool busy = false;
  String? error;

  @override
  void dispose() {
    password.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (busy || password.text.isEmpty) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.api.deleteAccount(password.text);
    } on ApiFailure catch (e) {
      if (!mounted) return;
      password.clear();
      setState(() {
        busy = false;
        error = e.message;
      });
      return;
    }
    password.clear();
    var message =
        'Akun dan riwayat lokal telah dihapus. Anda kini dalam Mode Tamu.';
    try {
      await widget.clearLocalData();
    } on PlatformException {
      message = 'Akun telah dihapus. Pembersihan perangkat belum lengkap; hapus data SELIDIKI dari Setelan Android.';
    }
    if (mounted) Navigator.pop(context, message);
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !busy,
    child: AlertDialog(
      scrollable: true,
      title: const Text('Verifikasi penghapusan'),
      content: TextField(
        controller: password,
        obscureText: true,
        enabled: !busy,
        maxLength: 128,
        autocorrect: false,
        enableSuggestions: false,
        decoration: InputDecoration(
          labelText: 'Kata sandi saat ini',
          errorText: error,
        ),
      ),
      actions: [
        TextButton(
          onPressed: busy ? null : () => Navigator.pop(context),
          child: const Text('Batal'),
        ),
        FilledButton(
          onPressed: busy ? null : submit,
          child: Text(busy ? 'Menghapus…' : 'Hapus sekarang'),
        ),
      ],
    ),
  );
}
