import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '@vetos/utils';
import type { Permission, Role } from '../roles';
import {
  CROSS_TENANT_KEY,
  PERMISSIONS_KEY,
  PUBLIC_KEY,
  ROLES_KEY,
  requestFrom,
} from './decorators';

/**
 * Global guard. Deny by default: a handler that declares neither @Public, @Roles nor
 * @RequirePermissions is unreachable, so a forgotten decorator can never expose data.
 */
@Injectable()
export class AuthorisationGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const get = <T>(key: string) =>
      this.reflector.getAllAndOverride<T | undefined>(key, [
        context.getHandler(),
        context.getClass(),
      ]);

    if (get<boolean>(PUBLIC_KEY)) return true;

    const request = requestFrom(context);
    const { user } = request;
    if (!user) {
      if (request.authError === 'forbidden_clinic') {
        throw AppError.forbidden('You do not have access to this clinic.');
      }
      throw AppError.unauthenticated();
    }

    const roles = get<Role[]>(ROLES_KEY);
    const permissions = get<Permission[]>(PERMISSIONS_KEY);
    if (!roles && !permissions) throw AppError.forbidden();
    if (roles && !roles.includes(user.role)) throw AppError.forbidden();
    if (permissions && !permissions.every((p) => user.permissions.includes(p))) {
      throw AppError.forbidden();
    }
    if (!user.activeTenantId && !get<boolean>(CROSS_TENANT_KEY)) {
      throw AppError.forbidden('Choose a clinic first.');
    }
    return true;
  }
}
