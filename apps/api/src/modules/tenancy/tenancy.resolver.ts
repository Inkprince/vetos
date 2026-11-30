import { Inject } from '@nestjs/common';
import { Args, ID, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { type AuthUser, ROLES } from '@vetos/auth';
import { CrossTenant, CurrentUser, Public, RequirePermissions, Roles } from '@vetos/auth/nest';
import { DEFAULT_SETTINGS, type SettingKey } from '@vetos/utils';
import {
  type ClinicSettingsInput,
  type CreateTenantInput,
  type GroupSettingsInput,
  type UpdateTenantInput,
  clinicSettingsSchema,
  createTenantSchema,
  groupSettingsSchema,
  updateTenantSchema,
} from '@vetos/validators';
import { JsonScalar, ZodPipe } from '../../common/graphql';
import { TenancyService } from './tenancy.service';
import {
  Branding,
  Clinic,
  CreateClinicInput,
  CreateOrganisationInput,
  GroupSettingsInputType,
  Me,
  Organisation,
  OrganisationSummary,
  PublicClinic,
  ResolvedSetting,
  UpdateClinicInput,
  UserSession,
} from './tenancy.types';

@Resolver(() => Clinic)
export class TenancyResolver {
  constructor(@Inject(TenancyService) private readonly tenancy: TenancyService) {}

  @ResolveField(() => Branding)
  branding(@Parent() clinic: Clinic): Branding {
    const b = clinic.branding as Partial<Branding>;
    return {
      primaryColour: b.primaryColour ?? '#0f6b5c',
      logoUrl: b.logoUrl ?? null,
      tagline: b.tagline ?? null,
    };
  }

  @Roles(...ROLES)
  @CrossTenant()
  @Query(() => Me)
  me(@CurrentUser() user: AuthUser) {
    return this.tenancy.me(user);
  }

  @Public()
  @Query(() => PublicClinic)
  publicClinic(@Args('slug', { type: () => String }) slug: string) {
    return this.tenancy.publicClinic(slug);
  }

  @Public()
  @Query(() => [PublicClinic])
  publicClinics() {
    return this.tenancy.publicClinics();
  }

  @RequirePermissions('clinic:manage')
  @Query(() => Clinic)
  clinic() {
    return this.tenancy.current();
  }

  @RequirePermissions('clinic:manage')
  @Query(() => [ResolvedSetting])
  clinicSettings() {
    return this.tenancy.describeSettings();
  }

  @RequirePermissions('clinic:manage')
  @Mutation(() => Clinic)
  updateClinic(
    @Args('input', { type: () => UpdateClinicInput }, new ZodPipe(updateTenantSchema))
    input: UpdateTenantInput,
  ) {
    return this.tenancy.updateClinic(input);
  }

  @RequirePermissions('clinic:manage')
  @Mutation(() => [ResolvedSetting])
  updateClinicSettings(
    @Args('values', { type: () => JsonScalar }, new ZodPipe(clinicSettingsSchema))
    values: ClinicSettingsInput,
    @Args('reset', {
      type: () => [String],
      nullable: true,
      description: 'Keys to return to the group value',
    })
    reset: string[] | null,
  ) {
    return this.tenancy.updateSettings(
      values,
      (reset ?? []).filter((k): k is SettingKey => k in DEFAULT_SETTINGS),
    );
  }

  @RequirePermissions('org:manage')
  @CrossTenant()
  @Query(() => Organisation)
  organisation(
    @CurrentUser() user: AuthUser,
    @Args('orgId', { type: () => ID, nullable: true }) orgId: string | null,
  ) {
    return this.tenancy.organisation(user, orgId);
  }

  @RequirePermissions('org:manage')
  @CrossTenant()
  @Query(() => [Clinic])
  organisationClinics(
    @CurrentUser() user: AuthUser,
    @Args('orgId', { type: () => ID, nullable: true }) orgId: string | null,
  ) {
    return this.tenancy.orgClinics(user, orgId);
  }

  @RequirePermissions('org:manage')
  @CrossTenant()
  @Mutation(() => Organisation)
  updateGroupSettings(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => GroupSettingsInputType }, new ZodPipe(groupSettingsSchema))
    input: GroupSettingsInput,
    @Args('orgId', { type: () => ID, nullable: true }) orgId: string | null,
  ) {
    return this.tenancy.updateGroupSettings(user, orgId, input);
  }

  @RequirePermissions('org:manage')
  @CrossTenant()
  @Mutation(() => Clinic)
  createClinic(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => CreateClinicInput }, new ZodPipe(createTenantSchema))
    input: CreateTenantInput,
    @Args('orgId', { type: () => ID, nullable: true }) orgId: string | null,
  ) {
    return this.tenancy.createClinic(user, orgId, input);
  }

  @RequirePermissions('org:manage')
  @CrossTenant()
  @Mutation(() => Clinic)
  suspendClinic(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.tenancy.setClinicStatus(user, id, 'suspended');
  }

  @RequirePermissions('org:manage')
  @CrossTenant()
  @Mutation(() => Clinic)
  activateClinic(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.tenancy.setClinicStatus(user, id, 'active');
  }

  @RequirePermissions('platform:manage')
  @CrossTenant()
  @Query(() => [OrganisationSummary])
  organisations() {
    return this.tenancy.organisations();
  }

  @RequirePermissions('platform:manage')
  @CrossTenant()
  @Mutation(() => OrganisationSummary)
  createOrganisation(
    @Args('input', { type: () => CreateOrganisationInput }) input: CreateOrganisationInput,
  ) {
    return this.tenancy.createOrganisation(input.name, input.subscriptionTier);
  }

  @Roles(...ROLES)
  @CrossTenant()
  @Query(() => [UserSession])
  mySessions(@CurrentUser() user: AuthUser) {
    return this.tenancy.sessions(user);
  }

  @Roles(...ROLES)
  @CrossTenant()
  @Mutation(() => Int)
  revokeOtherSessions(@CurrentUser() user: AuthUser) {
    return this.tenancy.revokeOtherSessions(user);
  }
}
