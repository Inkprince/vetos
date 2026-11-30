import { type ExecutionContext, SetMetadata, createParamDecorator } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import type { AuthUser } from '../claims';
import type { Permission, Role } from '../roles';

export const ROLES_KEY = 'vetos:roles';
export const PERMISSIONS_KEY = 'vetos:permissions';
export const PUBLIC_KEY = 'vetos:public';
export const CROSS_TENANT_KEY = 'vetos:cross-tenant';

/** Allows any of the listed roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
/** Requires every listed permission. */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
/** No sign-in needed. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);
/** Runs without an active clinic: group reports, platform admin and session queries. */
export const CrossTenant = () => SetMetadata(CROSS_TENANT_KEY, true);

export interface AuthenticatedRequest {
  user?: AuthUser;
  authError?: 'expired' | 'invalid' | 'revoked' | 'forbidden_clinic';
  headers: Record<string, string | string[] | undefined>;
}

export function requestFrom(context: ExecutionContext): AuthenticatedRequest {
  if (context.getType<string>() === 'graphql') {
    return GqlExecutionContext.create(context).getContext<{ req: AuthenticatedRequest }>().req;
  }
  return context.switchToHttp().getRequest<AuthenticatedRequest>();
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => requestFrom(context).user,
);
