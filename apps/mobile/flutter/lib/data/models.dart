class AssignedEvent {
  AssignedEvent({
    required this.id,
    required this.title,
    this.status,
    this.eventDate,
    this.venueName,
    this.guestCountExpected,
    this.gateName,
    this.zone,
  });

  final String id;
  final String title;
  final String? status;
  final String? eventDate;
  final String? venueName;
  final int? guestCountExpected;
  final String? gateName;
  final String? zone;

  bool get isLive => status == 'active';

  factory AssignedEvent.fromJson(Map<String, dynamic> json) {
    return AssignedEvent(
      id: json['id'].toString(),
      title: (json['title'] ?? 'Untitled event').toString(),
      status: json['status']?.toString(),
      eventDate: json['event_date']?.toString(),
      venueName: json['venue_name']?.toString(),
      guestCountExpected: json['guest_count_expected'] == null
          ? null
          : int.tryParse(json['guest_count_expected'].toString()),
      gateName: json['gate_name']?.toString(),
      zone: json['zone']?.toString(),
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'title': title,
        'status': status,
        'event_date': eventDate,
        'venue_name': venueName,
        'guest_count_expected': guestCountExpected,
        'gate_name': gateName,
        'zone': zone,
      };

  factory AssignedEvent.fromMap(Map<String, dynamic> map) {
    return AssignedEvent(
      id: map['id'] as String,
      title: map['title'] as String? ?? 'Untitled event',
      status: map['status'] as String?,
      eventDate: map['event_date'] as String?,
      venueName: map['venue_name'] as String?,
      guestCountExpected: map['guest_count_expected'] as int?,
      gateName: map['gate_name'] as String?,
      zone: map['zone'] as String?,
    );
  }
}

class LocalGuest {
  LocalGuest({
    required this.id,
    required this.eventId,
    required this.fullName,
    this.phone,
    this.tableNumber,
    this.guestCategory,
  });

  final String id;
  final String eventId;
  final String fullName;
  final String? phone;
  final String? tableNumber;
  final String? guestCategory;

  factory LocalGuest.fromJson(Map<String, dynamic> json) {
    return LocalGuest(
      id: json['id'].toString(),
      eventId: json['event_id'].toString(),
      fullName: (json['full_name'] ?? 'Guest').toString(),
      phone: json['phone']?.toString(),
      tableNumber: json['table_number']?.toString(),
      guestCategory: json['guest_category']?.toString(),
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'event_id': eventId,
        'full_name': fullName,
        'phone': phone,
        'table_number': tableNumber,
        'guest_category': guestCategory,
      };

  factory LocalGuest.fromMap(Map<String, dynamic> map) {
    return LocalGuest(
      id: map['id'] as String,
      eventId: map['event_id'] as String,
      fullName: map['full_name'] as String? ?? 'Guest',
      phone: map['phone'] as String?,
      tableNumber: map['table_number'] as String?,
      guestCategory: map['guest_category'] as String?,
    );
  }
}

class LocalInvitation {
  LocalInvitation({
    required this.id,
    required this.guestId,
    required this.shortLink,
    this.status,
    this.scanCount = 0,
  });

  final String id;
  final String guestId;
  final String shortLink;
  final String? status;
  final int scanCount;

  bool get isScanned => status == 'scanned' || scanCount > 0;

  factory LocalInvitation.fromJson(Map<String, dynamic> json) {
    return LocalInvitation(
      id: json['id'].toString(),
      guestId: json['guest_id'].toString(),
      shortLink: json['short_link'].toString(),
      status: json['status']?.toString(),
      scanCount: int.tryParse(json['scan_count']?.toString() ?? '0') ?? 0,
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'guest_id': guestId,
        'short_link': shortLink,
        'status': status,
        'scan_count': scanCount,
      };

  factory LocalInvitation.fromMap(Map<String, dynamic> map) {
    return LocalInvitation(
      id: map['id'] as String,
      guestId: map['guest_id'] as String,
      shortLink: map['short_link'] as String,
      status: map['status'] as String?,
      scanCount: (map['scan_count'] as int?) ?? 0,
    );
  }
}

class LocalGate {
  LocalGate({
    required this.id,
    required this.eventId,
    required this.name,
    this.zone,
    this.capacity,
    this.isOpen = true,
  });

  final String id;
  final String eventId;
  final String name;
  final String? zone;
  final int? capacity;
  final bool isOpen;

  factory LocalGate.fromJson(Map<String, dynamic> json) {
    return LocalGate(
      id: json['id'].toString(),
      eventId: json['event_id'].toString(),
      name: (json['name'] ?? 'Gate').toString(),
      zone: json['zone']?.toString(),
      capacity: json['capacity'] == null ? null : int.tryParse(json['capacity'].toString()),
      isOpen: json['is_open'] == null ? true : json['is_open'] == true || json['is_open'] == 1,
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'event_id': eventId,
        'name': name,
        'zone': zone,
        'capacity': capacity,
        'is_open': isOpen ? 1 : 0,
      };

  factory LocalGate.fromMap(Map<String, dynamic> map) {
    return LocalGate(
      id: map['id'] as String,
      eventId: map['event_id'] as String,
      name: map['name'] as String? ?? 'Gate',
      zone: map['zone'] as String?,
      capacity: map['capacity'] as int?,
      isOpen: (map['is_open'] as int?) == 1,
    );
  }
}

class PendingScan {
  PendingScan({
    required this.clientId,
    required this.eventId,
    required this.shortLink,
    required this.scannedAt,
    this.gateId,
    this.scanSource,
    this.notes,
    this.status = 'pending',
  });

  final String clientId;
  final String eventId;
  final String shortLink;
  final String scannedAt;
  final String? gateId;
  final String? scanSource;
  final String? notes;
  final String status;

  Map<String, dynamic> toMap() => {
        'client_id': clientId,
        'event_id': eventId,
        'short_link': shortLink,
        'scanned_at': scannedAt,
        'gate_id': gateId,
        'scan_source': scanSource,
        'notes': notes,
        'status': status,
      };

  factory PendingScan.fromMap(Map<String, dynamic> map) {
    return PendingScan(
      clientId: map['client_id'] as String,
      eventId: map['event_id'] as String,
      shortLink: map['short_link'] as String,
      scannedAt: map['scanned_at'] as String,
      gateId: map['gate_id'] as String?,
      scanSource: map['scan_source'] as String?,
      notes: map['notes'] as String?,
      status: map['status'] as String? ?? 'pending',
    );
  }

  Map<String, dynamic> toMutationPayload() => {
        'short_link': shortLink,
        'scanned_at': scannedAt,
        if (gateId != null) 'gate_id': gateId,
        'scan_source': scanSource ?? 'qr_offline',
        if (notes != null) 'notes': notes,
      };
}
