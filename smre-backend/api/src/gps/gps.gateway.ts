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

@WebSocketGateway({ cors: true, namespace: '/gps' })
export class GpsGateway implements OnGatewayConnection {
  constructor(private readonly keycloak: KeycloakTokenService) {}

  @WebSocketServer()
  server: Server;

  /** Valida el token del handshake antes de aceptar la conexión. */
  async handleConnection(client: Socket): Promise<void> {
    if (process.env.AUTH_ENABLED !== 'true') return;

    const token =
      client.handshake.auth?.token || client.handshake.query?.token || '';
    try {
      if (!token) throw new Error('sin token');
      client.data.user = await this.keycloak.verificar(String(token));
    } catch {
      client.emit('no_autorizado', { mensaje: 'Token inválido o ausente' });
      client.disconnect(true);
    }
  }

  /** Difunde un punto GPS a todos los paneles (y a la sala de la ruta) */
  broadcast(punto: Record<string, unknown>): void {
    this.server.emit('punto', punto);
    const rutaId = punto['ruta_id'] ?? punto['rutaId'];
    if (rutaId) {
      this.server.to(`ruta:${rutaId}`).emit('punto', punto);
    }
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
