import { Field, Float, ID, InputType, ObjectType } from '@nestjs/graphql';
import { ConnectionOf, SpeciesEnum, visibleTo } from '../../common/graphql';

@ObjectType()
export class Owner {
  @Field(() => ID) id: string;
  userId: string;
  @Field(() => String) fullName: string;
  @Field(() => String, {
    nullable: true,
    middleware: [visibleTo('patients:read', 'portal:access')],
  })
  email: string | null;
  @Field(() => String, {
    nullable: true,
    middleware: [visibleTo('patients:read', 'portal:access')],
  })
  phone: string | null;
  @Field(() => String, {
    nullable: true,
    middleware: [visibleTo('patients:read', 'portal:access')],
  })
  address: string | null;
}

@ObjectType()
export class Patient {
  @Field(() => ID) id: string;
  ownerId: string;
  @Field(() => String) name: string;
  @Field(() => SpeciesEnum) species: string;
  @Field(() => String, { nullable: true }) breed: string | null;
  @Field(() => String) sex: string;
  @Field(() => Boolean) desexed: boolean;
  @Field(() => String, { nullable: true }) dob: string | null;
  @Field(() => Float, { nullable: true }) weightKg: number | null;
  @Field(() => String, { nullable: true }) microchip: string | null;
  @Field(() => String, { nullable: true }) colour: string | null;
  @Field(() => [String]) allergies: string[];
  photoKey: string | null;
  @Field(() => Date) createdAt: Date;
}

@ObjectType()
export class PatientConnection extends ConnectionOf(Patient, 'Patient') {}
@ObjectType()
export class OwnerConnection extends ConnectionOf(Owner, 'Owner') {}

@InputType('PetProfileInput')
export class PetProfileInputType {
  @Field(() => String) name: string;
  @Field(() => SpeciesEnum) species: string;
  @Field(() => String, { nullable: true }) breed?: string | null;
  @Field(() => String, { nullable: true }) sex?: string;
  @Field(() => Boolean, { nullable: true }) desexed?: boolean;
  @Field(() => String, { nullable: true }) dob?: string | null;
  @Field(() => Float, { nullable: true }) weightKg?: number | null;
  @Field(() => String, { nullable: true }) microchip?: string | null;
  @Field(() => String, { nullable: true }) colour?: string | null;
}

@InputType('CreatePatientInput')
export class CreatePatientInputType extends PetProfileInputType {
  @Field(() => ID) ownerId: string;
  @Field(() => [String], { nullable: true }) allergies?: string[];
}

@InputType('UpdatePatientInput')
export class UpdatePatientInputType {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => SpeciesEnum, { nullable: true }) species?: string;
  @Field(() => String, { nullable: true }) breed?: string | null;
  @Field(() => String, { nullable: true }) sex?: string;
  @Field(() => Boolean, { nullable: true }) desexed?: boolean;
  @Field(() => String, { nullable: true }) dob?: string | null;
  @Field(() => Float, { nullable: true }) weightKg?: number | null;
  @Field(() => String, { nullable: true }) microchip?: string | null;
  @Field(() => String, { nullable: true }) colour?: string | null;
  @Field(() => [String], { nullable: true }) allergies?: string[];
}

@InputType('OwnerInput')
export class OwnerInputType {
  @Field(() => String) fullName: string;
  @Field(() => String) email: string;
  @Field(() => String) phone: string;
  @Field(() => String, { nullable: true }) address?: string | null;
}
