import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/api/v1_client.dart';
import '../models/v1_models.dart';
import 'mvp_widgets.dart';

class ScanScreen extends ConsumerStatefulWidget {
  const ScanScreen({super.key});
  @override
  ConsumerState<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends ConsumerState<ScanScreen> {
  final _form = GlobalKey<FormState>();
  final _text = TextEditingController(), _phone = TextEditingController();
  ScanResult? _result;
  String? _error;
  bool _busy = false;

  String get _payload => _phone.text.trim().isEmpty ? _text.text.trim() : '${_text.text.trim()}\nNomor pengirim: ${_phone.text.trim()}';

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() { _busy = true; _error = null; _result = null; });
    try {
      final result = await ref.read(v1ClientProvider).scan(ScanInput(text: _payload));
      if (mounted) setState(() => _result = result);
    } on ApiFailure catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() { _text.dispose(); _phone.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return MvpForm(form: _form, eyebrow: '01 / ANALISIS PESAN', title: 'Pindai pesan',
      description: 'Tempel SMS atau chat WhatsApp yang mencurigakan. Hapus kode OTP, PIN, dan data pribadi yang tidak diperlukan.',
      children: [
        TextFormField(controller: _text, enabled: !_busy, minLines: 4, maxLines: 8, maxLength: 10000,
          decoration: const InputDecoration(labelText: 'Isi pesan', alignLabelWithHint: true),
          validator: (_) => _text.text.trim().isEmpty ? 'Isi pesan wajib diisi.' : _payload.length > 10000 ? 'Pesan dan nomor pengirim maksimal 10.000 karakter.' : null),
        TextFormField(controller: _phone, enabled: !_busy, keyboardType: TextInputType.phone,
          decoration: const InputDecoration(labelText: 'Nomor pengirim (opsional)'),
          validator: (value) => (value ?? '').trim().isEmpty || RegExp(r'^(?:\+62|62|0)8[0-9 .-]{7,15}[0-9]$').hasMatch(value!.trim()) ? null : 'Masukkan nomor HP Indonesia.'),
        FilledButton.icon(onPressed: _busy ? null : _submit, icon: const Icon(Icons.text_snippet_outlined), label: const Text('Pindai pesan')),
        FormFeedback(busy: _busy, error: _error),
        if (result != null) ...[
          RiskScoreCard(result.risk),
          Text('Sinyal dalam pesan', style: Theme.of(context).textTheme.titleLarge),
          if (result.signals.isEmpty) const Text('Tidak ada pola yang terdeteksi dalam pesan ini.'),
          for (final signal in result.signals) ListTile(contentPadding: EdgeInsets.zero,
            title: Text(signal.explanation), trailing: Text('+${signal.weight}')),
          for (final entity in result.extractedEntities) Text('${entity.bankCode ?? entity.type.label} · ${entity.maskedDisplay}'),
        ],
      ],
    );
  }
}