import { Module } from '@nestjs/common';
import { MaletasModule } from '../maletas/maletas.module';
import { CdlController } from './cdl.controller';
import { CdlService } from './cdl.service';

@Module({
  imports: [MaletasModule],
  controllers: [CdlController],
  providers: [CdlService],
})
export class CdlModule {}
