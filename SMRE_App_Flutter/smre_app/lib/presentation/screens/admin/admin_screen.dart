import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../../data/models/ruta_model.dart';
import '../../providers/core_providers.dart';
import '../../widgets/app_shell.dart';
import 'mapa_selector_screen.dart';

class AdminScreen extends ConsumerStatefulWidget {
  const AdminScreen({super.key});

  @override
  ConsumerState<AdminScreen> createState() => _AdminScreenState();
}

class _AdminScreenState extends ConsumerState<AdminScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabController;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 3, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AppShell(
      titulo: 'AdministraciÃ³n',
      seleccion: 5,
      body: Container(
        decoration: const BoxDecoration(gradient: AppColors.gradienteFondo),
        child: Column(
          children: [
            TabBar(
              controller: _tabController,
              isScrollable: MediaQuery.of(context).size.width < 600,
              tabAlignment: MediaQuery.of(context).size.width < 600 ? TabAlignment.start : TabAlignment.fill,
              labelColor: Theme.of(context).colorScheme.primary,
              tabs: const [
                Tab(text: 'Choferes', icon: Icon(Icons.person_outline)),
                Tab(text: 'Recintos', icon: Icon(Icons.location_on_outlined)),
                Tab(text: 'Rutas', icon: Icon(Icons.route_outlined)),
              ],
            ),
            Expanded(
              child: TabBarView(
                controller: _tabController,
                children: const [_ChoferesTab(), _RecintosTab(), _RutasTab()],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Tab CHOFERES
// ---------------------------------------------------------------------------

class _ChoferesTab extends ConsumerWidget {
  const _ChoferesTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final choferes = FirebaseFirestore.instance.collection('usuarios').where('rol', isEqualTo: 'chofer');

    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: choferes.snapshots(),
      builder: (context, snapshot) {
        if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
        final docs = snapshot.data!.docs;
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (docs.isEmpty)
              const _EstadoVacio(
                icono: Icons.person_off_outlined,
                mensaje: 'AÃºn no hay choferes registrados.\nLos encargados de bus se registran\ncon "Continuar con Google".',
              )
            else
              ...docs.asMap().entries.map((e) {
                final i = e.key;
                final doc = e.value;
                final data = doc.data();
                return Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: EntradaAnimada(
                    orden: i,
                    child: Tarjeta3D(
                      padding: const EdgeInsets.all(12),
                      child: LayoutBuilder(
                        builder: (context, constraints) {
                          final info = Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  gradient: AppColors.gradientePrimario,
                                  shape: BoxShape.circle,
                                  boxShadow: AppColors.sombra3D(blur: 8, offset: const Offset(0, 3)),
                                ),
                                child: const Icon(Icons.person, color: Colors.white, size: 20),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      data['nombre'] as String? ?? 'â€”',
                                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    Text(
                                      [
                                        data['email'] as String? ?? '',
                                        if ((data['carnetIdentidad'] as String? ?? '').isNotEmpty)
                                          'C.I. ${data['carnetIdentidad']}',
                                      ].where((s) => s.isNotEmpty).join(' Â· '),
                                      style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                tooltip: 'Eliminar chofer',
                                icon: const Icon(Icons.delete_forever_outlined, size: 20, color: AppColors.alerta),
                                onPressed: () => _eliminarChofer(context, ref, doc.id, data['nombre'] as String? ?? ''),
                              ),
                            ],
                          );
                          return Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              info,
                              const SizedBox(height: 8),
                              SizedBox(
                                width: double.infinity,
                                child: _MunicipioDropdown(
                                  choferId: doc.id,
                                  municipioActual: data['municipioAsignado'] as String?,
                                ),
                              ),
                            ],
                          );
                        },
                      ),
                    ),
                  ),
                );
              }),
          ],
        );
      },
    );
  }

  Future<void> _eliminarChofer(BuildContext context, WidgetRef ref, String uid, String nombre) async {
    final ok = await _confirmarPeligro(
      context,
      titulo: 'Eliminar chofer',
      mensaje: 'Se eliminarÃ¡ a "$nombre" junto con TODAS sus rutas y el registro GPS '
          'de cada una. Sus maletas volverÃ¡n al CDL como disponibles. '
          'Esta acciÃ³n no se puede deshacer.',
      textoBoton: 'SÃ­, eliminar chofer',
    );
    if (ok != true) return;

    final fs = FirebaseFirestore.instance;
    // 1. Rutas del chofer + su traza GPS (subcolecciÃ³n puntos_gps).
    final rutasSnap = await fs.collection('rutas').where('choferId', isEqualTo: uid).get();
    for (final rutaDoc in rutasSnap.docs) {
      while (true) {
        final pts = await rutaDoc.reference.collection('puntos_gps').limit(400).get();
        if (pts.docs.isEmpty) break;
        final batch = fs.batch();
        for (final d in pts.docs) {
          batch.delete(d.reference);
        }
        await batch.commit();
      }
      await rutaDoc.reference.delete();
    }
    // 2. Liberar sus maletas: vuelven al CDL como disponibles.
    final maletasSnap = await fs
        .collection('maletas_electorales')
        .where('choferAsignadoId', isEqualTo: uid)
        .get();
    if (maletasSnap.docs.isNotEmpty) {
      final batch = fs.batch();
      for (final d in maletasSnap.docs) {
        batch.update(d.reference, {
          'estado': 'retornada',
          'choferAsignadoId': FieldValue.delete(),
          'busId': FieldValue.delete(),
          'recintoEntregaId': FieldValue.delete(),
        });
      }
      await batch.commit();
    }
    // 3. Eliminar el perfil (su acceso queda bloqueado).
    await fs.collection('usuarios').doc(uid).delete();

    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Chofer "$nombre" eliminado junto con sus rutas.'), backgroundColor: AppColors.enRuta),
      );
    }
  }

  Future<bool?> _confirmarPeligro(
    BuildContext context, {
    required String titulo,
    required String mensaje,
    required String textoBoton,
  }) {
    return showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Row(
          children: [
            const Icon(Icons.warning_amber_rounded, color: AppColors.alerta),
            const SizedBox(width: 8),
            Expanded(child: Text(titulo, style: const TextStyle(fontSize: 17))),
          ],
        ),
        content: Text(mensaje, style: const TextStyle(fontSize: 13.5, height: 1.4)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancelar')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.alerta),
            onPressed: () => Navigator.pop(context, true),
            child: Text(textoBoton),
          ),
        ],
      ),
    );
  }
}

const kMunicipiosCochabamba = [
  'Cercado (Cochabamba)',
  'Quillacollo',
  'Sacaba',
  'Tiquipaya',
  'Colcapirhua',
  'Vinto',
  'Punata',
  'Cliza',
  'Aiquile',
  'Villa Tunari',
];

class _MunicipioDropdown extends StatelessWidget {
  final String choferId;
  final String? municipioActual;
  const _MunicipioDropdown({required this.choferId, required this.municipioActual});

  @override
  Widget build(BuildContext context) {
    return DropdownButtonFormField<String>(
      value: municipioActual,
      isDense: true,
      decoration: const InputDecoration(labelText: 'Municipio asignado', isDense: true),
      items: kMunicipiosCochabamba
          .map((m) => DropdownMenuItem(value: m, child: Text(m, overflow: TextOverflow.ellipsis)))
          .toList(),
      onChanged: (municipio) {
        if (municipio == null) return;
        FirebaseFirestore.instance
            .collection('usuarios')
            .doc(choferId)
            .update({'municipioAsignado': municipio});
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Tab RECINTOS: catÃ¡logo numerado por municipio/provincia + selector en mapa
// ---------------------------------------------------------------------------

class _RecintosTab extends ConsumerWidget {
  const _RecintosTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final recintos = FirebaseFirestore.instance.collection('recintos_electorales').orderBy('codigo');
    final config = ref.watch(configSistemaProvider).value ?? const <String, dynamic>{};
    final cdlLat = (config['cdlLat'] as num?)?.toDouble();
    final cdlLng = (config['cdlLng'] as num?)?.toDouble();

    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _abrirDialogoRecinto(context),
        icon: const Icon(Icons.add_location_alt_outlined),
        label: const Text('Nuevo recinto'),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
        children: [
          // --- UbicaciÃ³n del CDL (cambia por proceso electoral) ---
          Tarjeta3D(
            padding: const EdgeInsets.all(14),
            gradiente: LinearGradient(colors: [
              AppColors.oro.withValues(alpha: 0.12),
              Colors.white,
            ]),
            child: Column(
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        gradient: AppColors.gradientePrimario,
                        shape: BoxShape.circle,
                        boxShadow: AppColors.sombra3D(blur: 8, offset: const Offset(0, 3)),
                      ),
                      child: const Icon(Icons.warehouse_rounded, color: AppColors.oro, size: 22),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'UbicaciÃ³n del CDL',
                            style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5),
                          ),
                          Text(
                            cdlLat != null && cdlLng != null
                                ? 'Lat ${cdlLat.toStringAsFixed(5)} Â· Lng ${cdlLng.toStringAsFixed(5)}'
                                : 'Sin configurar. Se marca en el mapa de monitoreo.',
                            style: TextStyle(
                              fontSize: 11.5,
                              color: cdlLat != null ? AppColors.primario : Colors.grey.shade600,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (cdlLat != null)
                      IconButton(
                        tooltip: 'Quitar ubicaciÃ³n del CDL',
                        icon: const Icon(Icons.delete_outline, size: 19, color: AppColors.alerta),
                        onPressed: () async {
                          await FirebaseFirestore.instance.collection('config').doc('sistema').update({
                            'cdlLat': FieldValue.delete(),
                            'cdlLng': FieldValue.delete(),
                          });
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final resultado = await Navigator.push<LatLng>(
                        context,
                        MaterialPageRoute(
                          builder: (_) => MapaSelectorScreen(
                            inicial: cdlLat != null && cdlLng != null ? LatLng(cdlLat, cdlLng) : null,
                          ),
                        ),
                      );
                      if (resultado != null) {
                        await FirebaseFirestore.instance.collection('config').doc('sistema').set({
                          'cdlLat': resultado.latitude,
                          'cdlLng': resultado.longitude,
                        }, SetOptions(merge: true));
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('UbicaciÃ³n del CDL establecida. Ya aparece en el mapa de monitoreo.'),
                              backgroundColor: AppColors.enRuta,
                            ),
                          );
                        }
                      }
                    },
                    icon: const Icon(Icons.map_outlined, size: 18),
                    label: Text(
                      cdlLat != null ? 'Cambiar ubicaciÃ³n en el mapa' : 'Establecer en el mapa',
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),

          // --- CatÃ¡logo de recintos numerados ---
          StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: recintos.snapshots(),
            builder: (context, snapshot) {
              if (!snapshot.hasData) {
                return const Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: CircularProgressIndicator(),
                  ),
                );
              }
              final docs = snapshot.data!.docs;
              if (docs.isEmpty) {
                return const _EstadoVacio(
                  icono: Icons.location_city_outlined,
                  mensaje: 'AÃºn no hay recintos en el catÃ¡logo.\nAgregue el primero con el botÃ³n inferior.',
                );
              }
              return Column(
                children: docs.asMap().entries.map((e) {
                  final i = e.key;
                  final doc = e.value;
                  final data = doc.data();
                  final codigo = (data['codigo'] as num?)?.toInt();
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: EntradaAnimada(
                      orden: i % 8,
                      child: Tarjeta3D(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        child: Row(
                          children: [
                            BadgeNumero(numero: codigo ?? 0, tamano: 32),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    data['nombre'] as String? ?? 'â€”',
                                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
                                  ),
                                  Text(
                                    '${data['municipio'] ?? ''} Â· Prov. ${data['provincia'] ?? '-'}',
                                    style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
                                  ),
                                ],
                              ),
                            ),
                            IconButton(
                              icon: const Icon(Icons.edit_outlined, size: 19),
                              onPressed: () => _abrirDialogoRecinto(context, docId: doc.id, datos: data),
                            ),
                            IconButton(
                              icon: const Icon(Icons.delete_outline, size: 19, color: AppColors.alerta),
                              onPressed: () => _confirmarEliminar(context, doc.id, data['nombre'] as String? ?? ''),
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                }).toList(),
              );
            },
          ),
        ],
      ),
    );
  }

  Future<void> _confirmarEliminar(BuildContext context, String docId, String nombre) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Eliminar recinto'),
        content: Text('Â¿Eliminar "$nombre" del catÃ¡logo?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancelar')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.alerta),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Eliminar'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await FirebaseFirestore.instance.collection('recintos_electorales').doc(docId).delete();
    }
  }

  Future<void> _abrirDialogoRecinto(
    BuildContext context, {
    String? docId,
    Map<String, dynamic>? datos,
  }) {
    final ancho = MediaQuery.of(context).size.width;
    final codigoCtrl = TextEditingController(
      text: datos?['codigo'] != null ? '${(datos!['codigo'] as num).toInt()}' : '',
    );
    final nombreCtrl = TextEditingController(text: datos?['nombre'] as String? ?? '');
    final provinciaCtrl = TextEditingController(text: datos?['provincia'] as String? ?? '');
    String? municipio = datos?['municipio'] as String?;
    LatLng? ubicacion = (datos?['lat'] != null && datos?['lng'] != null)
        ? LatLng((datos!['lat'] as num).toDouble(), (datos['lng'] as num).toDouble())
        : null;

    return showDialog(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  gradient: AppColors.gradientePrimario,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(Icons.location_on, color: Colors.white, size: 20),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(docId == null ? 'Nuevo recinto' : 'Editar recinto',
                    style: const TextStyle(fontSize: 17)),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: SizedBox(
              width: ancho * 0.9 > 420 ? 420 : ancho * 0.9 - 60,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: codigoCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'NÂº de recinto (numeraciÃ³n consecutiva)',
                      prefixIcon: Icon(Icons.tag),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: nombreCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Nombre del recinto',
                      prefixIcon: Icon(Icons.school_outlined),
                    ),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    value: municipio,
                    decoration: const InputDecoration(
                      labelText: 'Municipio',
                      prefixIcon: Icon(Icons.location_city_outlined),
                    ),
                    items: kMunicipiosCochabamba
                        .map((m) => DropdownMenuItem(value: m, child: Text(m, overflow: TextOverflow.ellipsis)))
                        .toList(),
                    onChanged: (v) => setState(() => municipio = v),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: provinciaCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Provincia',
                      hintText: 'Ej: Cercado',
                      prefixIcon: Icon(Icons.map_outlined),
                    ),
                  ),
                  const SizedBox(height: 14),
                  // --- Selector de ubicaciÃ³n en el mapa ---
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.fondo,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: Colors.grey.shade300),
                    ),
                    child: Column(
                      children: [
                        Icon(
                          ubicacion == null ? Icons.pin_drop_outlined : Icons.location_on_rounded,
                          color: ubicacion == null ? Colors.grey : AppColors.alerta,
                          size: 30,
                        ),
                        const SizedBox(height: 6),
                        Text(
                          ubicacion == null
                              ? 'Seleccione la ubicaciÃ³n en el mapa'
                              : 'Lat ${ubicacion!.latitude.toStringAsFixed(5)} Â· Lng ${ubicacion!.longitude.toStringAsFixed(5)}',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: ubicacion == null ? Colors.grey.shade600 : AppColors.primario,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: () async {
                                  final resultado = await Navigator.push<LatLng>(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => MapaSelectorScreen(inicial: ubicacion),
                                    ),
                                  );
                                  if (resultado != null) setState(() => ubicacion = resultado);
                                },
                                icon: const Icon(Icons.map_outlined, size: 17),
                                label: const Text('Elegir en mapa', style: TextStyle(fontSize: 12.5)),
                              ),
                            ),
                            const SizedBox(width: 8),
                            IconButton(
                              tooltip: 'Usar mi ubicaciÃ³n actual',
                              icon: const Icon(Icons.my_location, color: AppColors.acento),
                              onPressed: () async {
                                try {
                                  final pos =
                                      await Geolocator.getLastKnownPosition() ?? await Geolocator.getCurrentPosition();
                                  setState(() => ubicacion = LatLng(pos.latitude, pos.longitude));
                                } catch (_) {}
                              },
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancelar')),
            BotonGradiente(
              texto: 'Guardar',
              icono: Icons.check_rounded,
              onPressed: () async {
                final nombre = nombreCtrl.text.trim();
                if (nombre.isEmpty || municipio == null) return;
                final data = <String, dynamic>{
                  'nombre': nombre,
                  'municipio': municipio,
                  'provincia': provinciaCtrl.text.trim(),
                  if (codigoCtrl.text.trim().isNotEmpty) 'codigo': int.tryParse(codigoCtrl.text.trim()),
                  if (ubicacion != null) 'lat': ubicacion!.latitude,
                  if (ubicacion != null) 'lng': ubicacion!.longitude,
                };
                final col = FirebaseFirestore.instance.collection('recintos_electorales');
                if (docId == null) {
                  await col.add(data);
                } else {
                  await col.doc(docId).update(data);
                }
                if (context.mounted) Navigator.pop(context);
              },
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Tab RUTAS: municipio â†’ provincia â†’ recintos (SIN lÃ­mite) â†’ chofer
// ---------------------------------------------------------------------------

class _RutasTab extends ConsumerStatefulWidget {
  const _RutasTab();

  @override
  ConsumerState<_RutasTab> createState() => _RutasTabState();
}

class _RutasTabState extends ConsumerState<_RutasTab> {
  String? _choferId;
  String? _choferNombre;
  String? _municipio;
  String? _provincia;
  final Set<String> _recintosSeleccionados = <String>{};
  bool _guardando = false;
  bool _limpiandoFantasmas = false;

  /// Elimina documentos fantasma de rutas (sin choferId), creados
  /// por escrituras de GPS sobre rutas ya eliminadas.
  Future<void> _limpiarRutasFantasma(List<QueryDocumentSnapshot<Map<String, dynamic>>> docs) async {
    if (_limpiandoFantasmas) return;
    final fantasmas = docs
        .where((d) => ((d.data()['choferId'] as String?) ?? '').isEmpty)
        .toList();
    if (fantasmas.isEmpty) return;
    _limpiandoFantasmas = true;
    try {
      final batch = FirebaseFirestore.instance.batch();
      for (final d in fantasmas) {
        batch.delete(d.reference);
      }
      await batch.commit();
    } catch (_) {
    } finally {
      _limpiandoFantasmas = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final choferesStream = FirebaseFirestore.instance
        .collection('usuarios')
        .where('rol', isEqualTo: 'chofer')
        .snapshots();
    final recintosStream =
        FirebaseFirestore.instance.collection('recintos_electorales').orderBy('codigo').snapshots();

    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: recintosStream,
      builder: (context, snapRecintos) {
        final todos = snapRecintos.data?.docs ?? [];

        // Provincias disponibles segÃºn el municipio seleccionado.
        final provinciasDelMunicipio = todos
            .where((d) => (d.data()['municipio'] as String? ?? '') == (_municipio ?? '\u0000'))
            .map((d) => d.data()['provincia'] as String? ?? '')
            .where((p) => p.isNotEmpty)
            .toSet()
            .toList()
          ..sort();

        // Recintos filtrados por municipio + provincia (sin lÃ­mite de cantidad).
        final filtrados = todos.where((d) {
          final data = d.data();
          final m = data['municipio'] as String? ?? '';
          final p = data['provincia'] as String? ?? '';
          if (_municipio != null && m != _municipio) return false;
          if (_provincia != null && _provincia!.isNotEmpty && p != _provincia) return false;
          return true;
        }).toList();

        return SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // --- Paso 1: chofer ---
              StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: choferesStream,
                builder: (context, snap) {
                  final docs = snap.data?.docs ?? [];
                  return DropdownButtonFormField<String>(
                    value: _choferId,
                    decoration: const InputDecoration(
                      labelText: '1. Chofer / encargado de bus',
                      prefixIcon: Icon(Icons.badge_outlined),
                    ),
                    items: docs
                        .map((d) => DropdownMenuItem(
                              value: d.id,
                              child: Text(d.data()['nombre'] as String? ?? d.id,
                                  overflow: TextOverflow.ellipsis),
                            ))
                        .toList(),
                    onChanged: (v) {
                      final doc = docs.where((d) => d.id == v).firstOrNull;
                      setState(() {
                        _choferId = v;
                        _choferNombre = doc?.data()['nombre'] as String? ?? '';
                      });
                    },
                  );
                },
              ),
              const SizedBox(height: 12),

              // --- Paso 2: municipio ---
              DropdownButtonFormField<String>(
                value: _municipio,
                decoration: const InputDecoration(
                  labelText: '2. Municipio',
                  prefixIcon: Icon(Icons.location_city_outlined),
                ),
                items: kMunicipiosCochabamba
                    .map((m) => DropdownMenuItem(value: m, child: Text(m)))
                    .toList(),
                onChanged: (v) {
                  setState(() {
                    _municipio = v;
                    _provincia = null;
                    _recintosSeleccionados.clear();
                  });
                },
              ),
              const SizedBox(height: 12),

              // --- Paso 3: provincia (segÃºn recintos del municipio) ---
              DropdownButtonFormField<String>(
                value: _provincia,
                decoration: const InputDecoration(
                  labelText: '3. Provincia (opcional, filtra los recintos)',
                  prefixIcon: Icon(Icons.map_outlined),
                ),
                items: provinciasDelMunicipio
                    .map((p) => DropdownMenuItem(value: p, child: Text(p)))
                    .toList(),
                onChanged: (v) {
                  setState(() {
                    _provincia = v;
                    _recintosSeleccionados.clear();
                  });
                },
              ),
              const SizedBox(height: 12),

              // --- Paso 4: recintos (sin lÃ­mite de cantidad) ---
              if (filtrados.isEmpty)
                Tarjeta3D(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    children: [
                      const Icon(Icons.location_disabled_outlined, size: 36, color: Colors.grey),
                      const SizedBox(height: 8),
                      Text(
                        _municipio == null
                            ? 'Seleccione el municipio para ver sus recintos.'
                            : 'No hay recintos cargados para $_municipio.\nAgrÃ©guelos en la pestaÃ±a "Recintos".',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                      ),
                    ],
                  ),
                )
              else
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            '4. Recintos a visitar (${_recintosSeleccionados.length} de ${filtrados.length} â€” sin lÃ­mite):',
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
                          ),
                        ),
                        TextButton.icon(
                          onPressed: () {
                            setState(() {
                              if (_recintosSeleccionados.length == filtrados.length) {
                                _recintosSeleccionados.clear();
                              } else {
                                _recintosSeleccionados.addAll(filtrados.map((d) => d.id));
                              }
                            });
                          },
                          icon: Icon(
                            _recintosSeleccionados.length == filtrados.length
                                ? Icons.deselect
                                : Icons.select_all,
                            size: 18,
                          ),
                          label: Text(
                            _recintosSeleccionados.length == filtrados.length
                                ? 'Quitar todos'
                                : 'Todos',
                            style: const TextStyle(fontSize: 12),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    ...filtrados.map((doc) {
                      final data = doc.data();
                      final codigo = (data['codigo'] as num?)?.toInt();
                      final seleccionado = _recintosSeleccionados.contains(doc.id);
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Tarjeta3D(
                          onTap: () {
                            setState(() {
                              if (seleccionado) {
                                _recintosSeleccionados.remove(doc.id);
                              } else {
                                _recintosSeleccionados.add(doc.id);
                              }
                            });
                          },
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          gradiente: seleccionado
                              ? LinearGradient(colors: [
                                  AppColors.acento.withValues(alpha: 0.12),
                                  Colors.white,
                                ])
                              : null,
                          child: Row(
                            children: [
                              BadgeNumero(
                                numero: codigo ?? 0,
                                color: seleccionado ? AppColors.acento : Colors.grey,
                                tamano: 28,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      data['nombre'] as String? ?? 'â€”',
                                      style: const TextStyle(
                                          fontSize: 13, fontWeight: FontWeight.w800),
                                    ),
                                    Text(
                                      'Prov. ${data['provincia'] ?? '-'}',
                                      style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                                    ),
                                  ],
                                ),
                              ),
                              AnimatedContainer(
                                duration: const Duration(milliseconds: 180),
                                width: 24,
                                height: 24,
                                decoration: BoxDecoration(
                                  gradient: seleccionado ? AppColors.gradientePrimario : null,
                                  color: seleccionado ? null : Colors.white,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: seleccionado ? Colors.transparent : Colors.grey.shade400,
                                  ),
                                ),
                                child: seleccionado
                                    ? const Icon(Icons.check, size: 16, color: Colors.white)
                                    : null,
                              ),
                            ],
                          ),
                        ),
                      );
                    }),
                  ],
                ),
              const SizedBox(height: 16),

              // --- Crear ruta ---
              SizedBox(
                width: double.infinity,
                child: BotonGradiente(
                  texto: '5. Crear ruta asignada al chofer',
                  icono: Icons.task_alt,
                  cargando: _guardando,
                  onPressed: (_choferId == null || _recintosSeleccionados.isEmpty) ? null : _crearRuta,
                ),
              ),
              const SizedBox(height: 22),

              // --- Rutas activas: ver y eliminar ---
              const Text(
                'Rutas activas (puedes eliminarlas):',
                style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14),
              ),
              const SizedBox(height: 8),
              StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: FirebaseFirestore.instance
                    .collection('rutas')
                    .where('estado', whereNotIn: ['finalizada']).snapshots(),
                builder: (context, snapRutas) {
                  final rutas = snapRutas.data?.docs ?? [];
                  // Limpieza silenciosa de documentos fantasma (sin choferId).
                  _limpiarRutasFantasma(rutas);
                  if (rutas.isEmpty) {
                    return Text(
                      'No hay rutas activas en este momento.',
                      style: TextStyle(fontSize: 12.5, color: Colors.grey.shade600),
                    );
                  }
                  return Column(
                    children: rutas.map((doc) {
                      final data = doc.data();
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Tarjeta3D(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          child: Row(
                            children: [
                              const Icon(Icons.route_rounded, size: 20, color: AppColors.acento),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      data['choferNombre'] as String? ?? 'â€”',
                                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                                    ),
                                    Text(
                                      '${data['municipio'] ?? ''} Â· '
                                      '${(data['recintos'] as List?)?.length ?? 0} recintos Â· '
                                      'Estado: ${data['estado'] ?? 'â€”'}',
                                      style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                tooltip: 'Eliminar ruta',
                                icon: const Icon(Icons.delete_outline, size: 19, color: AppColors.alerta),
                                onPressed: () => _eliminarRuta(
                                  context,
                                  doc.id,
                                  data['choferNombre'] as String? ?? '',
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }).toList(),
                  );
                },
              ),
            ],
          ),
        );
      },
    );
  }

  Future<void> _eliminarRuta(BuildContext context, String rutaId, String choferNombre) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Eliminar ruta'),
        content: Text(
          'Se eliminarÃ¡ la ruta de "$choferNombre" junto con todo su registro GPS. '
          'El chofer volverÃ¡ a la pantalla de espera.',
          style: const TextStyle(fontSize: 13.5, height: 1.4),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancelar')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.alerta),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Eliminar'),
          ),
        ],
      ),
    );
    if (ok != true) return;

    final fs = FirebaseFirestore.instance;
    final rutaRef = fs.collection('rutas').doc(rutaId);
    while (true) {
      final pts = await rutaRef.collection('puntos_gps').limit(400).get();
      if (pts.docs.isEmpty) break;
      final batch = fs.batch();
      for (final d in pts.docs) {
        batch.delete(d.reference);
      }
      await batch.commit();
    }
    await rutaRef.delete();

    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Ruta de "$choferNombre" eliminada.'), backgroundColor: AppColors.enRuta),
      );
    }
  }

  Future<void> _crearRuta() async {
    setState(() => _guardando = true);
    try {
      final firestore = FirebaseFirestore.instance;
      final recintosDocs = await firestore
          .collection('recintos_electorales')
          .where(FieldPath.documentId, whereIn: _recintosSeleccionados.toList())
          .get();

      final recintos = recintosDocs.docs.map((d) {
        final data = d.data();
        return RecintoParada(
          recintoId: d.id,
          nombre: data['nombre'] as String? ?? '',
          lat: (data['lat'] as num?)?.toDouble() ?? 0,
          lng: (data['lng'] as num?)?.toDouble() ?? 0,
        );
      }).toList()
        ..sort((a, b) => a.recintoId.compareTo(b.recintoId));

      final ruta = RutaModel(
        id: '',
        choferId: _choferId!,
        choferNombre: _choferNombre ?? '',
        municipio: _municipio ?? '',
        tipo: TipoRuta.ida,
        estado: EstadoRuta.asignada,
        recintos: recintos,
        creadaEn: DateTime.now(),
      );

      await ref.read(rutaRepositoryProvider).crearRuta(ruta);

      if (mounted) {
        setState(() => _recintosSeleccionados.clear());
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Ruta creada para $_choferNombre con ${recintos.length} recintos.'),
            backgroundColor: AppColors.enRuta,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al crear la ruta: $e'),
            backgroundColor: AppColors.alerta,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }
}

/// Estado vacÃ­o reutilizable.
class _EstadoVacio extends StatelessWidget {
  final IconData icono;
  final String mensaje;
  const _EstadoVacio({required this.icono, required this.mensaje});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icono, size: 52, color: Colors.grey.shade400),
          const SizedBox(height: 12),
          Text(
            mensaje,
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.grey.shade600, fontSize: 13, height: 1.5),
          ),
        ],
      ),
    );
  }
}
