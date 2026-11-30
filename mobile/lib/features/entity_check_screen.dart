import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/api/v1_client.dart';
import '../models/v1_models.dart';
import 'mvp_widgets.dart';

class EntityCheckScreen extends ConsumerStatefulWidget {
  const EntityCheckScreen({super.key});
  @override
  ConsumerState<EntityCheckScreen> createState() => _EntityCheckScreenState();
}

class _EntityCheckScreenState extends ConsumerState<EntityCheckScreen> {
  final _form = GlobalKey<FormState>();
  final _value = TextEditingController(), _bank = TextEditingController();
  EntityType _type = EntityType.phone;
  EntityCheckResult? _result;
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() { _busy = true; _error = null; _result = null; });
    try {
      final result = await ref.read(v1ClientProvider).check(EntityInput(type: _type,
        value: _value.text.trim(), bankCode: _type == EntityType.bankAccount ? _bank.text.trim() : null));
      if (mounted) setState(() => _result = result);
    } on ApiFailure catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() { _value.dispose(); _bank.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    final confidence = result?.communityConfidence;
    final velocity = result?.velocity;
    const confidenceLabels = {'NONE': 'Belum ada', 'LOW': 'Rendah', 'MEDIUM': 'Sedang', 'HIGH': 'Tinggi', 'VERY_HIGH': 'Sangat tinggi'};
    const velocityLabels = {'NORMAL': 'Normal', 'ELEVATED': 'Meningkat', 'HIGH': 'Tinggi', 'CRITICAL': 'Kritis'};
    const trendLabels = {'STABLE': 'Stabil', 'INCREASING': 'Naik', 'ACCELERATING': 'Naik cepat', 'DECREASING': 'Turun'};
    return MvpForm(form: _form, eyebrow: '02 / PEMERIKSAAN IDENTITAS', title: 'Cek nomor atau rekening',
      description: 'Periksa indikasi risiko sebelum mengirim uang atau membagikan data.',
      children: [
        EntityFields(type: _type, enabled: !_busy, identifier: _value, bank: _bank,
          onChanged: (type) => setState(() { _type = type; _value.clear(); _result = null; _error = null; })),
        FilledButton.icon(onPressed: _busy ? null : _submit, icon: const Icon(Icons.search), label: const Text('Cek indikasi risiko')),
        FormFeedback(busy: _busy, error: _error),
        if (result != null && confidence != null && velocity != null) ...[
          Text('${result.entity.bankCode ?? result.entity.type.label} · ${result.entity.maskedDisplay}'),
          if (result.entity.type == EntityType.bankAccount)
            Text(result.entity.nameValidated ? 'Nama tervalidasi: ${result.entity.accountHolderName ?? 'tidak tersedia'}' : 'Nama pemilik belum tervalidasi.'),
          RiskScoreCard(result.risk),
          Card(child: ListTile(
            leading: Icon(velocity.isAnomalous ? Icons.warning_amber : Icons.insights),
            title: Text('${velocity.isAnomalous ? 'Lonjakan laporan' : 'Aktivitas laporan'} · ${velocityLabels[velocity.level] ?? velocity.level}'),
            subtitle: Text('${velocity.reportsLast1h} dalam 1 jam · ${velocity.reportsLast24h} dalam 24 jam\nTren: ${trendLabels[velocity.trend] ?? velocity.trend}'),
          )),
          Align(alignment: Alignment.centerLeft, child: Chip(label: Text('Keyakinan komunitas: ${confidenceLabels[confidence.level] ?? confidence.level} (${(confidence.score * 100).round()}%)'))),
          Text('${confidence.factors.approvedReports} laporan disetujui · ${confidence.factors.uniqueReporters} pelapor unik'),
        ],
      ],
    );
  }
}