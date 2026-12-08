import 'package:flutter/material.dart';

import '../core/api_client.dart';
import '../core/session.dart';
import '../data/database.dart';
import '../data/models.dart';
import '../services/sync_service.dart';

class EventsScreen extends StatefulWidget {
  const EventsScreen({
    super.key,
    required this.session,
    required this.onOpenKiosk,
    required this.onSignOut,
  });

  final Session session;
  final Future<void> Function(AssignedEvent event) onOpenKiosk;
  final Future<void> Function() onSignOut;

  @override
  State<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends State<EventsScreen> {
  late final SyncService _sync;
  List<AssignedEvent> _events = [];
  bool _loading = true;
  String? _error;
  String? _syncingEvent;

  @override
  void initState() {
    super.initState();
    _sync = SyncService(widget.session);
    _load();
  }

  Future<void> _load({bool refresh = true}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      if (refresh) {
        await _sync.loadEvents();
      }
      final cached = await AppDatabase.instance.assignedEvents();
      if (mounted) setState(() => _events = cached);
    } on ApiException catch (error) {
      // Offline: still show the cached list.
      final cached = await AppDatabase.instance.assignedEvents();
      if (mounted) {
        setState(() {
          _events = cached;
          _error = '${error.message} — showing saved events';
        });
      }
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _open(AssignedEvent event) async {
    setState(() => _syncingEvent = event.id);
    try {
      await _sync.pullEvent(event.id);
    } catch (_) {
      // Continue with cached data — the kiosk can still scan offline.
    } finally {
      if (mounted) setState(() => _syncingEvent = null);
    }
    await widget.onOpenKiosk(event);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0B1B3F),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0B1B3F),
        foregroundColor: Colors.white,
        title: const Text('My Events'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: _loading ? null : () => _load(),
          ),
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: widget.onSignOut,
          ),
        ],
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
            child: Text(
              'Signed in as ${widget.session.fullName}',
              style: const TextStyle(color: Color(0xFFA9B8D8), fontSize: 13),
            ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Text(_error!,
                  style: const TextStyle(color: Color(0xFFFFC9A8), fontSize: 12)),
            ),
          Expanded(
            child: _loading && _events.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _events.isEmpty
                    ? const Center(
                        child: Padding(
                          padding: EdgeInsets.all(32),
                          child: Text(
                            'No events assigned to you yet.\nAsk an event manager to assign you from the event\'s Staff tab.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Color(0xFFA9B8D8)),
                          ),
                        ),
                      )
                    : RefreshIndicator(
                        onRefresh: () => _load(),
                        child: ListView.builder(
                          padding: const EdgeInsets.all(16),
                          itemCount: _events.length,
                          itemBuilder: (context, index) {
                            final event = _events[index];
                            final busy = _syncingEvent == event.id;
                            return Card(
                              color: const Color(0xFF142A5C),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(16),
                              ),
                              child: Padding(
                                padding: const EdgeInsets.all(18),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Expanded(
                                          child: Text(event.title,
                                              style: const TextStyle(
                                                  color: Colors.white,
                                                  fontSize: 18,
                                                  fontWeight: FontWeight.bold)),
                                        ),
                                        if (event.isLive)
                                          const Chip(
                                            label: Text('LIVE'),
                                            backgroundColor: Color(0xFF065F46),
                                            labelStyle: TextStyle(
                                                color: Color(0xFFA7F3D0),
                                                fontSize: 10),
                                          ),
                                      ],
                                    ),
                                    const SizedBox(height: 10),
                                    if (event.eventDate != null)
                                      _Info(Icons.calendar_today, event.eventDate!),
                                    if (event.venueName != null)
                                      _Info(Icons.place, event.venueName!),
                                    if (event.guestCountExpected != null)
                                      _Info(Icons.people,
                                          '${event.guestCountExpected} expected guests'),
                                    if (event.gateName != null || event.zone != null)
                                      _Info(Icons.door_front_door,
                                          'Your post: ${[event.gateName, event.zone].where((v) => v != null && v.isNotEmpty).join(' · ')}'),
                                    const SizedBox(height: 16),
                                    SizedBox(
                                      width: double.infinity,
                                      child: FilledButton.icon(
                                        onPressed: busy ? null : () => _open(event),
                                        style: FilledButton.styleFrom(
                                          backgroundColor: const Color(0xFFE3B341),
                                          foregroundColor: const Color(0xFF0B1B3F),
                                          padding: const EdgeInsets.symmetric(vertical: 14),
                                        ),
                                        icon: busy
                                            ? const SizedBox(
                                                height: 16,
                                                width: 16,
                                                child: CircularProgressIndicator(
                                                    strokeWidth: 2),
                                              )
                                            : const Icon(Icons.qr_code_scanner),
                                        label: Text(busy
                                            ? 'Refreshing…'
                                            : 'Open Gate Kiosk'),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                      ),
          ),
        ],
      ),
    );
  }
}

class _Info extends StatelessWidget {
  const _Info(this.icon, this.text);

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        children: [
          Icon(icon, size: 14, color: const Color(0xFFA9B8D8)),
          const SizedBox(width: 8),
          Expanded(
            child: Text(text,
                style: const TextStyle(color: Color(0xFFC7D3EC), fontSize: 12)),
          ),
        ],
      ),
    );
  }
}
