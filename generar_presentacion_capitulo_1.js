const pptxgen = require('C:\\Users\\braya\\AppData\\Local\\Temp\\opencode\\pptxgenjs\\node_modules\\pptxgenjs');

const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'Brayan Terceros Coca';
pptx.subject = 'Capítulo I - Sistema de Monitoreo y Rutas Electorales';
pptx.title = 'SMRE - Capítulo I';
pptx.company = 'Universidad Privada Franz Tamayo';
pptx.lang = 'es-BO';
pptx.theme = {
  headFontFace: 'Aptos Display',
  bodyFontFace: 'Aptos',
  lang: 'es-BO',
};
pptx.defineLayout({ name: 'SMRE_WIDE', width: 13.333, height: 7.5 });
pptx.layout = 'SMRE_WIDE';
pptx.defineSlideMaster({
  title: 'SMRE_MASTER',
  background: { color: 'F4F6FB' },
  objects: [
    { rect: { x: 0, y: 0, w: 13.333, h: 0.12, fill: { color: 'D4A017' }, line: { color: 'D4A017' } } },
    { line: { x: 0.55, y: 7.05, w: 12.25, h: 0, line: { color: 'D7DFEC', width: 0.8 } } },
    { text: { text: 'SMRE  |  Capítulo I', options: { x: 0.58, y: 7.12, w: 2.4, h: 0.18, fontFace: 'Aptos', fontSize: 7.5, color: '6D7890', margin: 0, breakLine: false } } },
    { text: { text: 'TED Cochabamba · 2026', options: { x: 10.45, y: 7.12, w: 2.3, h: 0.18, fontFace: 'Aptos', fontSize: 7.5, color: '6D7890', margin: 0, align: 'right', breakLine: false } } },
  ],
  slideNumber: { x: 12.82, y: 7.1, color: '6D7890', fontFace: 'Aptos', fontSize: 7.5 },
});

const C = {
  navy: '1F3864',
  navyDark: '142343',
  blue: '2E75B6',
  blueLight: '5FA1E0',
  green: '27AE60',
  red: 'C0392B',
  amber: 'E1A100',
  gold: 'D4A017',
  ink: '17233F',
  muted: '667085',
  line: 'D7DFEC',
  bg: 'F4F6FB',
  white: 'FFFFFF',
  paleBlue: 'EAF0FA',
  paleGreen: 'EAF7EF',
  paleAmber: 'FFF7DF',
  paleRed: 'FCECEA',
  purple: '7654A6',
};

const W = 13.333;
const H = 7.5;
const logoPath = 'F:\\proyecto dra grado\\Logo_UNIFRANZ.png';

function addText(slide, text, x, y, w, h, opts = {}) {
  slide.addText(text, {
    x, y, w, h,
    margin: opts.margin === undefined ? 0 : opts.margin,
    fontFace: opts.fontFace || 'Aptos',
    fontSize: opts.fontSize || 16,
    color: opts.color || C.ink,
    bold: opts.bold || false,
    breakLine: false,
    fit: 'shrink',
    valign: opts.valign || 'mid',
    align: opts.align || 'left',
    italic: opts.italic || false,
    paraSpaceAfterPt: opts.paraSpaceAfterPt || 0,
    bullet: opts.bullet,
    charSpacing: opts.charSpacing,
  });
}

function addTitle(slide, kicker, title, subtitle = '') {
  addText(slide, kicker.toUpperCase(), 0.62, 0.43, 4.8, 0.25, { fontSize: 9, color: C.blue, bold: true, charSpacing: 1.8 });
  addText(slide, title, 0.62, 0.72, 11.8, 0.58, { fontSize: 28, color: C.navy, bold: true });
  if (subtitle) addText(slide, subtitle, 0.64, 1.36, 11.4, 0.34, { fontSize: 11.5, color: C.muted });
}

function addPill(slide, text, x, y, w, color, fill = C.white) {
  slide.addShape(pptx.ShapeType.roundRect, { x, y, w, h: 0.34, rectRadius: 0.08, fill: { color: fill }, line: { color, width: 1.1 } });
  addText(slide, text, x + 0.08, y + 0.02, w - 0.16, 0.25, { fontSize: 9, color, bold: true, align: 'center' });
}

function addCard(slide, x, y, w, h, opts = {}) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x, y, w, h,
    rectRadius: opts.radius || 0.12,
    fill: { color: opts.fill || C.white, transparency: opts.transparency || 0 },
    line: { color: opts.line || C.line, width: opts.lineWidth || 0.8 },
    shadow: opts.shadow === false ? undefined : { type: 'outer', color: '9AA8C0', blur: 2, angle: 45, distance: 1, opacity: 0.16 },
  });
}

function addIconCircle(slide, icon, x, y, size, color, fill = C.white) {
  slide.addShape(pptx.ShapeType.ellipse, { x, y, w: size, h: size, fill: { color: fill }, line: { color, width: 1.2 } });
  addText(slide, icon, x, y + 0.01, size, size - 0.02, { fontSize: size * 22, color, bold: true, align: 'center' });
}

function addBulletList(slide, items, x, y, w, h, opts = {}) {
  const fontSize = opts.fontSize || 15;
  const gap = opts.gap || 0.56;
  items.forEach((item, i) => {
    const yy = y + i * gap;
    const color = item.color || opts.color || C.ink;
    slide.addShape(pptx.ShapeType.ellipse, { x, y: yy + 0.12, w: 0.12, h: 0.12, fill: { color }, line: { color } });
    addText(slide, item.text || item, x + 0.25, yy, w - 0.25, 0.43, { fontSize, color, bold: item.bold || false, valign: 'top' });
  });
}

function addNotes(slide, lines) {
  if (typeof slide.addNotes === 'function') slide.addNotes(lines.join('\n'));
}

// 1. Portada
{
  const slide = pptx.addSlide();
  slide.background = { color: C.navyDark };
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: H, fill: { color: C.navyDark }, line: { color: C.navyDark } });
  slide.addShape(pptx.ShapeType.arc, { x: 8.0, y: -1.3, w: 6.8, h: 6.8, adjustPoint: 0.25, line: { color: C.blue, transparency: 48, width: 2 }, rotate: 12 });
  slide.addShape(pptx.ShapeType.arc, { x: 8.7, y: 2.9, w: 5.8, h: 5.8, line: { color: C.gold, transparency: 28, width: 2 }, rotate: 195 });
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.16, h: H, fill: { color: C.gold }, line: { color: C.gold } });
  slide.addImage({ path: logoPath, x: 0.8, y: 0.72, w: 1.15, h: 1.15, transparency: 0 });
  addText(slide, 'UNIVERSIDAD PRIVADA FRANZ TAMAYO', 2.15, 0.82, 7.2, 0.28, { fontSize: 11, color: 'D5E4FA', bold: true, charSpacing: 1.2 });
  addText(slide, 'FACULTAD DE INGENIERÍA', 2.15, 1.14, 5.2, 0.24, { fontSize: 9.5, color: 'AFC4E2', charSpacing: 1.4 });
  addText(slide, 'CAPÍTULO I', 0.82, 2.25, 4.0, 0.38, { fontSize: 14, color: C.gold, bold: true, charSpacing: 2.2 });
  addText(slide, 'Sistema de Monitoreo\ny Rutas Electorales', 0.8, 2.72, 7.2, 1.35, { fontSize: 31, color: C.white, bold: true, valign: 'top' });
  addText(slide, 'Diagnóstico del problema, objetivos y alcance de la solución', 0.84, 4.32, 6.7, 0.38, { fontSize: 14, color: 'D5E4FA' });
  slide.addShape(pptx.ShapeType.line, { x: 0.84, y: 5.05, w: 2.2, h: 0, line: { color: C.gold, width: 2.5 } });
  addText(slide, 'BRAYAN TERCEROS COCA', 0.84, 5.28, 4.4, 0.3, { fontSize: 12, color: C.white, bold: true, charSpacing: 1.1 });
  addText(slide, 'Ingeniería de Sistemas · Noveno semestre', 0.84, 5.65, 4.8, 0.25, { fontSize: 10.5, color: 'AFC4E2' });
  addText(slide, 'Cochabamba · Bolivia · 2026', 0.84, 6.55, 4.8, 0.25, { fontSize: 10, color: 'AFC4E2' });
  addNotes(slide, [
    'Buenos días. Mi nombre es Brayan Terceros Coca.',
    'En este capítulo presento el contexto del problema que motiva el SMRE, sus objetivos, justificación, alcances y límites.',
    'La propuesta se enfoca en el traslado de maletas electorales entre el CDL y los recintos del departamento de Cochabamba.',
  ]);
}

// 2. Recorrido de la exposición
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, 'Capítulo I · Antecedentes', '¿Qué vamos a explicar?', 'El capítulo responde tres preguntas: dónde ocurre el problema, qué se propone y hasta dónde llega la solución.');
  const steps = [
    ['01', 'Contexto', 'TED, CDL, vehículos y recintos'],
    ['02', 'Problema', 'Pérdida de señal y trazabilidad'],
    ['03', 'Objetivos', 'Qué busca resolver el SMRE'],
    ['04', 'Justificación', 'Por qué la solución es necesaria'],
    ['05', 'Alcance', 'Qué incluye y qué queda fuera'],
  ];
  steps.forEach((s, i) => {
    const x = 0.75 + i * 2.48;
    addCard(slide, x, 2.25, 2.05, 2.25, { fill: i === 1 ? C.paleRed : C.white, line: i === 1 ? C.red : C.line });
    addText(slide, s[0], x + 0.17, 2.48, 0.65, 0.3, { fontSize: 12, color: i === 1 ? C.red : C.blue, bold: true });
    slide.addShape(pptx.ShapeType.line, { x: x + 0.17, y: 2.94, w: 1.45, h: 0, line: { color: i === 1 ? C.red : C.gold, width: 1.5 } });
    addText(slide, s[1], x + 0.17, 3.15, 1.7, 0.35, { fontSize: 18, color: C.navy, bold: true });
    addText(slide, s[2], x + 0.17, 3.68, 1.65, 0.55, { fontSize: 11, color: C.muted, valign: 'top' });
    if (i < steps.length - 1) {
      addText(slide, '›', x + 2.10, 3.15, 0.35, 0.35, { fontSize: 23, color: C.gold, bold: true, align: 'center' });
    }
  });
  addCard(slide, 1.45, 5.25, 10.45, 0.72, { fill: C.navy, line: C.navy, shadow: false });
  addText(slide, 'Idea central: asegurar visibilidad y trazabilidad aun cuando la conectividad sea irregular.', 1.7, 5.46, 9.95, 0.25, { fontSize: 15, color: C.white, bold: true, align: 'center' });
  addNotes(slide, [
    'El Capítulo I presenta la lógica del proyecto de manera progresiva.',
    'Primero describo el proceso, luego evidencio el problema, planteo la pregunta de investigación y finalmente delimito la propuesta.',
  ]);
}

// 3. Objeto de estudio
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.1 · Objeto de estudio', '¿Dónde se presenta el problema?', 'El objeto de estudio es el proceso de traslado y monitoreo de las maletas electorales.');
  addCard(slide, 0.75, 2.03, 5.65, 3.9, { fill: C.white });
  addText(slide, 'Actores del proceso', 1.08, 2.38, 4.5, 0.32, { fontSize: 18, color: C.navy, bold: true });
  const actors = [
    ['TED Cochabamba', 'Organiza y administra el proceso electoral.'],
    ['CDL', 'Arma, registra y despacha las maletas.'],
    ['Chofer / bus', 'Transporta el material por la ruta asignada.'],
    ['Recintos electorales', 'Reciben y devuelven las maletas durante la jornada.'],
  ];
  actors.forEach((a, i) => {
    const y = 2.94 + i * 0.67;
    addIconCircle(slide, ['T', 'C', 'B', 'R'][i], 1.08, y, 0.42, [C.blue, C.gold, C.green, C.purple][i], C.white);
    addText(slide, a[0], 1.7, y - 0.01, 3.9, 0.23, { fontSize: 12.5, color: C.ink, bold: true });
    addText(slide, a[1], 1.7, y + 0.25, 3.95, 0.27, { fontSize: 10.5, color: C.muted });
  });
  addCard(slide, 6.8, 2.03, 5.75, 3.9, { fill: C.paleBlue, line: 'C9D9EF' });
  addText(slide, 'Flujo operativo', 7.14, 2.38, 4.5, 0.32, { fontSize: 18, color: C.navy, bold: true });
  const flow = [
    ['01', 'Armado y despacho', 'CDL'],
    ['02', 'Carga al vehículo', 'Bus asignado'],
    ['03', 'Entrega y recojo', 'Recinto electoral'],
    ['04', 'Retorno verificado', 'CDL'],
  ];
  flow.forEach((f, i) => {
    const y = 2.96 + i * 0.66;
    addPill(slide, f[0], 7.15, y, 0.45, C.blue, C.white);
    addText(slide, f[1], 7.85, y - 0.01, 3.6, 0.23, { fontSize: 12.5, color: C.ink, bold: true });
    addText(slide, f[2], 7.85, y + 0.25, 3.6, 0.23, { fontSize: 10.5, color: C.muted });
    if (i < flow.length - 1) slide.addShape(pptx.ShapeType.line, { x: 7.36, y: y + 0.36, w: 0, h: 0.28, line: { color: C.blueLight, width: 1.2, beginArrowType: 'none', endArrowType: 'triangle' } });
  });
  addNotes(slide, [
    'El objeto de estudio no es la elección en sí, sino la logística del material electoral.',
    'El CDL despacha las maletas, los vehículos recorren uno o varios recintos y luego realizan el retorno.',
    'La cantidad de recintos puede variar por municipio; por eso el sistema debe ser flexible.',
  ]);
}

// 4. Situación actual
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.1 · Situación actual', 'Un recorrido crítico con información fragmentada', 'En procesos anteriores, el seguimiento dependía de la conectividad y de controles manuales.');
  addCard(slide, 0.78, 2.0, 11.8, 1.05, { fill: C.navy, line: C.navy, shadow: false });
  const timeline = [
    ['CDL', 'Despacho'],
    ['Ruta', 'Traslado'],
    ['Recinto', 'Entrega'],
    ['Jornada', 'Uso'],
    ['Recinto', 'Recojo'],
    ['CDL', 'Retorno'],
  ];
  timeline.forEach((t, i) => {
    const x = 1.08 + i * 2.02;
    addIconCircle(slide, `${i + 1}`, x, 2.26, 0.42, C.gold, C.white);
    addText(slide, t[0], x + 0.56, 2.2, 1.0, 0.23, { fontSize: 12, color: C.white, bold: true });
    addText(slide, t[1], x + 0.56, 2.47, 1.0, 0.2, { fontSize: 10, color: 'C7D8EF' });
    if (i < timeline.length - 1) slide.addShape(pptx.ShapeType.line, { x: x + 1.35, y: 2.47, w: 0.55, h: 0, line: { color: '7697C1', width: 1.3, endArrowType: 'triangle' } });
  });
  const issues = [
    ['Pérdida de visibilidad', 'Cuando la cobertura móvil se interrumpe, el monitorizador deja de ver el recorrido.', C.red, C.paleRed, '◌'],
    ['Control manual', 'La verificación de maletas y movimientos no siempre queda asociada a hora y ubicación.', C.amber, C.paleAmber, '✓'],
    ['Respuesta tardía', 'Sin datos confiables es difícil distinguir una parada, un desvío o una emergencia.', C.purple, 'F2EDFA', '!'],
  ];
  issues.forEach((it, i) => {
    const x = 0.78 + i * 4.02;
    addCard(slide, x, 3.65, 3.65, 2.15, { fill: it[3], line: it[2] });
    addIconCircle(slide, it[4], x + 0.25, 3.94, 0.48, it[2], C.white);
    addText(slide, it[0], x + 0.9, 3.96, 2.35, 0.3, { fontSize: 15, color: C.navy, bold: true });
    addText(slide, it[1], x + 0.28, 4.62, 3.05, 0.74, { fontSize: 11.5, color: C.ink, valign: 'top' });
  });
  addNotes(slide, [
    'La situación actual presenta una cadena logística definida, pero con información fragmentada.',
    'El problema aparece especialmente cuando hay pérdida de cobertura: se pierde visibilidad del vehículo y no existe un respaldo completo del recorrido.',
    'También falta una trazabilidad única de cada maleta: quién la lleva, cuándo se entrega y cuándo retorna.',
  ]);
}

// 5. Planteamiento del problema
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.2 · Planteamiento del problema', '¿Qué está fallando?', 'El problema central combina conectividad irregular, monitoreo insuficiente y trazabilidad incompleta.');
  addCard(slide, 0.8, 2.03, 7.25, 3.95, { fill: C.white });
  addText(slide, 'Problema central', 1.18, 2.42, 3.4, 0.3, { fontSize: 18, color: C.red, bold: true });
  addText(slide, 'Pérdida de señal y monitoreo deficiente del traslado de maletas electorales.', 1.18, 2.95, 6.1, 0.85, { fontSize: 25, color: C.navy, bold: true, valign: 'top' });
  slide.addShape(pptx.ShapeType.line, { x: 1.18, y: 4.15, w: 5.8, h: 0, line: { color: C.gold, width: 2.2 } });
  addText(slide, 'Consecuencia', 1.18, 4.48, 2.0, 0.25, { fontSize: 11, color: C.muted, bold: true, charSpacing: 1.1 });
  addText(slide, 'El TED pierde capacidad para saber si el vehículo continúa en ruta, se detuvo o se desvió.', 1.18, 4.82, 5.95, 0.53, { fontSize: 15, color: C.ink, valign: 'top' });
  addCard(slide, 8.45, 2.03, 4.05, 3.95, { fill: C.paleRed, line: 'E7B7B1' });
  addText(slide, 'Evidencias observadas', 8.84, 2.42, 3.1, 0.28, { fontSize: 17, color: C.navy, bold: true });
  addBulletList(slide, [
    { text: 'GPS sin respaldo cuando no hay internet.', color: C.red },
    { text: 'Caídas o interrupciones del monitoreo.', color: C.red },
    { text: 'Desvíos y demoras difíciles de detectar.', color: C.red },
    { text: 'Maletas sin historial digital completo.', color: C.red },
  ], 8.86, 3.0, 3.05, 2.2, { fontSize: 13, gap: 0.63 });
  addNotes(slide, [
    'El problema no se reduce a que a veces no haya internet.',
    'La consecuencia principal es la pérdida de información operativa: no se puede comprobar con precisión qué ocurrió durante un tramo del traslado.',
    'Esto afecta la reacción ante incidentes y la confianza en el proceso logístico.',
  ]);
}

// 6. Formulación
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.2.2 · Formulación del problema', 'La pregunta que guía el proyecto', 'La formulación integra monitoreo, operación offline, trazabilidad e inteligencia aplicada.');
  addCard(slide, 0.9, 2.15, 11.55, 3.1, { fill: C.navy, line: C.navy, shadow: true });
  addText(slide, '¿De qué manera se puede diseñar un sistema de monitoreo móvil y web,', 1.35, 2.63, 10.65, 0.42, { fontSize: 21, color: C.white, bold: true, align: 'center' });
  addText(slide, 'con registro de ubicación continuo en línea y fuera de línea,', 1.35, 3.18, 10.65, 0.36, { fontSize: 19, color: 'D5E4FA', align: 'center' });
  addText(slide, 'trazabilidad de maletas electorales y apoyo de inteligencia artificial,', 1.35, 3.66, 10.65, 0.36, { fontSize: 19, color: 'D5E4FA', align: 'center' });
  addText(slide, 'que permita supervisar de forma confiable el traslado entre el CDL y los recintos?', 1.35, 4.14, 10.65, 0.48, { fontSize: 19, color: C.gold, bold: true, align: 'center' });
  const tags = [
    ['Monitoreo', C.blue, C.paleBlue],
    ['Offline-first', C.green, C.paleGreen],
    ['Trazabilidad', C.amber, C.paleAmber],
    ['IA aplicada', C.purple, 'F2EDFA'],
  ];
  tags.forEach((t, i) => addPill(slide, t[0], 2.05 + i * 2.4, 5.75, 1.95, t[1], t[2]));
  addNotes(slide, [
    'Esta pregunta convierte el diagnóstico en una propuesta tecnológica concreta.',
    'No se busca solamente visualizar un mapa: se busca garantizar continuidad de datos, conocer el estado de cada maleta y apoyar la toma de decisiones.',
  ]);
}

// 7. Ishikawa
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.2.3 · Diagrama de Ishikawa', 'Las causas del problema son sistémicas', 'Se agrupan en tecnología, método, personal y entorno/infraestructura.');
  const spineY = 4.05;
  slide.addShape(pptx.ShapeType.line, { x: 1.0, y: spineY, w: 11.05, h: 0, line: { color: C.navy, width: 2.5, endArrowType: 'triangle' } });
  addCard(slide, 10.35, 3.48, 2.12, 1.15, { fill: C.paleRed, line: C.red });
  addText(slide, 'EFECTO', 10.55, 3.62, 1.7, 0.18, { fontSize: 9, color: C.red, bold: true, align: 'center', charSpacing: 1.3 });
  addText(slide, 'Monitoreo deficiente\ny pérdida de señal', 10.55, 3.87, 1.7, 0.52, { fontSize: 13, color: C.navy, bold: true, align: 'center' });
  const bones = [
    { x: 3.0, top: true, label: 'TECNOLOGÍA', color: C.blue, fill: C.paleBlue, causes: ['Cobertura móvil irregular', 'GPS impreciso en zonas rurales', 'Sin aplicación dedicada'] },
    { x: 5.3, top: false, label: 'MÉTODO', color: C.amber, fill: C.paleAmber, causes: ['Sin protocolo de rutas', 'Verificación manual', 'Sin puntos de control'] },
    { x: 7.55, top: true, label: 'PERSONAL', color: C.green, fill: C.paleGreen, causes: ['Rotación de personal', 'Choferes sin capacitación', 'Monitorizadores sin datos'] },
    { x: 9.05, top: false, label: 'ENTORNO', color: C.purple, fill: 'F2EDFA', causes: ['Zonas sin cobertura', 'Caminos en mal estado', 'Clima adverso'] },
  ];
  bones.forEach((b) => {
    const yEnd = b.top ? 2.03 : 6.04;
    slide.addShape(pptx.ShapeType.line, { x: b.x, y: spineY, w: b.top ? -0.78 : -0.6, h: b.top ? -2.0 : 2.0, line: { color: b.color, width: 1.6 } });
    const bx = b.x - 1.28;
    const by = b.top ? 1.38 : 6.12;
    addPill(slide, b.label, bx, by, 1.6, b.color, b.fill);
    b.causes.forEach((cause, i) => {
      const cy = b.top ? 1.84 + i * 0.45 : 5.56 - i * 0.45;
      slide.addShape(pptx.ShapeType.line, { x: b.x - 0.7, y: cy + 0.15, w: 0.64, h: 0, line: { color: b.color, transparency: 20, width: 0.8 } });
      addText(slide, cause, b.x - 1.62, cy, 1.5, 0.27, { fontSize: 8.4, color: C.ink, align: 'right' });
    });
  });
  addNotes(slide, [
    'El diagrama de Ishikawa muestra que el problema tiene varias causas relacionadas.',
    'En tecnología aparecen la cobertura irregular y la precisión del GPS; en método, la ausencia de un protocolo digital; en personal, la capacitación y la rotación; y en entorno, la geografía y el estado de los caminos.',
    'Por ello la solución debe combinar aplicación móvil, almacenamiento local, reglas operativas y monitoreo web.',
  ]);
}

// 8. Objetivo general
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.3.1 · Objetivo general', 'Una solución integral de monitoreo', 'El objetivo une la operación de campo con la supervisión institucional.');
  addCard(slide, 0.85, 2.1, 11.65, 2.3, { fill: C.paleBlue, line: 'C4D7EE' });
  addText(slide, 'Implementar el Sistema de Monitoreo y Rutas Electorales (SMRE),', 1.28, 2.55, 10.8, 0.4, { fontSize: 22, color: C.navy, bold: true, align: 'center' });
  addText(slide, 'una aplicación móvil y un panel web que permitan monitorear en tiempo real y de forma continua en escenarios sin conexión', 1.35, 3.12, 10.65, 0.34, { fontSize: 16, color: C.ink, align: 'center' });
  addText(slide, 'el traslado de maletas electorales entre el CDL y los recintos, incorporando IA para detectar anomalías.', 1.35, 3.58, 10.65, 0.38, { fontSize: 16, color: C.blue, bold: true, align: 'center' });
  const outcomes = [
    ['Continuidad', 'Datos aun sin internet', C.blue, C.paleBlue],
    ['Trazabilidad', 'Maleta, responsable y momento', C.green, C.paleGreen],
    ['Supervisión', 'Mapa y alertas institucionales', C.amber, C.paleAmber],
  ];
  outcomes.forEach((o, i) => {
    const x = 1.15 + i * 4.0;
    addCard(slide, x, 5.02, 3.35, 1.05, { fill: o[3], line: o[2], shadow: false });
    addText(slide, o[0], x + 0.18, 5.22, 1.1, 0.24, { fontSize: 13, color: o[2], bold: true });
    addText(slide, o[1], x + 0.18, 5.56, 2.85, 0.22, { fontSize: 10.5, color: C.ink });
  });
  addNotes(slide, [
    'El objetivo general no plantea una herramienta aislada.',
    'Propone dos interfaces conectadas: una aplicación móvil para el trabajo operativo y un panel web para la supervisión.',
    'El elemento diferenciador es que el monitoreo continúa aun en zonas sin conectividad, mientras los datos quedan preparados para sincronizarse después.',
  ]);
}

// 9. Objetivos específicos
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.3.2 · Objetivos específicos', 'Del diagnóstico a la operación', 'Cada objetivo responde a una causa identificada y contribuye al objetivo general.');
  const objectives = [
    ['01', 'Analizar', 'El proceso actual de distribución y recolección para identificar puntos críticos.', C.blue, C.paleBlue],
    ['02', 'Diseñar', 'La arquitectura offline-first: app móvil, sincronización y panel web.', C.green, C.paleGreen],
    ['03', 'Desarrollar', 'La aplicación Flutter, el escaneo QR y el panel web de monitoreo.', C.amber, C.paleAmber],
    ['04', 'Estructurar', 'La inteligencia artificial para detectar paradas, desvíos y pérdida de señal.', C.purple, 'F2EDFA'],
    ['05', 'Probar', 'El sistema mediante pruebas de caja negra en condiciones de campo.', C.red, C.paleRed],
  ];
  objectives.forEach((o, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 0.85 + col * 6.1;
    const y = 2.1 + row * 1.35;
    addCard(slide, x, y, 5.55, 1.05, { fill: o[4], line: o[3], shadow: false });
    addPill(slide, o[0], x + 0.22, y + 0.27, 0.48, o[3], C.white);
    addText(slide, o[1], x + 0.92, y + 0.18, 1.45, 0.25, { fontSize: 14, color: C.navy, bold: true });
    addText(slide, o[2], x + 2.35, y + 0.16, 2.82, 0.54, { fontSize: 10.5, color: C.ink, valign: 'top' });
  });
  addCard(slide, 2.15, 6.28, 9.05, 0.45, { fill: C.navy, line: C.navy, shadow: false });
  addText(slide, 'Resultado esperado: una operación trazable, verificable y resiliente ante fallas de conectividad.', 2.35, 6.39, 8.65, 0.2, { fontSize: 11.5, color: C.white, bold: true, align: 'center' });
  addNotes(slide, [
    'Los objetivos específicos siguen cinco acciones: analizar, diseñar la arquitectura offline-first, desarrollar los módulos, estructurar la IA y probar el sistema.',
    'La inteligencia artificial se aplica a problemas acotados: anomalías del trayecto y apoyo a la optimización de rutas.',
  ]);
}

// 10. Justificación social y ambiental
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.4 · Justificación', 'El valor del proyecto va más allá del software', 'La propuesta genera beneficios sociales, ambientales, tecnológicos y económicos.');
  const cards = [
    { x: 0.85, title: 'Social', icon: 'S', color: C.blue, fill: C.paleBlue, text: 'Fortalece la transparencia y la confianza al permitir verificar dónde se encuentra el material electoral y responder con rapidez ante incidentes.' },
    { x: 6.85, title: 'Ambiental', icon: 'A', color: C.green, fill: C.paleGreen, text: 'Las rutas optimizadas reducen kilómetros innecesarios, consumo de combustible y emisiones, especialmente con recintos dispersos.' },
  ];
  cards.forEach((c) => {
    addCard(slide, c.x, 2.15, 5.6, 3.8, { fill: c.fill, line: c.color });
    addIconCircle(slide, c.icon, c.x + 0.38, 2.55, 0.7, c.color, C.white);
    addText(slide, `Justificación ${c.title}`, c.x + 1.3, 2.66, 3.8, 0.32, { fontSize: 20, color: C.navy, bold: true });
    slide.addShape(pptx.ShapeType.line, { x: c.x + 0.42, y: 3.55, w: 4.7, h: 0, line: { color: c.color, width: 1.6 } });
    addText(slide, c.text, c.x + 0.42, 3.96, 4.7, 1.25, { fontSize: 15, color: C.ink, valign: 'top' });
    addPill(slide, c.title === 'Social' ? 'Confianza · respuesta' : 'Optimización · menor impacto', c.x + 0.42, 5.35, 3.1, c.color, C.white);
  });
  addNotes(slide, [
    'La justificación social se relaciona con la transparencia del proceso logístico y con la capacidad de responder ante incidentes.',
    'La dimensión ambiental se obtiene al reducir recorridos innecesarios mediante rutas más eficientes.',
  ]);
}

// 11. Justificación tecnológica y económica
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.4 · Justificación', 'Tecnología aplicable y viabilidad', 'El proyecto aprovecha tecnologías disponibles para responder a una necesidad institucional concreta.');
  addCard(slide, 0.85, 2.1, 5.6, 3.95, { fill: 'F2EDFA', line: C.purple });
  addIconCircle(slide, 'T', 1.25, 2.52, 0.7, C.purple, C.white);
  addText(slide, 'Tecnológica', 2.15, 2.65, 3.3, 0.3, { fontSize: 20, color: C.navy, bold: true });
  addBulletList(slide, [
    { text: 'Arquitectura offline-first para zonas con cobertura irregular.', color: C.purple },
    { text: 'Geolocalización, sincronización en nube y rutas optimizadas.', color: C.purple },
    { text: 'Flutter permite compartir la base entre móvil y web.', color: C.purple },
    { text: 'Firebase reduce la necesidad de servidores propios.', color: C.purple },
  ], 1.3, 3.38, 4.65, 2.2, { fontSize: 13.5, gap: 0.54 });
  addCard(slide, 6.85, 2.1, 5.6, 3.95, { fill: C.paleAmber, line: C.amber });
  addIconCircle(slide, '$', 7.25, 2.52, 0.7, C.amber, C.white);
  addText(slide, 'Económica', 8.15, 2.65, 3.3, 0.3, { fontSize: 20, color: C.navy, bold: true });
  addText(slide, 'Un monitoreo confiable puede reducir:', 7.28, 3.36, 4.6, 0.25, { fontSize: 13.5, color: C.ink, bold: true });
  addBulletList(slide, [
    { text: 'Reprocesos logísticos.', color: C.amber },
    { text: 'Movilización adicional para verificar incidentes.', color: C.amber },
    { text: 'Riesgos asociados a pérdida de material.', color: C.amber },
  ], 7.3, 3.78, 4.55, 1.7, { fontSize: 13.5, gap: 0.58 });
  addPill(slide, 'La inversión se orienta a prevención y control', 7.28, 5.34, 4.3, C.amber, C.white);
  addNotes(slide, [
    'Tecnológicamente, el proyecto no inventa una infraestructura desde cero: combina herramientas maduras en una arquitectura adecuada al contexto.',
    'Económicamente, el beneficio esperado está en prevenir reprocesos y verificaciones manuales, además de reducir riesgos institucionales.',
    'Las cifras económicas del documento son estimaciones y deben validarse con datos reales del TED.',
  ]);
}

// 12. Alcances
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.5.1 · Alcances', '¿Qué incluye el SMRE?', 'El alcance cubre la operación móvil, la supervisión web y el apoyo inteligente a la logística.');
  const scope = [
    ['App móvil', 'GPS en segundo plano, operación online/offline y escaneo QR.', C.blue, C.paleBlue, 'M'],
    ['Panel web', 'Mapa en tiempo real, historial, alertas y visualización de buses.', C.green, C.paleGreen, 'W'],
    ['Rutas', 'Generación de rutas para recintos asignados mediante Google Maps.', C.amber, C.paleAmber, 'R'],
    ['Anomalías', 'Detección de paradas prolongadas, desvíos y pérdida de señal.', C.red, C.paleRed, '!'],
    ['Trazabilidad', 'Historial de entrega, recojo y retorno por maleta y chofer.', C.purple, 'F2EDFA', 'Q'],
    ['Cobertura', 'Municipios y provincias del departamento de Cochabamba.', C.navy, C.paleBlue, 'B'],
  ];
  scope.forEach((s, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 0.75 + col * 4.18;
    const y = 2.08 + row * 1.75;
    addCard(slide, x, y, 3.75, 1.35, { fill: s[3], line: s[2], shadow: false });
    addIconCircle(slide, s[4], x + 0.22, y + 0.28, 0.52, s[2], C.white);
    addText(slide, s[0], x + 0.95, y + 0.3, 2.45, 0.25, { fontSize: 14, color: C.navy, bold: true });
    addText(slide, s[1], x + 0.95, y + 0.68, 2.5, 0.43, { fontSize: 10.5, color: C.ink, valign: 'top' });
  });
  addCard(slide, 2.0, 6.0, 9.35, 0.56, { fill: C.navy, line: C.navy, shadow: false });
  addText(slide, 'El SMRE es una herramienta de apoyo al monitoreo logístico del TED Cochabamba.', 2.2, 6.16, 8.95, 0.2, { fontSize: 12.5, color: C.white, bold: true, align: 'center' });
  addNotes(slide, [
    'El alcance se divide en seis capacidades principales.',
    'La aplicación móvil registra la operación en campo; el panel web permite supervisar; y los servicios de rutas y anomalías apoyan la toma de decisiones.',
    'El ámbito inicial está definido para el departamento de Cochabamba.',
  ]);
}

// 13. Límites y cierre
{
  const slide = pptx.addSlide('SMRE_MASTER');
  addTitle(slide, '1.5.2 · Límites', 'Una solución de apoyo, no un reemplazo normativo', 'Definir los límites permite establecer expectativas realistas y condiciones de uso.');
  addCard(slide, 0.85, 2.05, 7.05, 3.95, { fill: C.white });
  const limits = [
    ['Cadena de custodia', 'El sistema no reemplaza los procedimientos físicos oficiales del OEP.', C.navy],
    ['Precisión GPS', 'Depende del receptor, el dispositivo y las condiciones geográficas.', C.blue],
    ['Telecomunicaciones', 'No se desarrollan antenas ni infraestructura de cobertura propia.', C.amber],
    ['Cartografía', 'La optimización depende de la disponibilidad y precisión de Google Maps en zonas rurales.', C.red],
  ];
  limits.forEach((l, i) => {
    const y = 2.45 + i * 0.78;
    addIconCircle(slide, '•', 1.2, y, 0.4, l[2], C.white);
    addText(slide, l[0], 1.82, y - 0.02, 1.55, 0.22, { fontSize: 12.5, color: C.navy, bold: true });
    addText(slide, l[1], 3.48, y - 0.02, 3.95, 0.38, { fontSize: 11.5, color: C.ink, valign: 'top' });
  });
  addCard(slide, 8.35, 2.05, 4.15, 3.95, { fill: C.navy, line: C.navy, shadow: true });
  addText(slide, 'Mensaje de cierre', 8.75, 2.5, 3.3, 0.3, { fontSize: 19, color: C.gold, bold: true, align: 'center' });
  addText(slide, 'El Capítulo I demuestra que el problema es real, medible y abordable mediante una solución tecnológica contextualizada.', 8.82, 3.2, 3.15, 1.15, { fontSize: 17, color: C.white, bold: true, align: 'center', valign: 'mid' });
  addText(slide, 'La propuesta prioriza continuidad de datos, trazabilidad y capacidad de reacción.', 8.88, 4.82, 3.0, 0.65, { fontSize: 12.5, color: 'D5E4FA', align: 'center', valign: 'top' });
  addPill(slide, 'Fin del Capítulo I', 9.33, 5.62, 2.15, C.gold, C.white);
  addNotes(slide, [
    'El sistema no sustituye la cadena de custodia física ni la normativa electoral; funciona como apoyo tecnológico al monitoreo.',
    'La precisión y la cobertura tienen límites técnicos que deben validarse en campo.',
    'Con esto concluyo el Capítulo I: el problema está definido, la necesidad está justificada y el alcance de la solución está delimitado.',
    'A continuación se puede pasar al marco teórico, donde se explican las tecnologías y conceptos que sustentan la propuesta.',
  ]);
}

pptx.writeFile({ fileName: 'F:\\proyecto dra grado\\Presentacion_Capitulo_I_SMRE.pptx' });
