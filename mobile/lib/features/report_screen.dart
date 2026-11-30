import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/api/v1_client.dart';
import '../models/v1_models.dart';
import 'mvp_widgets.dart';

class ReportScreen extends ConsumerStatefulWidget {
  const ReportScreen({super.key});
  @override
  ConsumerState<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends ConsumerState<ReportScreen> {
  final _form = GlobalKey<FormState>();
  final _value = TextEditingController(), _bank = TextEditingController();
  final _description = TextEditingController(), _province = TextEditingController();
  EntityType _type = EntityType.phone;
  ReportCategory? _category;
  ReportReceipt? _receipt;
  String? _error;
  bool _busy = false;

  String? _optional(TextEditingController field) => field.text.trim().isEmpty ? null : field.text.trim();

  Future<void> _submit() async {
    if (_busy || _receipt != null || !_form.currentState!.validate()) return;
    setState(() { _busy = true; _error = null; });
    try {
      final receipt = await ref.read(v1ClientProvider).report(ReportInput(
        entity: EntityInput(type: _type, value: _value.text.trim(),
          bankCode: _type == EntityType.bankAccount ? _bank.text.trim() : null),
        category: _category!, description: _optional(_description), province: _optional(_province),
      ));
      if (mounted) setState(() => _receipt = receipt);
    } on ApiFailure catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() { for (final controller in [_value, _bank, _description, _province]) { controller.dispose(); } super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final receipt = _receipt;
    return MvpForm(form: _form, eyebrow: '03 / LAPORAN KOMUNITAS', title: 'Ajukan laporan',
      description: 'Laporan ditinjau sebelum memengaruhi skor risiko. Jangan masukkan OTP, PIN atau data pribadi yang tidak diperlukan.',
      children: [
        if (receipt == null) ...[
          EntityFields(type: _type, enabled: !_busy, identifier: _value, bank: _bank,
            onChanged: (type) => setState(() { _type = type; _value.clear(); })),
          DropdownButtonFormField<ReportCategory>(value: _category, isExpanded: true,
            decoration: const InputDecoration(labelText: 'Kategori'),
            items: [for (final category in ReportCategory.values) DropdownMenuItem(value: category, child: Text(category.label))],
            onChanged: _busy ? null : (category) => setState(() => _category = category),
            validator: (category) => category == null ? 'Pilih kategori laporan.' : null),
          TextFormField(controller: _province, enabled: !_busy, decoration: const InputDecoration(labelText: 'Provinsi (opsional)')),
          TextFormField(controller: _description, enabled: !_busy, minLines: 3, maxLines: 6, maxLength: 2000,
            decoration: const InputDecoration(labelText: 'Kronologi (opsional)', alignLabelWithHint: true),
            validator: (value) => (value?.length ?? 0) > 2000 ? 'Kronologi maksimal 2.000 karakter.' : null),
          FilledButton.icon(onPressed: _busy ? null : _submit, icon: const Icon(Icons.outbox_outlined), label: const Text('Kirim laporan')),
          FormFeedback(busy: _busy, error: _error),
        ] else ...[
          Semantics(liveRegion: true, child: Card(child: Padding(padding: const EdgeInsets.all(20), child: Column(
            crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Laporan diterima', style: Theme.of(context).textTheme.titleLarge),
              const Text('PENDING · Menunggu peninjauan'),
              const SizedBox(height: 12),
              SelectableText('ID pelacakan: ${receipt.trackingId}'),
              Text(receipt.entity.maskedDisplay),
            ],
          )))),
          OutlinedButton(onPressed: () => setState(() {
            _receipt = null; _category = null;
            for (final controller in [_value, _bank, _description, _province]) { controller.clear(); }
          }), child: const Text('Buat laporan baru')),
        ],
      ],
    );
  }
}