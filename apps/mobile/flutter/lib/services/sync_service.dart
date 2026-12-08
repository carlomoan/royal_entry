import 'package:shared_preferences/shared_preferences.dart';

import '../config.dart';
import '../core/api_client.dart';
import '../core/session.dart';
import '../data/database.dart';
import '../data/models.dart';

class SyncResult {
  SyncResult({
    this.accepted = 0,
    this.duplicates = 0,
    this.rejected = 0,
    this.pulled = 0,
    this.error,
  });

  final int accepted;
  final int duplicates;
  final int rejected;
  final int pulled;
  final String? error;

  bool get ok => error == null;
}

/// Moves data between the local SQLite mirror and the API.
class SyncService {
  SyncService(this.session);

  final Session session;
  static const _cursorKey = 'sync_cursor';

  Future<ApiClient> _client() => ApiClient.create(session);

  /// Fetch assigned events and cache them locally.
  Future<List<AssignedEvent>> loadEvents() async {
    final api = await _client();
    final data = await api.get('/my/events') as List<dynamic>;
    final events = data
        .whereType<Map>()
        .map((e) => AssignedEvent.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    await AppDatabase.instance.replaceAssignedEvents(events);
    return events;
  }

  /// Incremental pull of guests/invitations/gates for one event.
  Future<int> pullEvent(String eventId) async {
    final prefs = await SharedPreferences.getInstance();
    final cursor = prefs.getString('$_cursorKey:$eventId');
    final query = cursor == null || cursor.isEmpty
        ? '/sync/pull?event_id=$eventId'
        : '/sync/pull?event_id=$eventId&since=${Uri.encodeComponent(cursor)}';
    final api = await _client();
    final data = await api.get(query) as Map<dynamic, dynamic>;

    List<LocalGuest> guests = [];
    List<LocalInvitation> invitations = [];
    List<LocalGate> gates = [];
    final eventData = data['data'];
    if (eventData is Map) {
      guests = _list(eventData['guests'])
          .map((e) => LocalGuest.fromJson(e))
          .toList();
      invitations = _list(eventData['invitations'])
          .map((e) => LocalInvitation.fromJson(e))
          .toList();
      gates = _list(eventData['gates'])
          .map((e) => LocalGate.fromJson(e))
          .toList();
      final nextCursor = eventData['cursor']?.toString();
      if (nextCursor != null && nextCursor.isNotEmpty) {
        await prefs.setString('$_cursorKey:$eventId', nextCursor);
      }
    }
    await AppDatabase.instance.replaceEventData(
      eventId: eventId,
      guests: guests,
      invitations: invitations,
      gates: gates,
    );
    return guests.length + invitations.length + gates.length;
  }

  List<Map<String, dynamic>> _list(dynamic value) {
    if (value is! List) return const [];
    return value
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
  }

  /// Push all queued scans in one idempotent batch. Items acknowledged as
  /// accepted or duplicate are removed locally; rejected items stay for review.
  Future<SyncResult> pushPending({String? eventId}) async {
    final pending = await AppDatabase.instance.pendingScans(eventId: eventId);
    if (pending.isEmpty) return SyncResult();
    try {
      final api = await _client();
      final deviceId = await AppConfig.deviceId();
      final data = await api.post('/sync/push', {
        'device_id': deviceId,
        'mutations': pending
            .map((scan) => {
                  'client_id': scan.clientId,
                  'type': 'scan',
                  'event_id': scan.eventId,
                  'payload': scan.toMutationPayload(),
                })
            .toList(),
      }) as Map<dynamic, dynamic>;

      final results = data['results'];
      final cleared = <String>[];
      int accepted = 0;
      int duplicates = 0;
      int rejected = 0;
      if (results is List) {
        for (var i = 0; i < results.length && i < pending.length; i++) {
          final item = results[i];
          final status = item is Map ? item['status']?.toString() : null;
          if (status == 'accepted' || status == 'duplicate') {
            cleared.add(pending[i].clientId);
            if (status == 'accepted') {
              accepted++;
              await AppDatabase.instance
                  .markInvitationScanned(pending[i].shortLink);
            } else {
              duplicates++;
            }
          } else {
            rejected++;
          }
        }
      }
      await AppDatabase.instance.deletePendingScans(cleared);
      return SyncResult(
          accepted: accepted, duplicates: duplicates, rejected: rejected);
    } on ApiException catch (error) {
      return SyncResult(error: error.message);
    } catch (error) {
      return SyncResult(error: error.toString());
    }
  }

  static Future<void> clearCursor(String eventId) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('$_cursorKey:$eventId');
  }
}
