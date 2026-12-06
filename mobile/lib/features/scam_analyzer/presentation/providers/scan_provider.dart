import 'package:flutter_riverpod/flutter_riverpod.dart';

// Scan state
class ScanState {
  final bool isLoading;
  final Map<String, dynamic>? result;
  final String? error;

  const ScanState({this.isLoading = false, this.result, this.error});

  ScanState copyWith({bool? isLoading, Map<String, dynamic>? result, String? error}) {
    return ScanState(
      isLoading: isLoading ?? this.isLoading,
      result: result ?? this.result,
      error: error ?? this.error,
    );
  }
}

class ScanNotifier extends StateNotifier<ScanState> {
  ScanNotifier() : super(const ScanState());

  Future<Map<String, dynamic>> analyzeScan({
    required String input,
    required String type,
  }) async {
    const message = 'Analisis belum tersedia di aplikasi ini. Jangan kirim data pribadi.';
    state = const ScanState(error: message);
    throw StateError(message);
  }
}

final scanProvider = StateNotifierProvider<ScanNotifier, ScanState>(
  (ref) => ScanNotifier(),
);
