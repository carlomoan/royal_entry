import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

/// Client configuration. The API base URL can be overridden at runtime from
/// Settings so the same APK works against staging and production.
class AppConfig {
  static const defaultBaseUrl = 'https://royalentry.foctek.co.tz/api/v1';
  static const _baseUrlKey = 'api_base_url';
  static const _deviceIdKey = 'device_id';

  static Future<String> baseUrl() async {
    final prefs = await SharedPreferences.getInstance();
    final url = prefs.getString(_baseUrlKey)?.trim();
    if (url == null || url.isEmpty) return defaultBaseUrl;
    return url.endsWith('/') ? url.substring(0, url.length - 1) : url;
  }

  static Future<void> setBaseUrl(String url) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_baseUrlKey, url.trim());
  }

  /// Stable device ID used as the idempotency namespace for queued mutations.
  static Future<String> deviceId() async {
    final prefs = await SharedPreferences.getInstance();
    var id = prefs.getString(_deviceIdKey);
    if (id == null || id.isEmpty) {
      id = const Uuid().v4();
      await prefs.setString(_deviceIdKey, id);
    }
    return id;
  }
}
