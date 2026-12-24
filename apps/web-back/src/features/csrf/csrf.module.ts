import { Module } from '@nestjs/common';
import { CsrfController } from '@features/csrf/csrf.controller';

@Module({
  controllers: [CsrfController],
})
export class CsrfModule {}
