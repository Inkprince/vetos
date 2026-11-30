import { Inject, Injectable } from '@nestjs/common';
import { Database } from '@vetos/db';
import type { JobQueuePort } from '@vetos/jobs';
import { AppError, type Connection, type PageArgs } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import type { CreatePatientInput, OwnerInput, UpdatePatientInput } from '@vetos/validators';
import { CIPHER, DATABASE, JOB_QUEUE } from '../../common/tokens';
import { AuditService } from '../audit/audit.module';
import { type OwnerRow, PatientsRepository } from './patients.repository';
import type { Owner, Patient } from './patients.types';

@Injectable()
export class PatientsService {
  constructor(
    @Inject(PatientsRepository) private readonly repository: PatientsRepository,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CIPHER) private readonly cipher: FieldCipher,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
  ) {}

  presentOwner(row: OwnerRow): Owner {
    return {
      id: row.id,
      userId: row.userId,
      fullName: row.fullName,
      email: this.cipher.decrypt(row.emailEnc),
      phone: this.cipher.decryptNullable(row.phoneEnc),
      address: this.cipher.decryptNullable(row.addressEnc),
    };
  }

  private sealOwner(i: OwnerInput) {
    return {
      fullName: i.fullName,
      emailEnc: this.cipher.encrypt(i.email),
      emailHash: this.cipher.blindIndex(i.email),
      phoneEnc: this.cipher.encryptNullable(i.phone),
      addressEnc: this.cipher.encryptNullable(i.address),
    };
  }

  search(search: string | null, page: PageArgs): Promise<Connection<Patient>> {
    return this.repository.search(search, page);
  }

  /** Opening a record is itself an audited event. */
  async view(id: string): Promise<Patient> {
    return this.db.transaction(async () => {
      const patient = await this.repository.find(id);
      await this.audit.record('view', 'patient', id);
      return patient;
    });
  }

  find(id: string): Promise<Patient> {
    return this.repository.find(id);
  }

  byOwner(ownerId: string): Promise<Patient[]> {
    return this.repository.byOwners([ownerId]).then((groups) => groups[0] ?? []);
  }

  async create(input: CreatePatientInput): Promise<Patient> {
    return this.db.transaction(async () => {
      await this.repository.owner(input.ownerId);
      const patient = await this.repository.insert(input);
      await this.audit.record('create', 'patient', patient.id, { species: patient.species });
      return patient;
    });
  }

  async update(id: string, patch: UpdatePatientInput): Promise<Patient> {
    return this.db.transaction(async () => {
      const before = await this.repository.find(id);
      const after = await this.repository.update(id, patch);
      await this.audit.record('update', 'patient', id, AuditService.diff(before, patch));
      return after;
    });
  }

  async remove(id: string): Promise<boolean> {
    await this.db.transaction(async () => {
      if (await this.repository.hasUpcoming(id)) {
        throw AppError.validation('Cancel this patient’s upcoming appointments first.');
      }
      await this.repository.softDelete(id);
      await this.audit.record('delete', 'patient', id);
    });
    return true;
  }

  async owners(search: string | null, page: PageArgs): Promise<Connection<Owner>> {
    const hash = search?.includes('@') ? this.cipher.blindIndex(search) : null;
    const connection = await this.repository.owners(search, hash, page);
    return {
      ...connection,
      edges: connection.edges.map((e) => ({ ...e, node: this.presentOwner(e.node) })),
    };
  }

  async owner(id: string): Promise<Owner> {
    return this.presentOwner(await this.repository.owner(id));
  }

  async ownerByUser(userId: string): Promise<Owner> {
    return this.presentOwner(await this.repository.ownerByUser(userId));
  }

  async createOwner(input: OwnerInput): Promise<Owner> {
    return this.db.transaction(async () => {
      const owner = await this.repository.insertOwner(this.sealOwner(input));
      await this.audit.record('create', 'owner', owner.id);
      const { tenantId } = this.db;
      await this.db.afterCommit(() =>
        this.queue.enqueue('crm.syncOwner', { tenantId, ownerId: owner.id }),
      );
      return this.presentOwner(owner);
    });
  }

  async updateOwner(id: string, input: OwnerInput): Promise<Owner> {
    return this.db.transaction(async () => {
      const before = await this.repository.owner(id);
      const after = await this.repository.updateOwner(before, this.sealOwner(input));
      await this.audit.record('update', 'owner', id, { fields: Object.keys(input) });
      const { tenantId } = this.db;
      await this.db.afterCommit(() =>
        this.queue.enqueue('crm.syncOwner', { tenantId, ownerId: id }),
      );
      return this.presentOwner(after);
    });
  }
}
