import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { KeycloakTokenService } from '../auth/keycloak-token.service';
import { origenPermitido } from '../common/cors';

const ROLES_PANEL = ['admin', 'monitor'];

@WebSocketGateway({
  cors: {
    origin: (origin: string | undefined, callback: any) =>
      origenPermitido(origin) ? callback(null, true) : callback(null, false),
    credentials: true,
    methods: ['GET', 'POST'],
  },
  // La opción `cors` solo cubre el polling HTTP: el upgrade a WebSocket se
  // valida aquí. Sin esto, cualquier página podía abrir el socket (aunque
  // seguía necesitando un token de panel válido).
  allowRequest: (req: any, callback: any) =>
    callback(null, origenPermitido(req?.headers?.origin)),
  namespace: '/gps',
})
export class GpsGateway implements OnGatewayConnection {
  constructor(private readonly keycloak: KeycloakTokenService) {}

  @WebSocketServer()
  server: Server;

  /**
   * Valida el token del handshake antes de aceptar la conexión y exige un rol
   * de panel (admin o monitor). Un chofer no debe recibir posiciones de otros.
   */
  async handleConnection(client: Socket): Promise<void> {
    const authRequerida =
      process.env.AUTH_ENABLED === 'true' ||
      process.env.NODE_ENV === 'production';
    if (!authRequerida) return;

    const token =
      client.handshake.auth?.token || client.handshake.query?.token || '';
    try {
      if (!token) throw new Error('sin token');
      const usuario = await this.keycloak.verificar(String(token));
      const roles: string[] = usuario?.realm_access?.roles ?? [];
      if (!ROLES_PANEL.some((rol) => roles.includes(rol))) {
        throw new Error('rol insuficiente');
      }
      client.data.user = usuario;

      // Un socket ya autenticado no debe sobrevivir al token: al expirar se
      // cierra y el cliente reconecta con el token renovado.
      const exp = Number(usuario?.exp);
      if (Number.isFinite(exp) && exp > 0) {
        const restante = exp * 1000 - Date.now();
        if (restante <= 0) throw new Error('token expirado');
        const timer = setTimeout(
          () => client.disconnect(true),
          Math.min(restante, 2_147_483_647),
        );
        client.once('disconnect', () => clearTimeout(timer));
      }
    } catch (error) {
      const motivo =
        error instanceof Error ? error.message : 'token inválido';
      // Distinguir "sin token / token inválido" de "token válido sin permiso":
      // un chofer autenticado no debe recibir posiciones de otros vehículos.
      const mensaje =
        motivo === 'rol insuficiente'
          ? 'Se requiere rol admin o monitor para el panel GPS'
          : 'Token inválido o ausente';
      client.emit('no_autorizado', { mensaje, motivo });
      client.disconnect(true);
    }
  }

  /** Difunde un punto GPS a todos los paneles conectados. */
  broadcast(punto: Record<string, unknown>): void {
    // Una sola emisión: todos los paneles ya reciben el evento y filtran por
    // ruta en el cliente. Emitir también a la sala duplicaba cada punto.
    this.server.emit('punto', punto);
  }

  /**
   * Última posición de un notario para el mapa del despliegue. Va a la sala
   * general y a la de su circunscripción (un panel puede seguir solo una).
   */
  emitirPosicion(p: Record<string, any>): void {
    const destino = this.server.to('despliegue');
    (p.circunscripcion != null ? destino.to(`circ:${p.circunscripcion}`) : destino).emit('posicion', p);
  }

  /** El panel del despliegue elige: todo el departamento o una circunscripción. */
  @SubscribeMessage('suscribir_despliegue')
  handleDespliegue(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { circunscripcion?: number },
  ): void {
    for (const sala of client.rooms) if (sala === 'despliegue' || sala.startsWith('circ:')) client.leave(sala);
    const n = Number(data?.circunscripcion);
    client.join(Number.isInteger(n) && n > 0 ? `circ:${n}` : 'despliegue');
  }

  /** Difunde una alerta a todos los paneles */
  broadcastAlerta(alerta: Record<string, unknown>): void {
    this.server.emit('alerta', alerta);
  }

  /** Un panel se suscribe a una ruta concreta */
  @SubscribeMessage('suscribir')
  handleSuscribir(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { rutaId?: string },
  ): void {
    if (data?.rutaId) {
      client.join(`ruta:${data.rutaId}`);
    }
  }
}
