import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { JsonScalar } from '../../common/graphql';

@ObjectType()
export class Branding {
  @Field(() => String) primaryColour: string;
  @Field(() => String, { nullable: true }) logoUrl: string | null;
  @Field(() => String, { nullable: true }) tagline: string | null;
}

@ObjectType()
export class Clinic {
  @Field(() => ID) id: string;
  @Field(() => ID) orgId: string;
  @Field(() => String) name: string;
  @Field(() => String) slug: string;
  @Field(() => String) status: string;
  @Field(() => Branding) branding: Branding;
  @Field(() => String) timezone: string;
  @Field(() => String, { nullable: true }) phone: string | null;
  @Field(() => String, { nullable: true }) address: string | null;
  tenantConfig: object;
}

@ObjectType()
export class PublicClinic {
  @Field(() => ID) id: string;
  @Field(() => String) name: string;
  @Field(() => String) slug: string;
  @Field(() => Branding) branding: Branding;
  @Field(() => String) timezone: string;
  @Field(() => String, { nullable: true }) phone: string | null;
  @Field(() => String, { nullable: true }) address: string | null;
  @Field(() => JsonScalar) openingHours: object;
}

@ObjectType()
export class Organisation {
  @Field(() => ID) id: string;
  @Field(() => String) name: string;
  @Field(() => String) subscriptionTier: string;
  @Field(() => JsonScalar) settings: object;
}

@ObjectType()
export class ResolvedSetting {
  @Field(() => String) key: string;
  @Field(() => JsonScalar, { nullable: true }) value: unknown;
  @Field(() => String, { description: 'default, group or clinic' }) source: string;
  @Field(() => Boolean) locked: boolean;
}

@ObjectType()
export class Me {
  @Field(() => ID) id: string;
  @Field(() => String) name: string;
  @Field(() => String) role: string;
  @Field(() => [String]) permissions: string[];
  @Field(() => ID, { nullable: true }) orgId: string | null;
  @Field(() => Clinic, { nullable: true }) clinic: Clinic | null;
  @Field(() => [Clinic], { description: 'Clinics this person can switch to' }) clinics: Clinic[];
}

@ObjectType()
export class UserSession {
  @Field(() => ID) id: string;
  @Field(() => String) device: string;
  @Field(() => Date) lastSeenAt: Date;
  @Field(() => Date) createdAt: Date;
  @Field(() => Boolean) current: boolean;
}

@InputType()
export class BrandingInput {
  @Field(() => String) primaryColour: string;
  @Field(() => String, { nullable: true }) logoUrl?: string | null;
  @Field(() => String, { nullable: true }) tagline?: string | null;
}

@InputType()
export class CreateClinicInput {
  @Field(() => String) name: string;
  @Field(() => String) slug: string;
  @Field(() => String) timezone: string;
  @Field(() => String, { nullable: true }) phone?: string | null;
  @Field(() => String, { nullable: true }) address?: string | null;
  @Field(() => BrandingInput, { nullable: true }) branding?: BrandingInput;
}

@InputType()
export class UpdateClinicInput {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => String, { nullable: true }) timezone?: string;
  @Field(() => String, { nullable: true }) phone?: string | null;
  @Field(() => String, { nullable: true }) address?: string | null;
  @Field(() => BrandingInput, { nullable: true }) branding?: BrandingInput;
}

@InputType('GroupSettingsInput')
export class GroupSettingsInputType {
  @Field(() => JsonScalar, { nullable: true }) values?: object;
  @Field(() => [String], { nullable: true }) locked?: string[];
}

@InputType()
export class CreateOrganisationInput {
  @Field(() => String) name: string;
  @Field(() => String, { defaultValue: 'standard' }) subscriptionTier: string;
}

@ObjectType()
export class OrganisationSummary {
  @Field(() => ID) id: string;
  @Field(() => String) name: string;
  @Field(() => String) subscriptionTier: string;
  @Field(() => Int) clinicCount: number;
}
