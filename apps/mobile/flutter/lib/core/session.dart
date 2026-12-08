import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

class Session {
  final String accessToken;
  final String refreshToken;
  final Map<String, dynamic> user;

  Session({
    required this.accessToken,
    required this.refreshToken,
    required this.user,
  });

  String get role => (user['role'] ?? '').toString().toLowerCase();
  String get fullName => (user['full_name'] ?? user['email'] ?? 'User').toString();
  String? get organizationId => user['organization_id']?.toString();

  Map<String, dynamic> toJson() => {
        'access_token': accessToken,
        'refresh_token': refreshToken,
        'user': user,
      };

  static Session? fromJson(Map<String, dynamic> json) {
    final token = json['access_token']?.toString();
    if (token == null || token.isEmpty) return null;
    final rawUser = json['user'];
    return Session(
      accessToken: token,
      refreshToken: json['refresh_token']?.toString() ?? '',
      user: rawUser is Map ? Map<String, dynamic>.from(rawUser) : <String, dynamic>{},
    );
  }

  static const _key = 'royalentry_session';

  static Future<Session?> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null || raw.isEmpty) return null;
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map) return fromJson(Map<String, dynamic>.from(decoded));
    } catch (_) {
      // Corrupt session — treat as signed out.
    }
    return null;
  }

  static Future<void> save(Session session) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, jsonEncode(session.toJson()));
  }

  static Future<void> clear() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_key);
  }
}
