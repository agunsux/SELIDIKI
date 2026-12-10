import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../models/mobile_models.dart';
import '../../models/v1_models.dart';
import '../api/v1_client.dart';

class DirectorySnapshot {
  DirectorySnapshot(this.json);
  final Json json;
  DateTime? get syncedAt => DateTime.tryParse(text(json['syncedAt']));
  BootstrapMeta get meta => BootstrapMeta(object(json['meta']));
  List<DirectoryEntry> entries(String category) =>
      items(json[category]).map(DirectoryEntry.new).toList();
}

class MobileStore {
  MobileStore(this._prefs);
  final SharedPreferences _prefs;
  static const _cache = 'selidiki_directory_v19';
  static const _history = 'scan_history';
  static const folders = {
    'pindar_ojk': 'Pindar OJK',
    'crypto_ojk': 'Kripto OJK',
    'bank_id': 'Bank BI-FAST',
    'illegal': 'Satgas PASTI',
  };

  DirectorySnapshot? read() {
    try {
      final raw = _prefs.getString(_cache);
      if (raw == null) return null;
      final cached = DirectorySnapshot(jsonObject(jsonDecode(raw)));
      return cached.syncedAt == null ? null : cached;
    } on FormatException {
      return null;
    }
  }

  Future<DirectorySnapshot?> refresh(
    V1Client api, {
    bool force = false,
    DateTime? now,
  }) async {
    final old = read();
    final stamp = now ?? DateTime.now();
    final cachedAt = old?.syncedAt;
    if (!force &&
        old != null &&
        old.entries('bank_id').every((row) => row.json['can_lookup'] == true) &&
        cachedAt != null &&
        !cachedAt.isAfter(stamp) &&
        stamp.difference(cachedAt) < const Duration(hours: 18))
      return old;
    try {
      final meta = await api.publicGet('mobile/bootstrap-meta');
      if (BootstrapMeta(meta).dataset.isEmpty)
        throw const FormatException('dataset_version');
      final data = await Future.wait(
        folders.keys.map((category) => _pageAll(api, category)),
      );
      final next = {
        'syncedAt': stamp.toUtc().toIso8601String(),
        'meta': meta,
        for (final (i, category) in folders.keys.indexed) category: data[i],
      };
      await _prefs.setString(_cache, jsonEncode(next));
      return DirectorySnapshot(next);
    } on ApiFailure {
      if (old != null && !force) return old;
      rethrow;
    } on FormatException {
      if (old != null && !force) return old;
      throw const ApiFailure(
        'Snapshot direktori tidak lengkap. Coba sinkronkan lagi.',
      );
    }
  }

  Future<List<Json>> _pageAll(V1Client api, String category) async {
    final path = switch (category) {
      'bank_id' => 'public/banks',
      'illegal' => 'public/ojk-entities',
      _ => 'public/verified-entities',
    };
    final entries = <Json>[];
    final slugs = <String>{};
    int? expected;
    for (var i = 0; i < 20; i++) {
      final page = await api.publicGet(path, {
        'limit': '250',
        'offset': '${entries.length}',
        if (path.endsWith('verified-entities')) 'category': category,
      });
      final total = page['total'];
      if (total is! int ||
          total < 0 ||
          (expected != null && total != expected) ||
          page['items'] is! List) {
        throw const FormatException('directory total');
      }
      expected = total;
      final batch = items(page['items']);
      if (batch.length != (page['items'] as List).length ||
          batch.any(
            (e) =>
                text(e['name']).isEmpty ||
                text(e['slug']).isEmpty ||
                !slugs.add(text(e['slug'])),
          )) {
        throw const FormatException('directory row');
      }
      entries.addAll(batch);
      if (entries.length == total) return entries;
      if (batch.isEmpty || entries.length > total) break;
    }
    throw const FormatException('incomplete directory');
  }

  List<Json> history() {
    try {
      return items(jsonDecode(_prefs.getString(_history) ?? '[]'));
    } on FormatException {
      return [];
    }
  }

  Future<void> remember(CheckResult result) async {
    final entity = object(result.json['entity']);
    final masked = text(entity['maskedDisplay']);
    // Never persist raw messages, URLs, numbers, or account-validation output.
    final safeMasked =
        RegExp(r'^[+A-Za-z0-9 *-]{3,50}$').hasMatch(masked) &&
            masked.contains('*')
        ? masked
        : '';
    final name = result.verdict == Verdict.legal ? result.verified.name : '';
    final next = [
      {
        'verdict': result.title,
        'type': text(result.json['detectedType'], text(entity['type'])),
        'label': name.isEmpty ? safeMasked : name,
        'at': DateTime.now().toIso8601String(),
      },
      ...history(),
    ];
    await _prefs.setString(_history, jsonEncode(next.take(80).toList()));
  }

  Future<void> clearHistory() async {
    if (!await _prefs.remove(_history)) {
      throw PlatformException(code: 'history_clear_failed');
    }
  }
}
