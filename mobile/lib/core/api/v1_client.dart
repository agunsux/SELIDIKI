import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/v1_models.dart';

const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:3000');
final userJwtProvider = StateProvider<String?>((ref) => null);
final v1ClientProvider = Provider<V1Client>((ref) {
  final client = V1Client(baseUrl: apiBaseUrl, token: () => ref.read(userJwtProvider));
  ref.onDispose(client.close);
  return client;
});

class ApiFailure implements Exception {
  const ApiFailure(this.message, {this.status});
  final String message;
  final int? status;

  factory ApiFailure.http(int? status) => ApiFailure(switch (status) {
    400 || 422 => 'Periksa kembali isian Anda. Ada data yang belum sesuai.',
    401 => 'Token pengguna diperlukan atau tidak lagi berlaku. Periksa Akses API.',
    403 => 'Anda tidak memiliki izin untuk tindakan ini.',
    409 => 'Laporan untuk entitas ini sudah tercatat dari akun Anda.',
    413 => 'Data yang dikirim terlalu besar.',
    429 => 'Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba lagi.',
    _ => 'Layanan sedang tidak tersedia. Coba lagi nanti.',
  }, status: status);
}

class V1Client {
  V1Client({required String baseUrl, String? Function()? token, Dio? dio})
    : _origin = _parseOrigin(baseUrl), _token = token, _dio = dio ?? Dio();

  final Uri _origin;
  final String? Function()? _token;
  final Dio _dio;

  static Uri _parseOrigin(String value) {
    final url = Uri.tryParse(value);
    const local = {'localhost', '127.0.0.1', '::1', '10.0.2.2'};
    if (url == null || url.host.isEmpty || url.userInfo.isNotEmpty ||
        url.hasQuery || url.hasFragment || (url.path.isNotEmpty && url.path != '/') ||
        (url.scheme != 'https' && !(url.scheme == 'http' && local.contains(url.host)))) {
      throw const ApiFailure('API_BASE_URL harus berupa origin HTTPS tanpa /api/v1. HTTP hanya untuk pengujian lokal.');
    }
    return url;
  }

  Future<ScanResult> scan(ScanInput body) => _request(
    '/api/v1/scam/analyze', 200, ScanResult.fromJson, body: body.toJson(),
  );
  Future<EntityCheckResult> check(EntityInput body) => _request(
    '/api/v1/entity/check', 200, EntityCheckResult.fromJson, body: body.toJson(),
  );
  Future<ReportReceipt> report(ReportInput body) => _request(
    '/api/v1/reports', 201, ReportReceipt.fromJson, body: body.toJson(),
  );
  Future<HealthStatus> health() => _request('/health', 200, HealthStatus.fromJson);

  Future<T> _request<T>(String path, int expected, T Function(Json) decode, {Json? body}) async {
    final jwt = body == null ? null : _token?.call()?.trim();
    final cancel = CancelToken();
    try {
      final response = await _dio.requestUri<Object?>(
        _origin.resolve(path), data: body, cancelToken: cancel,
        options: Options(
          method: body == null ? 'GET' : 'POST', followRedirects: false,
          responseType: ResponseType.plain,
          headers: {'Accept': 'application/json', if (jwt != null && jwt.isNotEmpty) 'Authorization': 'Bearer $jwt'},
          contentType: body == null ? null : Headers.jsonContentType,
          validateStatus: (_) => true,
        ),
      ).timeout(const Duration(seconds: 15), onTimeout: () {
        cancel.cancel();
        throw const ApiFailure('Layanan tidak merespons tepat waktu. Periksa hasil sebelum mengirim ulang laporan.');
      });
      if (response.statusCode != expected) throw ApiFailure.http(response.statusCode);
      return decode(jsonObject(jsonDecode(response.data as String)));
    } on DioException {
      throw const ApiFailure('Koneksi ke SELIDIKI gagal. Periksa jaringan Anda dan coba lagi.');
    } on FormatException {
      throw const ApiFailure('Respons layanan tidak dapat dibaca. Coba lagi nanti.');
    } on TypeError {
      throw const ApiFailure('Format respons layanan tidak sesuai. Coba lagi nanti.');
    }
  }

  void close() => _dio.close(force: true);
}