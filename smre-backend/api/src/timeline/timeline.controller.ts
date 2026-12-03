import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { TimelineService } from './timeline.service';

/** Cronología de un día: paradas, trayectos, eventos y recorrido para reproducir. */
@Controller('timeline')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  @Roles('admin', 'monitor')
  @Get('dispositivos')
  dispositivos(@Query('fecha') fecha?: string) {
    return this.timeline.dispositivos(fecha);
  }

  /** La app del notario: su propia cronología. */
  @Roles('chofer')
  @Get('mio')
  mio(@Req() req: any, @Query('fecha') fecha?: string) {
    return this.timeline.cronologia(req.user?.sub, fecha);
  }

  @Roles('admin', 'monitor')
  @Get('dias/:choferId')
  dias(@Param('choferId', new ParseUUIDPipe()) choferId: string) {
    return this.timeline.dias(choferId);
  }

  @Roles('admin', 'monitor')
  @Get(':choferId')
  cronologia(@Param('choferId', new ParseUUIDPipe()) choferId: string, @Query('fecha') fecha?: string) {
    return this.timeline.cronologia(choferId, fecha);
  }
}
