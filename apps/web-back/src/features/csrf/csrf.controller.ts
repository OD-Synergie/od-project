import { Controller, Get, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ensureCsrfSessionId, generateCsrfToken } from '@lib/csrf';
import { throttleLimit } from '@od-project/nest-common';

@ApiTags('csrf')
@Controller()
export class CsrfController {
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_CSRF_LIMIT') },
  })
  @Get('csrf-token')
  @ApiOperation({
    summary: 'Récupérer un token CSRF pour les requêtes mutantes',
  })
  @ApiResponse({
    status: 200,
    description: 'Token CSRF généré',
    schema: {
      type: 'object',
      properties: {
        token: { type: 'string', example: 'abc123def456' },
      },
    },
  })
  getCsrfToken(@Req() req: Request, @Res() res: Response) {
    // Le jeton est lié à l'identifiant CSRF du navigateur : le poser d'abord.
    ensureCsrfSessionId(req, res);
    const token = generateCsrfToken(req, res);

    return res.json({ token });
  }
}
