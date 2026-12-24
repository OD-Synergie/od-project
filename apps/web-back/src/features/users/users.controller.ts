import {
  Controller,
  Get,
  Delete,
  Patch,
  Post,
  Param,
  Query,
  ParseUUIDPipe,
  Body,
  UseGuards,
  HttpCode,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuditService, AuditAction } from '@od-project/nest-audit';
import { auditContext } from '@shared/audit/audit-context';
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AccountDeletionService, CurrentUser } from '@od-project/nest-auth';
import { Roles, RolesGuard } from '@shared/guards/roles.guard';
import { logger, throttleLimit } from '@od-project/nest-common';
import { AuthGuard } from '@features/auth/guards/auth.guard';
import {
  Role,
  User,
  UserAdapter,
  type UsersPage,
  UsersService,
} from '@od-project/nest-users';
import {
  DeleteAccountDto,
  ListUsersQueryDto,
  SearchUserDto,
  UpdateRgpdConsentDto,
} from '@features/users/users.dto';

/** Vue publique + état de blocage : pas de champs internes (tokenVersion). */
function toPublicPage({ users, ...pagination }: UsersPage) {
  return {
    users: users.map((u) => ({
      ...UserAdapter.toPublic(u),
      isBlocked: u.isBlocked,
    })),
    ...pagination,
  };
}

@ApiTags('users')
@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly accountDeletion: AccountDeletionService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Liste paginée des comptes (ADMIN uniquement)',
    description: '50 comptes par page, du plus récent au plus ancien.',
  })
  @ApiResponse({
    status: 200,
    description: '{ users, total, page, pageSize }',
  })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({
    status: 403,
    description: 'Accès refusé - Seuls les ADMIN peuvent accéder',
  })
  async listUsers(
    @CurrentUser() user: User,
    @Query() query: ListUsersQueryDto,
  ) {
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('List users', { requestedBy: user.id, page: query.page });
    return toPublicPage(await this.usersService.listUsers(query));
  }

  // Dans le corps et non dans l'URL : celle-ci finit dans le journal d'accès du
  // reverse proxy, où aucun email ne doit apparaître.
  @Post('search')
  @HttpCode(200)
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Cherche un compte par son adresse exacte (ADMIN uniquement)',
    description:
      'Même réponse que la liste, avec 0 ou 1 compte. Pas de recherche partielle : les emails sont chiffrés en base.',
  })
  @ApiBody({ type: SearchUserDto })
  @ApiResponse({
    status: 200,
    description: '{ users, total, page, pageSize }',
  })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({
    status: 403,
    description: 'Accès refusé - Seuls les ADMIN peuvent accéder',
  })
  async searchUser(@Body() dto: SearchUserDto) {
    return toPublicPage(
      await this.usersService.listUsers({ page: 1, email: dto.email }),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  // Le mot de passe est vérifié ici : sans limite, ce serait un oracle de brute force
  // pour qui détient une session. Même plafond que le login.
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @ApiOperation({
    summary: 'Supprime un compte utilisateur',
    description:
      "Chacun supprime son propre compte. Un administrateur (application d'authentification activée) supprime aussi le compte d'un utilisateur, jamais celui d'un autre administrateur : celui-ci se révoque depuis l'administration. `password` est toujours celui de la personne qui supprime.",
  })
  @ApiParam({ name: 'id', description: "UUID de l'utilisateur à supprimer" })
  @ApiResponse({ status: 204, description: 'Compte supprimé' })
  @ApiResponse({
    status: 400,
    description:
      "Format d'ID invalide, ou mot de passe incorrect (INVALID_PASSWORD)",
  })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({
    status: 403,
    description:
      "Compte d'un autre sans être administrateur (CANNOT_DELETE_OTHER_ACCOUNT), compte d'un autre administrateur (ADMIN_ACCOUNT_PROTECTED), ou application d'authentification à activer d'abord (TOTP_ENROLLMENT_REQUIRED)",
  })
  @ApiResponse({ status: 404, description: 'Utilisateur non trouvé' })
  @ApiResponse({
    status: 409,
    description:
      'Dernier administrateur (LAST_ADMIN) ou dernier super administrateur (LAST_SUPER_ADMIN)',
  })
  async deleteUser(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() dto: DeleteAccountDto,
    @Req() req: Request,
  ) {
    await this.accountDeletion.delete({
      actor: user,
      targetId: id,
      password: dto.password,
    });
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Delete user', { deletedUserId: id, deletedBy: user.id });
    await this.audit.record({
      action: AuditAction.ACCOUNT_DELETED,
      actorUserId: user.id,
      targetUserId: id,
      ...auditContext(req),
    });
  }

  @Patch('me/rgpd-consent')
  @HttpCode(204)
  @ApiOperation({
    summary: "Met à jour le consentement RGPD de l'utilisateur connecté",
    description:
      "Permet à l'utilisateur de mettre à jour son consentement RGPD.",
  })
  @ApiResponse({
    status: 204,
    description: 'Consentement RGPD mis à jour avec succès',
  })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 404, description: 'Utilisateur non trouvé' })
  async updateRgpdConsent(
    @CurrentUser() user: User,
    @Body() dto: UpdateRgpdConsentDto,
    @Req() req: Request,
  ) {
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Update RGPD consent', {
      userId: user.id,
      rgpdConsent: dto.rgpdConsent,
    });
    await this.usersService.updateRgpdConsent(user.id, dto.rgpdConsent);
    await this.audit.record({
      action: AuditAction.RGPD_CONSENT_UPDATED,
      actorUserId: user.id,
      ...auditContext(req),
    });
  }
}
