import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/v1_models.dart';

const apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://selidiki.id',
);
final userJwtProvider = StateProvider<String?>((ref) => null);
final v1ClientProvider = Provider<V1Client>((ref) {
  final client = V1Client(
    baseUrl: apiBaseUrl,
    token: () => ref.read(userJwtProvider),
  );
  ref.onDispose(client.close);
  return client;
});

class ApiFailure implements Exception {
  const ApiFailure(this.message, {this.status});
  final String message;
  final int? status;

  factory ApiFailure.http(int? status) => ApiFailure(switch (status) {
    400 || 422 => 'Periksa kembali isian Anda. Ada data yang belum sesuai.',
    401 => 'Sesi tidak berlaku. Silakan masuk kembali.',
    403 => 'Anda tidak memiliki izin untuk tindakan ini.',
    409 =>
      'Data sudah tercatat. Jika mendaftar, coba masuk dengan email tersebut.',
    413 => 'Data yang dikirim terlalu besar.',
    429 => 'Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba lagi.',
    _ => 'Layanan sedang tidak tersedia. Coba lagi nanti.',
  }, status: status);
}

class V1Client {
  V1Client({required String baseUrl, String? Function()? token, Dio? dio})
    : _origin = _parseOrigin(baseUrl),
      _token = token,
      _dio = dio ?? Dio();

  final Uri _origin;
  final String? Function()? _token;
  final Dio _dio;

  static Uri _parseOrigin(String value) {
    final url = Uri.tryParse(value);
    if (kReleaseMode && value != 'https://selidiki.id') {
      throw const ApiFailure(
        'Rilis Android hanya menggunakan https://selidiki.id.',
      );
    }
    const local = {'localhost', '127.0.0.1', '::1', '10.0.2.2'};
    if (url == null ||
        url.host.isEmpty ||
        url.userInfo.isNotEmpty ||
        url.hasQuery ||
        url.hasFragment ||
        (url.path.isNotEmpty && url.path != '/') ||
        (url.scheme != 'https' &&
            !(url.scheme == 'http' && local.contains(url.host)))) {
      throw const ApiFailure(
        'API_BASE_URL harus berupa origin HTTPS tanpa /api/v1. HTTP hanya untuk pengujian lokal.',
      );
    }
    return url;
  }

  Future<ScanResult> scan(ScanInput body) => _request(
    '/api/v1/scam/analyze',
    200,
    ScanResult.fromJson,
    body: body.toJson(),
  );
  Future<EntityCheckResult> check(EntityInput body) => _request(
    '/api/v1/entity/check',
    200,
    EntityCheckResult.fromJson,
    body: body.toJson(),
  );
  Future<ReportReceipt> report(ReportInput body) => _request(
    '/api/v1/reports',
    201,
    ReportReceipt.fromJson,
    body: body.toJson(),
  );
  Future<HealthStatus> health() =>
      _request('/health', 200, HealthStatus.fromJson);

  Future<Json> publicGet(String path, [Map<String, String>? query]) async {
    final target = Uri(
      path: '/api/v1/$path',
      queryParameters: query,
    ).toString();
    try {
      return await _request(target, 200, (j) => j);
    } on ApiFailure catch (e) {
      if (e.status != 502 && e.status != 503 && e.status != 504) rethrow;
      return _request(target, 200, (j) => j);
    }
  }

  Future<Json> search(String query) => _request(
    '/api/selidiki/search/universal',
    200,
    (j) => j,
    body: {'query': query, 'live_url_verification': false},
    sendSession: false,
  );

  Future<Json> bankLookup(String code, String number) => _request(
    '/api/selidiki/entity/check',
    200,
    (j) => j,
    body: {'type': 'BANK_ACCOUNT', 'value': number, 'bankCode': code},
    sendSession: false,
  );

  Future<Json> submitReport(Json body) =>
      _request('/api/v1/reports', 201, (j) => j, body: body);

  Future<(String, Json)> signIn(
    String email,
    String password, {
    String? name,
  }) async {
    String? session;
    final user = await _request(
      '/api/v1/auth/${name == null ? 'login' : 'signup'}',
      name == null ? 200 : 201,
      (j) => jsonObject(j['user']),
      body: {
        'email': email,
        'password': password,
        if (name != null) 'full_name': name,
      },
      sendSession: false,
      onHeaders: (headers) =>
          session = sessionFromCookies(headers['set-cookie'] ?? const []),
    );
    if (session == null)
      throw const ApiFailure('Sesi akun tidak diterima dari server.');
    return (session!, user);
  }

  static String? sessionFromCookies(List<String> cookies) {
    for (final cookie in cookies) {
      final match = RegExp(r'^selidiki_session=([A-Za-z0-9_-]{43})(?:;|$)')
          .firstMatch(cookie);
      if (match != null) return match.group(1);
    }
    return null;
  }

  Future<Json> me() => _request(
    '/api/v1/auth/me',
    200,
    (j) => jsonObject(j['user']),
    authGet: true,
  );
  Future<Json> logout() =>
      _request('/api/v1/auth/logout', 200, (j) => j, body: {});

  Future<void> deleteAccount(String password) async {
    try {
      await _request(
        '/api/v1/auth/account',
        200,
        (j) {
          if (j['ok'] != true) throw const FormatException('account deletion');
        },
        body: {'password': password},
        method: 'DELETE',
      );
    } on ApiFailure catch (e) {
      if (e.status == 401)
        throw const ApiFailure(
          'Kata sandi salah atau sesi telah berakhir.',
          status: 401,
        );
      if (e.status == 403)
        throw const ApiFailure(
          'Akun administrator tidak dapat dihapus melalui layanan ini.',
          status: 403,
        );
      rethrow;
    }
  }

  Future<T> _request<T>(
    String path,
    int expected,
    T Function(Json) decode, {
    Json? body,
    String? method,
    bool sendSession = true,
    bool authGet = false,
    void Function(Headers)? onHeaders,
  }) async {
    final jwt = sendSession && (body != null || authGet)
        ? _token?.call()?.trim()
        : null;
    final cancel = CancelToken();
    try {
      final response = await _dio
          .requestUri<Object?>(
            _origin.resolve(path),
            data: body,
            cancelToken: cancel,
            options: Options(
              method: method ?? (body == null ? 'GET' : 'POST'),
              followRedirects: false,
              responseType: ResponseType.plain,
              headers: {
                'Accept': 'application/json',
                if (jwt != null && jwt.isNotEmpty)
                  'Authorization': 'Bearer $jwt',
              },
              contentType: body == null ? null : Headers.jsonContentType,
              validateStatus: (_) => true,
            ),
          )
          .timeout(
            const Duration(seconds: 15),
            onTimeout: () {
              cancel.cancel();
              throw const ApiFailure(
                'Layanan tidak merespons tepat waktu. Periksa hasil sebelum mengirim ulang laporan.',
              );
            },
          );
      if (response.statusCode != expected)
        throw ApiFailure.http(response.statusCode);
      onHeaders?.call(response.headers);
      return decode(jsonObject(jsonDecode(response.data as String)));
    } on DioException {
      throw const ApiFailure(
        'Koneksi ke SELIDIKI gagal. Periksa jaringan Anda dan coba lagi.',
      );
    } on FormatException {
      throw const ApiFailure(
        'Respons layanan tidak dapat dibaca. Coba lagi nanti.',
      );
    } on TypeError {
      throw const ApiFailure(
        'Format respons layanan tidak sesuai. Coba lagi nanti.',
      );
    }
  }

  void close() => _dio.close(force: true);
}
