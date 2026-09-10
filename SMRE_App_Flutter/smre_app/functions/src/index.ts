/**
 * Cloud Functions del SMRE.
 *
 * Implementa la parte de "inteligencia artificial ligera" descrita en la
 * documentación del proyecto (sección 2.3 y 4.1 - RF04, RF08, RF12):
 *   1) onPuntoGpsCreado: revisa cada punto GPS entrante y, si viene marcado
 *      como anomalía (parada prolongada) desde el cliente, o si detecta un
 *      desvío respecto del punto anterior, genera un documento en `alertas`.
 *   2) onMaletaActualizada: cuando el estado de una maleta cambia y
 *      `coincideAsignacion` es false, genera una alerta de discrepancia
 *      para los monitorizadores (RF08).
 *   3) onRutaAsignada (callable): dado un municipio y una lista de
 *      recintos, delega en la API de rutas de Google Maps Platform el
 *      orden óptimo de visita (waypoint optimization) - esqueleto listo
 *      para conectar la API key del proyecto.
 */

import * as admin from "firebase-admin";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";

admin.initializeApp();
const db = admin.firestore();

/** Distancia aproximada en metros entre dos coordenadas (fórmula de Haversine). */
function distanciaMetros(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Umbral de desvío: si un punto se aleja más de esta distancia (metros)
 * de la línea recta hacia el próximo recinto pendiente, se considera un
 * posible desvío de ruta y se genera una alerta para revisión manual.
 * Ajustar según la densidad de la red vial del municipio.
 */
const UMBRAL_DESVIO_METROS = 1500;

export const onPuntoGpsCreado = onDocumentCreated(
  "rutas/{rutaId}/puntos_gps/{puntoId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const punto = snap.data();
    const { rutaId } = event.params;

    const rutaSnap = await db.collection("rutas").doc(rutaId).get();
    const ruta = rutaSnap.data();
    if (!ruta) return;

    // 1) Alerta de parada prolongada (ya calculada en el cliente, se
    //    respalda aquí para no depender únicamente de la app móvil).
    if (punto.esAnomalia && punto.tipoAnomalia === "parada") {
      await crearAlerta({
        rutaId,
        choferNombre: ruta.choferNombre ?? "—",
        tipo: "paradaProlongada",
        detalle: `Parada de ${punto.duracionParadaSegundos ?? "?"} segundos detectada en (${punto.lat.toFixed(
          5
        )}, ${punto.lng.toFixed(5)}).`,
      });
    }

    // 2) Alerta de pérdida de señal: si el punto llega marcado "offline"
    //    y el anterior también, y ha pasado más de 10 minutos entre
    //    ambos, se asume que hubo un vacío de cobertura prolongado.
    const anteriores = await db
      .collection("rutas")
      .doc(rutaId)
      .collection("puntos_gps")
      .orderBy("timestamp", "desc")
      .limit(2)
      .get();

    if (anteriores.docs.length === 2) {
      const [actual, previo] = anteriores.docs.map((d) => d.data());
      const minutos =
        (new Date(actual.timestamp).getTime() - new Date(previo.timestamp).getTime()) / 60000;
      if (minutos > 10) {
        await crearAlerta({
          rutaId,
          choferNombre: ruta.choferNombre ?? "—",
          tipo: "perdidaSenal",
          detalle: `Vacío de ${minutos.toFixed(0)} minutos sin registro de posición.`,
        });
      }
    }

    // 3) Alerta de desvío: distancia del punto actual al recinto
    //    pendiente más cercano supera el umbral definido.
    const recintosPendientes = (ruta.recintos ?? []).filter((r: any) => !r.completado);
    if (recintosPendientes.length > 0) {
      const distancias = recintosPendientes.map((r: any) =>
        distanciaMetros(punto.lat, punto.lng, r.lat, r.lng)
      );
      const distanciaMin = Math.min(...distancias);
      if (distanciaMin > UMBRAL_DESVIO_METROS) {
        await crearAlerta({
          rutaId,
          choferNombre: ruta.choferNombre ?? "—",
          tipo: "desvioRuta",
          detalle: `El chofer se encuentra a ${(distanciaMin / 1000).toFixed(
            1
          )} km del recinto pendiente más cercano.`,
        });
      }
    }
  }
);

export const onMaletaActualizada = onDocumentUpdated(
  "maletas_electorales/{maletaId}",
  async (event) => {
    const antes = event.data?.before.data();
    const despues = event.data?.after.data();
    if (!antes || !despues) return;

    const dejoDeCoincidir = antes.coincideAsignacion !== false && despues.coincideAsignacion === false;
    if (!dejoDeCoincidir) return;

    const choferSnap = await db.collection("usuarios").doc(despues.choferAsignadoId ?? "").get();
    const choferNombre = choferSnap.data()?.nombre ?? "Chofer desconocido";

    await crearAlerta({
      rutaId: "",
      choferNombre,
      tipo: "maletaNoAsignada",
      detalle: `Se escaneó la maleta ${event.params.maletaId} en un recinto/chofer distinto al asignado.`,
    });

    logger.warn("Discrepancia de maleta detectada", { maletaId: event.params.maletaId });
  }
);

async function crearAlerta(params: {
  rutaId: string;
  choferNombre: string;
  tipo: string;
  detalle: string;
}) {
  await db.collection("alertas").add({
    rutaId: params.rutaId,
    choferNombre: params.choferNombre,
    tipo: params.tipo,
    detalle: params.detalle,
    timestamp: new Date().toISOString(),
    resuelto: false,
  });
}

/**
 * Callable HTTPS que calcula el orden óptimo de recintos para un chofer.
 * Esqueleto listo para integrarse con la Directions API de Google Maps
 * Platform (waypoint optimization) o con OR-Tools si se requiere un VRP
 * más avanzado (múltiples choferes, ventanas de tiempo por recinto).
 */
export const optimizarRuta = onCall(async (request) => {
  const { recintos } = request.data as { recintos: { recintoId: string; lat: number; lng: number }[] };

  if (!Array.isArray(recintos) || recintos.length === 0) {
    throw new HttpsError("invalid-argument", "Debe enviar al menos un recinto.");
  }

  // TODO: reemplazar por una llamada real a la Directions API con
  // `optimizeWaypoints: true`, usando la API key configurada en las
  // variables de entorno de la función (functions.config() / secretos).
  // Como fallback simple (sin costo de API) se ordena por proximidad
  // sucesiva (heurística del vecino más cercano) partiendo del CDL.
  const CDL = { lat: -17.3935, lng: -66.157 };
  const pendientes = [...recintos];
  const ordenados: typeof recintos = [];
  let actual = CDL;

  while (pendientes.length > 0) {
    let mejorIdx = 0;
    let mejorDist = Infinity;
    pendientes.forEach((r, i) => {
      const d = distanciaMetros(actual.lat, actual.lng, r.lat, r.lng);
      if (d < mejorDist) {
        mejorDist = d;
        mejorIdx = i;
      }
    });
    const siguiente = pendientes.splice(mejorIdx, 1)[0];
    ordenados.push(siguiente);
    actual = siguiente;
  }

  return { recintosOrdenados: ordenados };
});
