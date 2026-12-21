import 'package:flutter/services.dart';

import '../storage/mobile_store.dart';

class ShieldBridgeService {
  static const channel = MethodChannel('id.selidiki.selidiki/shield');
  static Future<T?> call<T>(String name, [Object? args]) async {
    try {
      return await channel.invokeMethod<T>(name, args);
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  static Future<void> sync(DirectorySnapshot s) async {
    await call<bool>('snapshot', {
      'names': s.entries('illegal').map((e) => e.name).toList(),
      'domains': s.entries('bank_id').expand((e) => e.domains).toSet().toList(),
    });
  }
}
