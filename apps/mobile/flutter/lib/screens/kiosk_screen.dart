import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:uuid/uuid.dart';

import '../core/api_client.dart';
import '../core/session.dart';
import '../data/database.dart';
import '../data/models.dart';
import '../services/sync_service.dart';

class KioskScreen extends StatefulWidget {
  const KioskScreen({
    super.key,
    required this.event,
    required this.session,
  });

  final AssignedEvent event;
  final Session session;

  @override
  State<KioskScreen> createState() => _KioskScreenState();
}

class _KioskScreenState extends State<KioskScreen> {
  late final SyncService _sync;
  final _codeController = TextEditingController();
  final _otpController = TextEditingController();
  final _searchController = TextEditingController();

  List<LocalGate> _gates = [];
  List<LocalGuest> _guests = [];
  List<PendingScan> _pending = [];
  String? _gateId;
  String? _shortLinkForOtp;
  bool _busy = false;
  bool _syncing = false;
  String? _message;
  bool _messageOk = false;
  int _arrived = 0;

  @override
  void initState() {
    super.initState();
    _sync = SyncService(widget.session);
    _loadLocal();
  }

  @override
  void dispose() {
    _codeController.dispose();
    _otpController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadLocal({String search = ''}) async {
    final eventId = widget.event.id;
    final gates = await AppDatabase.instance.gates(eventId);
    final guests = await AppDatabase.instance.guests(eventId, search: search);
    final pending = await AppDatabase.instance.pendingScans(eventId: eventId);
    int arrived = 0;
    for (final guest in guests) {
      final invitation = await AppDatabase.instance.invitationByGuestId(guest.id);
      if (invitation?.isScanned ?? false) arrived++;
    }
    if (!mounted) return;
    setState(() {
      _gates = gates;
      _guests = guests;
      _pending = pending;
      _arrived = arrived;
      if (_gateId == null && gates.isNotEmpty) _gateId = gates.first.id;
    });
  }

  Future<void> _submitCode(String raw) async {
    final code = raw.trim();
    if (code.isEmpty) return;
    final guest = await AppDatabase.instance.guestByShortLink(code);
    if (guest == null) {
      _show('Guest not found in the cached list. Refresh the event first.', false);
      return;
    }
    final invitation = await AppDatabase.instance.invitationByShortLink(code);
    if (invitation?.isScanned ?? false) {
      _show('${guest.fullName} has already been checked in.', false);
      return;
    }
    await _queueAndSend(code, guest.fullName);
    _codeController.clear();
  }

  Future<void> _queueAndSend(String shortLink, String guestName) async {
    final scan = PendingScan(
      clientId: const Uuid().v4(),
      eventId: widget.event.id,
      shortLink: shortLink,
      scannedAt: DateTime.now().toUtc().toIso8601String(),
      gateId: _gateId,
      scanSource: 'qr_offline',
    );
    // Save locally first — the scanner never waits for the network.
    await AppDatabase.instance.insertPendingScan(scan);
    await _loadLocal();
    setState(() => _busy = true);
    final result = await _sync.pushPending(eventId: widget.event.id);
    if (!mounted) return;
    setState(() => _busy = false);
    if (result.error != null) {
      _show('$guestName saved on this device. Will sync when online.', true);
    } else if (result.accepted > 0) {
      _show('Checked in: $guestName', true);
      await _loadLocal();
    } else if (result.duplicates > 0) {
      _show('$guestName was already checked in.', false);
    } else {
      _show('$guestName saved on this device. Will sync when online.', true);
    }
  }

  Future<void> _openScanner() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const _ScannerView()),
    );
    if (code != null && code.isNotEmpty) await _submitCode(code);
  }

  Future<void> _sendOtp() async {
    final shortLink = _shortLinkForOtp;
    if (shortLink == null) return;
    setState(() => _busy = true);
    try {
      final api = await ApiClient.create(widget.session);
      await api.post('/events/${widget.event.id}/scan/otp/send', {
        'short_link': shortLink,
      });
      if (mounted) _show('OTP sent to the guest.', true);
    } on ApiException catch (error) {
      if (mounted) _show(error.message, false);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyOtp() async {
    final shortLink = _shortLinkForOtp;
    if (shortLink == null || _otpController.text.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      final api = await ApiClient.create(widget.session);
      final data = await api.post('/events/${widget.event.id}/scan/otp/verify', {
        'short_link': shortLink,
        'code': _otpController.text.trim(),
        'gate': _selectedGateName(),
      });
      if (!mounted) return;
      setState(() {
        _shortLinkForOtp = null;
        _otpController.clear();
      });
      final name = data is Map ? data['guest_name']?.toString() : null;
      _show('Checked in: ${name ?? "guest"}', true);
      await _loadLocal();
    } on ApiException catch (error) {
      if (mounted) _show(error.message, false);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _selectedGateName() {
    for (final gate in _gates) {
      if (gate.id == _gateId) return gate.name;
    }
    return null;
  }

  Future<void> _syncNow() async {
    setState(() => _syncing = true);
    final result = await _sync.pushPending(eventId: widget.event.id);
    if (!mounted) return;
    setState(() => _syncing = false);
    if (result.error != null) {
      _show(result.error!, false);
    } else {
      _show('Synced: ${result.accepted} accepted, ${result.duplicates} duplicates, ${result.rejected} rejected.', true);
      await _loadLocal();
    }
  }

  void _show(String message, bool ok) {
    if (!mounted) return;
    setState(() {
      _message = message;
      _messageOk = ok;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0B1B3F),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0B1B3F),
        foregroundColor: Colors.white,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Gate Kiosk', style: TextStyle(fontSize: 17)),
            Text(widget.event.title,
                style: const TextStyle(fontSize: 11, color: Color(0xFFA9B8D8))),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Sync now',
            icon: _syncing
                ? const SizedBox(
                    height: 18,
                    width: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.sync),
            onPressed: _syncing ? null : _syncNow,
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _Stats(arrived: _arrived, pending: _pending.length),
            const SizedBox(height: 16),
            if (_gates.isNotEmpty)
              DropdownButtonFormField<String>(
                initialValue: _gateId,
                decoration: const InputDecoration(
                  labelText: 'Gate',
                  filled: true,
                  fillColor: Color(0xFF142A5C),
                  border: OutlineInputBorder(),
                ),
                dropdownColor: const Color(0xFF142A5C),
                items: _gates
                    .map((g) => DropdownMenuItem(
                          value: g.id,
                          child: Text(g.name,
                              style: const TextStyle(color: Colors.white)),
                        ))
                    .toList(),
                onChanged: (value) => setState(() => _gateId = value),
              ),
            const SizedBox(height: 16),
            if (_message != null)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: _messageOk
                      ? const Color(0xFF065F46)
                      : const Color(0xFF9F1239),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(_message!,
                    style: const TextStyle(color: Colors.white)),
              ),
            TextField(
              controller: _codeController,
              autofocus: true,
              onSubmitted: _busy ? null : _submitCode,
              decoration: const InputDecoration(
                labelText: 'Scan or type entry code',
                hintText: 'e.g. LAFE-QORI-2180',
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(),
                prefixIcon: Icon(Icons.qr_code_scanner),
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: _busy ? null : () => _submitCode(_codeController.text),
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFFE3B341),
                      foregroundColor: const Color(0xFF0B1B3F),
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                    icon: const Icon(Icons.check),
                    label: const Text('Check in'),
                  ),
                ),
                const SizedBox(width: 10),
                IconButton.filled(
                  onPressed: _busy ? null : _openScanner,
                  tooltip: 'Scan QR with camera',
                  icon: const Icon(Icons.camera_alt),
                ),
              ],
            ),
            if (_shortLinkForOtp != null) ...[
              const SizedBox(height: 16),
              Card(
                color: const Color(0xFF142A5C),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text('OTP required',
                          style: TextStyle(
                              color: Colors.white, fontWeight: FontWeight.bold)),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _otpController,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Guest OTP',
                          filled: true,
                          fillColor: Colors.white,
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          TextButton(
                              onPressed: _busy ? null : _sendOtp,
                              child: const Text('Resend OTP')),
                          const Spacer(),
                          FilledButton(
                              onPressed: _busy ? null : _verifyOtp,
                              child: const Text('Verify')),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 20),
            TextField(
              controller: _searchController,
              onChanged: (value) => _loadLocal(search: value),
              decoration: const InputDecoration(
                labelText: 'Find a guest',
                hintText: 'Name, phone or table',
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(),
                prefixIcon: Icon(Icons.search),
              ),
            ),
            const SizedBox(height: 8),
            ..._guests.take(40).map((guest) => _GuestTile(
                  guest: guest,
                  onTap: () async {
                    final invitation =
                        await AppDatabase.instance.invitationByGuestId(guest.id);
                    if (invitation == null) return;
                    await _submitCode(invitation.shortLink);
                  },
                )),
          ],
        ),
      ),
    );
  }
}

class _Stats extends StatelessWidget {
  const _Stats({required this.arrived, required this.pending});

  final int arrived;
  final int pending;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: _StatCard(label: 'Arrived', value: arrived, color: Colors.green),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: _StatCard(
              label: 'Queued', value: pending, color: const Color(0xFFE3B341)),
        ),
      ],
    );
  }
}

class _StatCard extends StatelessWidget {
  const _StatCard({required this.label, required this.value, required this.color});

  final String label;
  final int value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFF142A5C),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        children: [
          Text('$value',
              style: TextStyle(color: color, fontSize: 28, fontWeight: FontWeight.w900)),
          Text(label,
              style: const TextStyle(color: Color(0xFFA9B8D8), fontSize: 11)),
        ],
      ),
    );
  }
}

class _ScannerView extends StatefulWidget {
  const _ScannerView();

  @override
  State<_ScannerView> createState() => _ScannerViewState();
}

class _ScannerViewState extends State<_ScannerView> {
  final _controller = MobileScannerController();
  bool _handled = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onDetect(BarcodeCapture capture) {
    if (_handled) return;
    for (final barcode in capture.barcodes) {
      final value = barcode.rawValue;
      if (value == null || value.isEmpty) continue;
      _handled = true;
      Navigator.of(context).pop(value);
      return;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: const Color(0xFF0B1B3F),
        foregroundColor: Colors.white,
        title: const Text('Scan guest QR'),
        actions: [
          IconButton(
            icon: const Icon(Icons.flash_on),
            onPressed: () => _controller.toggleTorch(),
          ),
        ],
      ),
      body: MobileScanner(controller: _controller, onDetect: _onDetect),
    );
  }
}

class _GuestTile extends StatelessWidget {
  const _GuestTile({required this.guest, required this.onTap});

  final LocalGuest guest;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: const Color(0xFF142A5C),
      child: ListTile(
        onTap: onTap,
        title: Text(guest.fullName,
            style: const TextStyle(color: Colors.white, fontSize: 14)),
        subtitle: Text(
          [guest.guestCategory, guest.tableNumber, guest.phone]
              .where((v) => v != null && v.isNotEmpty)
              .join(' · '),
          style: const TextStyle(color: Color(0xFFA9B8D8), fontSize: 11),
        ),
        trailing: const Icon(Icons.arrow_forward_ios,
            size: 14, color: Color(0xFFE3B341)),
      ),
    );
  }
}
