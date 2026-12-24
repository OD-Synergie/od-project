import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Delete,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService, AuditAction } from '@od-project/nest-audit';
import { auditContext } from '@shared/audit/audit-context';
import { ApiTags, ApiOperation, ApiResponse, ApiBody } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@od-project/nest-auth';
import { Roles, RolesGuard } from '@shared/guards/roles.guard';
import { logger, throttleLimit } from '@od-project/nest-common';
import { AuthGuard } from '@features/auth/guards/auth.guard';
import { User, Role } from '@od-project/nest-users';
import { AdminService } from '@features/admin/admin.service';
import { SuperAdminGuard } from '@features/admin/guards/super-admin.guard';
import { AdminActionDto, CreateAdminDto } from '@features/admin/admin.dto';

/** Actions confirmées par le mot de passe de l'acteur : throttle « auth ». */
const PASSWORD_THROTTLE = {
  global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
};
// Stryker disable next-line ObjectLiteral: documentation Swagger seulement
const INVALID_PASSWORD_RESPONSE = {
  status: 400,
  // Stryker disable next-line StringLiteral: documentation Swagger seulement
  description: "Mot de passe de l'administrateur incorrect (INVALID_PASSWORD)",
};

@ApiTags('admin')
@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly audit: AuditService,
  ) {}

  @Get('users')
  @ApiOperation({ summary: 'Récupère tous les utilisateurs admin' })
  @ApiResponse({ status: 200, description: 'Liste des administrateurs' })
  @ApiResponse({ status: 403, description: 'Accès refusé' })
  async getAllAdmins(@CurrentUser() user: User) {
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Get all admins', { requestedBy: user.id });
    const admins = await this.adminService.findAllAdmins();
    return { admins };
  }

  @Post('users')
  @UseGuards(SuperAdminGuard)
  @Throttle(PASSWORD_THROTTLE)
  @HttpCode(201)
  @ApiOperation({
    summary: 'Crée un nouvel administrateur (super administrateur seulement)',
  })
  @ApiBody({
    type: CreateAdminDto,
    description:
      "Le nouvel admin (sans mot de passe : il le choisit après le code reçu par mail) et `password`, celui de l'administrateur qui le crée.",
  })
  @ApiResponse({ status: 201, description: 'Administrateur créé avec succès' })
  @ApiResponse({
    status: 400,
    description:
      'Données invalides, ou mot de passe incorrect (INVALID_PASSWORD)',
  })
  @ApiResponse({ status: 403, description: 'Accès refusé' })
  @ApiResponse({ status: 409, description: 'Email déjà utilisé' })
  async createAdmin(
    @CurrentUser() user: User,
    @Body() dto: CreateAdminDto,
    @Req() req: Request,
  ) {
    const { password, ...input } = dto;
    const admin = await this.adminService.createAdminBy(
      user.id,
      password,
      input,
    );
    // Pas d'email en clair dans les logs (PII) — l'id suffit à retrouver le
    // compte en DB.
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Create admin', {
      createdBy: user.id,
      newAdminId: admin.id,
    });
    await this.audit.record({
      action: AuditAction.ADMIN_CREATED,
      actorUserId: user.id,
      targetUserId: admin.id,
      ...auditContext(req),
    });
    return { admin };
  }

  @Post('users/:id/invitation')
  @UseGuards(SuperAdminGuard)
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Renvoie l'invitation d'un administrateur (super administrateur seulement)",
  })
  @ApiResponse({ status: 200, description: 'Invitation renvoyée' })
  @ApiResponse({ status: 404, description: 'Compte introuvable' })
  @ApiResponse({ status: 409, description: 'Aucune invitation en attente' })
  @ApiResponse({ status: 429, description: 'Quota quotidien atteint' })
  async resendInvitation(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) userId: string,
    @Req() req: Request,
  ) {
    await this.adminService.resendInvitation(userId);
    await this.audit.record({
      action: AuditAction.ADMIN_INVITATION_RESENT,
      actorUserId: user.id,
      targetUserId: userId,
      ...auditContext(req),
    });
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Resend admin invitation', {
      requestedBy: user.id,
      targetUserId: userId,
    });
    return { message: 'Invitation renvoyée' };
  }

  @Patch('users/:id/unblock')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Débloque un compte',
    description:
      'Un utilisateur : tout administrateur. Un administrateur : super administrateur seulement (SUPER_ADMIN_REQUIRED), jamais un super administrateur (CANNOT_ACT_ON_SUPER_ADMIN, il se débloque par le code reçu par mail).',
  })
  @ApiResponse({ status: 200, description: 'Compte débloqué avec succès' })
  @ApiResponse({ status: 404, description: 'Compte introuvable' })
  @ApiResponse({ status: 403, description: 'Accès refusé' })
  async unblockUser(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) userId: string,
    @Req() req: Request,
  ) {
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Unblock account', {
      unblockedBy: user.id,
      targetUserId: userId,
    });
    await this.adminService.unblockUser(user, userId);
    await this.audit.record({
      action: AuditAction.ACCOUNT_UNBLOCKED,
      actorUserId: user.id,
      targetUserId: userId,
      ...auditContext(req),
    });
    return { message: 'Compte débloqué avec succès' };
  }

  @Delete('users/:id')
  @UseGuards(SuperAdminGuard)
  @Throttle(PASSWORD_THROTTLE)
  @HttpCode(200)
  @ApiOperation({
    summary: 'Révoque un administrateur (super administrateur seulement)',
    description:
      'Mot de passe de l’acteur exigé. Supprime le compte, ses sessions et ses appareils de confiance (le journal d’audit reste) et prévient le titulaire par mail. Jamais un super administrateur (CANNOT_ACT_ON_SUPER_ADMIN). On le réinvite pour lui rendre un accès.',
  })
  @ApiBody({ type: AdminActionDto })
  @ApiResponse({ status: 200, description: 'Administrateur révoqué' })
  @ApiResponse(INVALID_PASSWORD_RESPONSE)
  @ApiResponse({
    status: 403,
    description: 'Réservé aux super administrateurs',
  })
  @ApiResponse({ status: 404, description: 'Compte introuvable' })
  @ApiResponse({
    status: 409,
    description: "Ce compte n'est pas un administrateur",
  })
  async revokeAdmin(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() dto: AdminActionDto,
    @Req() req: Request,
  ) {
    await this.adminService.revokeAdmin(user.id, userId, dto.password);
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Revoke admin', { revokedBy: user.id, targetUserId: userId });
    await this.audit.record({
      action: AuditAction.ADMIN_REVOKED,
      actorUserId: user.id,
      targetUserId: userId,
      ...auditContext(req),
    });
    return { message: 'Administrateur révoqué' };
  }

  @Delete('users/:id/totp')
  @UseGuards(SuperAdminGuard)
  @Throttle(PASSWORD_THROTTLE)
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Réinitialise l'application d'authentification d'un administrateur",
    description:
      'Mot de passe de l’acteur exigé. Pour un administrateur qui a perdu son téléphone : ses sessions sont fermées et il est prévenu par mail ; il se reconnecte par code mail, puis doit activer une nouvelle application. Jamais pour soi-même (CANNOT_RESET_OWN_TOTP), jamais sur un super administrateur (CANNOT_ACT_ON_SUPER_ADMIN).',
  })
  @ApiBody({ type: AdminActionDto })
  @ApiResponse({ status: 200, description: 'Application retirée' })
  @ApiResponse(INVALID_PASSWORD_RESPONSE)
  @ApiResponse({ status: 403, description: 'Sur son propre compte' })
  @ApiResponse({ status: 404, description: 'Compte introuvable' })
  @ApiResponse({
    status: 409,
    description: 'Pas de TOTP actif (TOTP_NOT_ENABLED)',
  })
  async resetTotp(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() dto: AdminActionDto,
    @Req() req: Request,
  ) {
    await this.adminService.resetTotp(user.id, userId, dto.password);
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Reset authenticator app', {
      resetBy: user.id,
      targetUserId: userId,
    });
    await this.audit.record({
      action: AuditAction.TOTP_RESET_BY_ADMIN,
      actorUserId: user.id,
      targetUserId: userId,
      ...auditContext(req),
    });
    return { message: "Application d'authentification réinitialisée" };
  }
}
