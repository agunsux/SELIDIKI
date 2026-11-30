import 'package:flutter/material.dart';
import '../models/v1_models.dart';

class RiskScoreCard extends StatelessWidget {
  const RiskScoreCard(this.risk, {super.key});
  final Risk risk;

  @override
  Widget build(BuildContext context) {
    final color = switch (risk.severity) {
      Severity.minimal => const Color(0xff286553),
      Severity.elevated => const Color(0xff8a5900),
      Severity.high => const Color(0xffa14022),
      Severity.critical => const Color(0xffa02132),
    };
    final b = risk.breakdown;
    return Card(
      color: Color.alphaBlend(color.withOpacity(.08), Theme.of(context).colorScheme.surface),
      child: Padding(padding: const EdgeInsets.all(20), child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(risk.severity.label, style: TextStyle(color: color, fontWeight: FontWeight.bold)),
          Text('${risk.riskScore}/100', style: Theme.of(context).textTheme.displaySmall?.copyWith(color: color)),
          LinearProgressIndicator(value: risk.riskScore.toDouble() / 100, color: color, semanticsLabel: 'Skor risiko'),
          const SizedBox(height: 12),
          Text(risk.displayMessage),
          const SizedBox(height: 12),
          Wrap(spacing: 8, children: [for (final item in {'Dasar': b.base, 'Konten': b.content, 'Laporan': b.reports, 'Lonjakan': b.velocity}.entries)
            Chip(label: Text('${item.key} ${item.value}'))]),
          const Text('Skor bukan vonis dan tidak menjamin transaksi aman.'),
        ],
      )),
    );
  }
}

class EntityFields extends StatelessWidget {
  const EntityFields({super.key, required this.type, required this.onChanged,
    required this.identifier, required this.bank, required this.enabled});
  final EntityType type;
  final ValueChanged<EntityType> onChanged;
  final TextEditingController identifier, bank;
  final bool enabled;

  @override
  Widget build(BuildContext context) => Column(children: [
    DropdownButtonFormField<EntityType>(
      value: type, isExpanded: true, decoration: const InputDecoration(labelText: 'Jenis identitas'),
      items: [for (final type in EntityType.values) DropdownMenuItem(value: type, child: Text(type.label))],
      onChanged: enabled ? (value) { if (value != null) onChanged(value); } : null,
    ),
    if (type == EntityType.bankAccount) ...[
      const SizedBox(height: 12),
      TextFormField(controller: bank, enabled: enabled, textCapitalization: TextCapitalization.characters,
        decoration: const InputDecoration(labelText: 'Kode bank / dompet digital', hintText: 'BCA atau DANA'),
        validator: (value) => RegExp(r'^[A-Za-z][A-Za-z0-9]{1,19}$').hasMatch(value?.trim() ?? '') ? null : 'Masukkan kode bank / dompet digital.'),
    ],
    const SizedBox(height: 12),
    TextFormField(controller: identifier, enabled: enabled,
      keyboardType: type == EntityType.phone ? TextInputType.phone : TextInputType.number,
      decoration: InputDecoration(labelText: type == EntityType.phone ? 'Nomor HP Indonesia' : 'Nomor rekening / akun'),
      validator: (value) => (value ?? '').trim().isEmpty ? 'Nomor wajib diisi.' : null),
  ]);
}

class MvpForm extends StatelessWidget {
  const MvpForm({super.key, required this.form, required this.eyebrow, required this.title, required this.description, required this.children});
  final GlobalKey<FormState> form;
  final String eyebrow, title, description;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Center(child: ConstrainedBox(
    constraints: const BoxConstraints(maxWidth: 620),
    child: ListView(padding: const EdgeInsets.all(20), children: [Form(key: form, child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(eyebrow, style: Theme.of(context).textTheme.labelLarge?.copyWith(letterSpacing: 2)),
        const SizedBox(height: 6), Text(title, style: Theme.of(context).textTheme.headlineMedium),
        const SizedBox(height: 8), Text(description), const SizedBox(height: 24),
        for (final child in children) Padding(padding: const EdgeInsets.only(bottom: 12), child: child),
      ],
    ))]),
  ));
}

class FormFeedback extends StatelessWidget {
  const FormFeedback({super.key, required this.busy, this.error});
  final bool busy;
  final String? error;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    if (busy) const LinearProgressIndicator(semanticsLabel: 'Sedang diproses'),
    if (error != null) Semantics(liveRegion: true, child: Text(error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
  ]);
}