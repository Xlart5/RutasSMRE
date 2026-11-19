import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../models/punto_gps.dart';

/// Cola local SQLite (offline-first): guarda cada punto aunque no haya red.
class LocalDb {
  LocalDb._();
  static final LocalDb instance = LocalDb._();

  Database? _db;

  Future<Database> get db async {
    if (_db != null) return _db!;
    final dir = await getDatabasesPath();
    final path = p.join(dir, 'smre_chofer.db');
    _db = await openDatabase(
      path,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE puntos (
            event_id TEXT PRIMARY KEY,
            chofer_id TEXT NOT NULL,
            ruta_id TEXT,
            latitud REAL NOT NULL,
            longitud REAL NOT NULL,
            velocidad_kmh REAL,
            precision_metros REAL,
            bateria_pct INTEGER,
            conectado INTEGER,
            timestamp_evento TEXT NOT NULL,
            enviado INTEGER NOT NULL DEFAULT 0
          )
        ''');
        await db.execute('CREATE INDEX idx_puntos_enviado ON puntos (enviado)');
      },
    );
    return _db!;
  }

  Future<void> insertar(PuntoGps punto) async {
    final d = await db;
    await d.insert('puntos', punto.toDbMap(),
        conflictAlgorithm: ConflictAlgorithm.ignore);
  }

  Future<void> marcarEnviado(String eventId) async {
    final d = await db;
    await d.update('puntos', {'enviado': 1},
        where: 'event_id = ?', whereArgs: [eventId]);
  }

  Future<List<PuntoGps>> pendientes({int limit = 200}) async {
    final d = await db;
    final rows = await d.query(
      'puntos',
      where: 'enviado = 0',
      orderBy: 'timestamp_evento ASC',
      limit: limit,
    );
    return rows.map(PuntoGps.fromDbMap).toList();
  }

  Future<int> contarPendientes() async {
    final d = await db;
    final r = await d.rawQuery('SELECT COUNT(*) c FROM puntos WHERE enviado = 0');
    return (r.first['c'] as int?) ?? 0;
  }

  Future<int> contarTotal() async {
    final d = await db;
    final r = await d.rawQuery('SELECT COUNT(*) c FROM puntos');
    return (r.first['c'] as int?) ?? 0;
  }
}
