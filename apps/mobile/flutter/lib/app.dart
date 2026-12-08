import 'package:flutter/material.dart';

import 'core/session.dart';
import 'data/database.dart';
import 'data/models.dart';
import 'screens/events_screen.dart';
import 'screens/kiosk_screen.dart';
import 'screens/login_screen.dart';

class RoyalEntryApp extends StatefulWidget {
  const RoyalEntryApp({super.key});

  @override
  State<RoyalEntryApp> createState() => _RoyalEntryAppState();
}

class _RoyalEntryAppState extends State<RoyalEntryApp> {
  Session? _session;
  AssignedEvent? _event;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    Session.load().then((session) {
      if (mounted) {
        setState(() {
          _session = session;
          _loading = false;
        });
      }
    });
  }

  Future<void> _signIn(Session session) async {
    setState(() {
      _session = session;
      _event = null;
    });
  }

  Future<void> _signOut() async {
    await Session.clear();
    await AppDatabase.instance.clearAll();
    if (!mounted) return;
    setState(() {
      _session = null;
      _event = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'RoyalEntry Gate Scanner',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF0B1B3F),
          primary: const Color(0xFF0B1B3F),
          secondary: const Color(0xFFE3B341),
        ),
        useMaterial3: true,
      ),
      home: _loading
          ? const Scaffold(
              body: Center(child: CircularProgressIndicator()),
            )
          : _session == null
              ? LoginScreen(onSignedIn: _signIn)
              : _event == null
                  ? EventsScreen(
                      session: _session!,
                      onOpenKiosk: (event) async {
                        setState(() => _event = event);
                      },
                      onSignOut: _signOut,
                    )
                  : KioskScreen(
                      event: _event!,
                      session: _session!,
                    ),
    );
  }
}
