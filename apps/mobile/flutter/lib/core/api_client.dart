import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';
import 'session.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.message, {this.otpRequired = false});

  final int statusCode;
  final String message;
  final bool otpRequired;

  @override
  String toString() => message;
}

/// Thin JSON client for the RoyalEntry API. Unwraps the `{ success, data }`
/// envelope and keeps the bearer token out of screen code.
class ApiClient {
  ApiClient({required this.baseUrl, this.session});

  final String baseUrl;
  final Session? session;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        if (session != null) 'Authorization': 'Bearer ${session!.accessToken}',
      };

  Future<dynamic> get(String path) => _send('GET', path, null);
  Future<dynamic> post(String path, Object body) => _send('POST', path, body);

  Future<dynamic> _send(String method, String path, Object? body) async {
    final uri = Uri.parse('$baseUrl$path');
    late http.Response response;
    try {
      final request = http.Request(method, uri)..headers.addAll(_headers);
      if (body != null) request.body = jsonEncode(body);
      response = await http.Client().send(request).then(http.Response.fromStream);
    } on http.ClientException catch (error) {
      throw ApiException(0, 'Cannot reach the server: ${error.message}');
    } catch (error) {
      throw ApiException(0, 'Cannot reach the server: $error');
    }

    Map<String, dynamic> payload;
    try {
      final decoded = jsonDecode(response.body);
      payload = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
    } catch (_) {
      payload = <String, dynamic>{};
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return payload['data'] ?? payload;
    }

    final nested = payload['error'];
    final message = (nested is Map ? nested['message'] : null)?.toString() ??
        payload['message']?.toString() ??
        'Request failed (${response.statusCode})';
    final code = (nested is Map ? nested['code'] : null)?.toString() ?? '';
    throw ApiException(
      response.statusCode,
      message,
      otpRequired: response.statusCode == 428 || code == 'OTP_REQUIRED',
    );
  }

  /// Login is unauthenticated, so it builds its own client.
  static Future<Session> login({
    required String baseUrl,
    required String login,
    required String password,
  }) async {
    final client = ApiClient(baseUrl: baseUrl);
    final data = await client.post('/auth/login', {
      'login': login,
      'password': password,
    });
    final session = Session.fromJson(Map<String, dynamic>.from(data as Map));
    if (session == null) throw ApiException(200, 'Sign-in response was incomplete');
    return session;
  }

  /// Refresh the base URL from settings on each new client instance.
  static Future<ApiClient> create([Session? session]) async {
    return ApiClient(baseUrl: await AppConfig.baseUrl(), session: session);
  }
}
