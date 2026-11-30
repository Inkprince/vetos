import { Inject } from '@nestjs/common';
import {
  Args,
  Context,
  ID,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { RequirePermissions } from '@vetos/auth/nest';
import type { StoragePort } from '@vetos/jobs';
import {
  type CreatePatientInput,
  type OwnerInput,
  type UpdatePatientInput,
  createPatientSchema,
  ownerSchema,
  updatePatientSchema,
} from '@vetos/validators';
import { PaginationInput, ZodPipe, visibleTo } from '../../common/graphql';
import type { GraphQLContext } from '../../common/loaders';
import { STORAGE } from '../../common/tokens';
import { Attachment, LabResult, Vaccination } from '../medical/medical.types';
import { PatientsService } from './patients.service';
import {
  CreatePatientInputType,
  Owner,
  OwnerConnection,
  OwnerInputType,
  Patient,
  PatientConnection,
  UpdatePatientInputType,
} from './patients.types';

@Resolver(() => Patient)
export class PatientsResolver {
  constructor(
    @Inject(PatientsService) private readonly patients: PatientsService,
    @Inject(STORAGE) private readonly storage: StoragePort,
  ) {}

  @RequirePermissions('patients:read')
  @Query(() => PatientConnection, { name: 'patients' })
  list(
    @Args('search', { type: () => String, nullable: true }) search: string | null,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.patients.search(search, pagination ?? {});
  }

  @RequirePermissions('patients:read')
  @Query(() => Patient)
  patient(@Args('id', { type: () => ID }) id: string) {
    return this.patients.view(id);
  }

  @RequirePermissions('patients:write')
  @Mutation(() => Patient)
  createPatient(
    @Args('input', { type: () => CreatePatientInputType }, new ZodPipe(createPatientSchema))
    input: CreatePatientInput,
  ) {
    return this.patients.create(input);
  }

  @RequirePermissions('patients:write')
  @Mutation(() => Patient)
  updatePatient(
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdatePatientInputType }, new ZodPipe(updatePatientSchema))
    input: UpdatePatientInput,
  ) {
    return this.patients.update(id, input);
  }

  @RequirePermissions('patients:write', 'records:read')
  @Mutation(() => Boolean)
  deletePatient(@Args('id', { type: () => ID }) id: string) {
    return this.patients.remove(id);
  }

  @ResolveField(() => Owner, { nullable: true })
  owner(@Parent() p: Patient, @Context() { loaders }: GraphQLContext) {
    return loaders.owner.load(p.ownerId);
  }

  @ResolveField(() => [Vaccination])
  vaccinations(@Parent() p: Patient, @Context() { loaders }: GraphQLContext) {
    return loaders.vaccinationsByPatient.load(p.id);
  }

  @ResolveField(() => [LabResult], { nullable: true, middleware: [visibleTo('records:read')] })
  labResults(@Parent() p: Patient, @Context() { loaders }: GraphQLContext) {
    return loaders.labResultsByPatient.load(p.id);
  }

  @ResolveField(() => [Attachment], { nullable: true, middleware: [visibleTo('records:read')] })
  attachments(@Parent() p: Patient, @Context() { loaders }: GraphQLContext) {
    return loaders.attachmentsByPatient.load(p.id);
  }

  @ResolveField(() => String, { nullable: true, description: 'Signed and short-lived' })
  photoUrl(@Parent() p: Patient) {
    return p.photoKey ? this.storage.signDownload(p.photoKey, `${p.name}.jpg`, 'image/jpeg') : null;
  }
}

@Resolver(() => Owner)
export class OwnersResolver {
  constructor(@Inject(PatientsService) private readonly patients: PatientsService) {}

  @RequirePermissions('patients:read')
  @Query(() => OwnerConnection, { name: 'owners' })
  list(
    @Args('search', { type: () => String, nullable: true }) search: string | null,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.patients.owners(search, pagination ?? {});
  }

  @RequirePermissions('patients:read')
  @Query(() => Owner)
  owner(@Args('id', { type: () => ID }) id: string) {
    return this.patients.owner(id);
  }

  @RequirePermissions('patients:write')
  @Mutation(() => Owner)
  createOwner(
    @Args('input', { type: () => OwnerInputType }, new ZodPipe(ownerSchema)) input: OwnerInput,
  ) {
    return this.patients.createOwner(input);
  }

  @RequirePermissions('patients:write')
  @Mutation(() => Owner)
  updateOwner(
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => OwnerInputType }, new ZodPipe(ownerSchema)) input: OwnerInput,
  ) {
    return this.patients.updateOwner(id, input);
  }

  @ResolveField('patients', () => [Patient])
  ownerPatients(@Parent() o: Owner, @Context() { loaders }: GraphQLContext) {
    return loaders.patientsByOwner.load(o.id);
  }
}
