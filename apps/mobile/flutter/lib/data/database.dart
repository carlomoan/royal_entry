import 'dart:async';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import 'models.dart';

/// Local SQLite mirror of the data needed at the gate. Writes happen here first
/// so scanning is instant; the API sync runs in the background.
class AppDatabase {
  AppDatabase._();
  static final AppDatabase instance = AppDatabase._();

  Database? _db;

  Future<Database> get database async {
    final existing = _db;
    if (existing != null) return existing;
    final dir = await getDatabasesPath();
    final path = p.join(dir, 'royalentry_mobile.db');
    final db = await openDatabase(
      path,
      version: 1,
      onCreate: _create,
    );
    _db = db;
    return db;
  }

  Future<void> _create(Database db, int version) async {
    await db.execute('''
      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        status TEXT,
        event_date TEXT,
        venue_name TEXT,
        guest_count_expected INTEGER,
        gate_name TEXT,
        zone TEXT
      )
    ''');
    await db.execute('''
      CREATE TABLE guests (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT,
        table_number TEXT,
        guest_category TEXT
      )
    ''');
    await db.execute('CREATE INDEX idx_guests_event ON guests(event_id)');
    await db.execute('''
      CREATE TABLE invitations (
        id TEXT PRIMARY KEY,
        guest_id TEXT NOT NULL,
        short_link TEXT NOT NULL,
        status TEXT,
        scan_count INTEGER NOT NULL DEFAULT 0
      )
    ''');
    await db.execute('CREATE INDEX idx_invitations_guest ON invitations(guest_id)');
    await db.execute('CREATE UNIQUE INDEX idx_invitations_link ON invitations(short_link)');
    await db.execute('''
      CREATE TABLE gates (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        name TEXT NOT NULL,
        zone TEXT,
        capacity INTEGER,
        is_open INTEGER NOT NULL DEFAULT 1
      )
    ''');
    await db.execute('''
      CREATE TABLE pending_scans (
        client_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        short_link TEXT NOT NULL,
        scanned_at TEXT NOT NULL,
        gate_id TEXT,
        scan_source TEXT,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'pending'
      )
    ''');
    await db.execute('CREATE INDEX idx_pending_scans_event ON pending_scans(event_id)');
  }

  Future<void> replaceAssignedEvents(List<AssignedEvent> events) async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('events');
      for (final event in events) {
        await txn.insert('events', event.toMap(),
            conflictAlgorithm: ConflictAlgorithm.replace);
      }
    });
  }

  Future<List<AssignedEvent>> assignedEvents() async {
    final db = await database;
    final rows = await db.query('events', orderBy: 'title ASC');
    return rows.map((r) => AssignedEvent.fromMap(r)).toList();
  }

  Future<void> replaceEventData({
    required String eventId,
    required List<LocalGuest> guests,
    required List<LocalInvitation> invitations,
    required List<LocalGate> gates,
  }) async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('guests', where: 'event_id = ?', whereArgs: [eventId]);
      await txn.delete('invitations');
      await txn.delete('gates', where: 'event_id = ?', whereArgs: [eventId]);
      for (final guest in guests) {
        await txn.insert('guests', guest.toMap(),
            conflictAlgorithm: ConflictAlgorithm.replace);
      }
      for (final invitation in invitations) {
        await txn.insert('invitations', invitation.toMap(),
            conflictAlgorithm: ConflictAlgorithm.replace);
      }
      for (final gate in gates) {
        await txn.insert('gates', gate.toMap(),
            conflictAlgorithm: ConflictAlgorithm.replace);
      }
    });
  }

  Future<List<LocalGate>> gates(String eventId) async {
    final db = await database;
    final rows = await db.query('gates',
        where: 'event_id = ?', whereArgs: [eventId], orderBy: 'name ASC');
    return rows.map((r) => LocalGate.fromMap(r)).toList();
  }

  Future<List<LocalGuest>> guests(String eventId, {String search = ''}) async {
    final db = await database;
    final term = search.trim().toLowerCase();
    final rows = await db.query('guests',
        where: 'event_id = ?', whereArgs: [eventId], orderBy: 'full_name ASC');
    final guests = rows.map((r) => LocalGuest.fromMap(r)).toList();
    if (term.isEmpty) return guests;
    return guests.where((g) {
      return g.fullName.toLowerCase().contains(term) ||
          (g.phone ?? '').toLowerCase().contains(term) ||
          (g.tableNumber ?? '').toLowerCase().contains(term);
    }).toList();
  }

  Future<LocalGuest?> guestByShortLink(String shortLink) async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT g.* FROM invitations i
      JOIN guests g ON g.id = i.guest_id
      WHERE i.short_link = ? LIMIT 1
    ''', [shortLink]);
    if (rows.isEmpty) return null;
    return LocalGuest.fromMap(rows.first);
  }

  Future<LocalInvitation?> invitationByGuestId(String guestId) async {
    final db = await database;
    final rows = await db.query('invitations',
        where: 'guest_id = ?', whereArgs: [guestId], limit: 1);
    if (rows.isEmpty) return null;
    return LocalInvitation.fromMap(rows.first);
  }

  Future<LocalInvitation?> invitationByShortLink(String shortLink) async {
    final db = await database;
    final rows = await db.query('invitations',
        where: 'short_link = ?', whereArgs: [shortLink], limit: 1);
    if (rows.isEmpty) return null;
    return LocalInvitation.fromMap(rows.first);
  }

  Future<void> insertPendingScan(PendingScan scan) async {
    final db = await database;
    await db.insert('pending_scans', scan.toMap(),
        conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<List<PendingScan>> pendingScans({String? eventId}) async {
    final db = await database;
    final rows = eventId == null
        ? await db.query('pending_scans', orderBy: 'scanned_at ASC')
        : await db.query('pending_scans',
            where: 'event_id = ?', whereArgs: [eventId], orderBy: 'scanned_at ASC');
    return rows.map((r) => PendingScan.fromMap(r)).toList();
  }

  Future<int> pendingScanCount({String? eventId}) async {
    final db = await database;
    if (eventId == null) {
      final result = await db.rawQuery('SELECT COUNT(*) AS n FROM pending_scans');
      return (result.first['n'] as int?) ?? 0;
    }
    final result = await db.rawQuery(
        'SELECT COUNT(*) AS n FROM pending_scans WHERE event_id = ?', [eventId]);
    return (result.first['n'] as int?) ?? 0;
  }

  Future<void> deletePendingScans(List<String> clientIds) async {
    if (clientIds.isEmpty) return;
    final db = await database;
    final placeholders = List.filled(clientIds.length, '?').join(',');
    await db.execute(
        'DELETE FROM pending_scans WHERE client_id IN ($placeholders)', clientIds);
  }

  Future<void> markInvitationScanned(String shortLink) async {
    final db = await database;
    await db.rawUpdate(
        "UPDATE invitations SET status = 'scanned', scan_count = scan_count + 1 WHERE short_link = ?",
        [shortLink]);
  }

  Future<void> clearAll() async {
    final db = await database;
    await db.transaction((txn) async {
      for (final table in [
        'events', 'guests', 'invitations', 'gates', 'pending_scans'
      ]) {
        await txn.delete(table);
      }
    });
  }
}
