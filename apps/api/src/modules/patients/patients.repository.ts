import { Injectable } from '@nestjs/common';
import type { PageArgs } from '@vetos/utils';
import type { CreatePatientInput, PetProfileInput } from '@vetos/validators';
import { Repository } from '../../common/repository';
import type { Patient } from './patients.types';

const PATIENT = `p.id, p.owner_id, p.name, p.species, p.breed, p.sex, p.desexed, p.dob, p.weight_kg,
  p.microchip, p.colour, p.allergies, p.photo_key, p.created_at`;

export interface OwnerRow {
  id: string;
  userId: string;
  fullName: string;
  emailEnc: string;
  phoneEnc: string | null;
  addressEnc: string | null;
}
const OWNER = 'o.id, o.user_id, u.full_name, u.email_enc, o.phone_enc, o.address_enc';
const OWNER_FROM = 'owners o JOIN users u ON u.id = o.user_id';

const COLUMNS: Record<string, string> = {
  name: 'name',
  species: 'species',
  breed: 'breed',
  sex: 'sex',
  desexed: 'desexed',
  dob: 'dob',
  weightKg: 'weight_kg',
  microchip: 'microchip',
  colour: 'colour',
  allergies: 'allergies',
};

@Injectable()
export class PatientsRepository extends Repository {
  search(search: string | null, page: PageArgs) {
    const where = ['p.deleted_at IS NULL'];
    const params: string[] = [];
    if (search?.trim()) {
      params.push(search.trim().replace(/[\\%_]/g, '\\$&'));
      where.push(`(p.name ILIKE '%' || $1 || '%' OR p.microchip LIKE $1 || '%' OR EXISTS (
        SELECT 1 FROM owners o JOIN users u ON u.id = o.user_id
        WHERE o.id = p.owner_id AND u.full_name ILIKE '%' || $1 || '%'))`);
    }
    return this.page<Patient>(
      {
        select: PATIENT,
        from: 'patients p',
        where,
        params,
        sort: { expression: 'lower(p.name)', cast: 'text', direction: 'ASC' },
        idColumn: 'p.id',
      },
      page,
    );
  }

  find(id: string): Promise<Patient> {
    return this.required(
      'Patient',
      `SELECT ${PATIENT} FROM patients p WHERE p.id = $1 AND p.deleted_at IS NULL`,
      [id],
    );
  }

  byIdsIncludingDeleted(ids: readonly string[]) {
    return this.byIds<Patient>(
      ids,
      `SELECT ${PATIENT} FROM patients p WHERE p.id = ANY($1::uuid[])`,
    );
  }

  byOwners(ownerIds: readonly string[]): Promise<Patient[][]> {
    return this.groupedBy<Patient>(
      ownerIds,
      `SELECT ${PATIENT} FROM patients p WHERE p.owner_id = ANY($1::uuid[]) AND p.deleted_at IS NULL ORDER BY p.name`,
      'ownerId',
    );
  }

  insert(i: Omit<CreatePatientInput, 'allergies'> & { allergies: string[] }): Promise<Patient> {
    return this.first(
      `INSERT INTO patients AS p (tenant_id, owner_id, name, species, breed, sex, desexed, dob, weight_kg, microchip, colour, allergies)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ${PATIENT}`,
      [
        this.db.tenantId,
        i.ownerId,
        i.name,
        i.species,
        i.breed,
        i.sex,
        i.desexed,
        i.dob,
        i.weightKg,
        i.microchip,
        i.colour,
        i.allergies,
      ],
    );
  }

  /** Column names come from the fixed map above; only values are caller-supplied. */
  update(id: string, patch: Partial<PetProfileInput & { allergies: string[] }>): Promise<Patient> {
    const sets: string[] = [];
    const params: (string | number | boolean | string[] | null)[] = [id];
    for (const [key, value] of Object.entries(patch)) {
      const column = COLUMNS[key];
      if (!column || value === undefined) continue;
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    }
    if (sets.length === 0) return this.find(id);
    return this.required(
      'Patient',
      `UPDATE patients p SET ${sets.join(', ')} WHERE p.id = $1 AND p.deleted_at IS NULL RETURNING ${PATIENT}`,
      params,
    );
  }

  async setWeight(id: string, weightKg: number): Promise<void> {
    await this.db.query('UPDATE patients SET weight_kg = $2 WHERE id = $1', [id, weightKg]);
  }

  async softDelete(id: string): Promise<void> {
    await this.required(
      'Patient',
      'UPDATE patients SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING id',
      [id],
    );
  }

  hasUpcoming(id: string) {
    return this.one(
      `SELECT 1 FROM appointments WHERE patient_id = $1 AND start_time > now() AND deleted_at IS NULL
         AND status IN ('scheduled', 'confirmed') LIMIT 1`,
      [id],
    );
  }

  owners(search: string | null, emailHash: string | null, page: PageArgs) {
    const where = ['o.deleted_at IS NULL'];
    const params: string[] = [];
    if (search?.trim()) {
      params.push(search.trim().replace(/[\\%_]/g, '\\$&'));
      let clause = `u.full_name ILIKE '%' || $1 || '%'`;
      if (emailHash) {
        params.push(emailHash);
        clause = `(${clause} OR u.email_hash = $2)`;
      }
      where.push(clause);
    }
    return this.page<OwnerRow>(
      {
        select: OWNER,
        from: OWNER_FROM,
        where,
        params,
        sort: { expression: 'lower(u.full_name)', cast: 'text', direction: 'ASC' },
        idColumn: 'o.id',
      },
      page,
    );
  }

  owner(id: string): Promise<OwnerRow> {
    return this.required(
      'Owner',
      `SELECT ${OWNER} FROM ${OWNER_FROM} WHERE o.id = $1 AND o.deleted_at IS NULL`,
      [id],
    );
  }

  ownerByUser(userId: string): Promise<OwnerRow> {
    return this.required(
      'Owner',
      `SELECT ${OWNER} FROM ${OWNER_FROM} WHERE o.user_id = $1 AND o.deleted_at IS NULL`,
      [userId],
    );
  }

  ownersByIds(ids: readonly string[]) {
    return this.byIds<OwnerRow>(
      ids,
      `SELECT ${OWNER} FROM ${OWNER_FROM} WHERE o.id = ANY($1::uuid[])`,
    );
  }

  async insertOwner(o: {
    fullName: string;
    emailEnc: string;
    emailHash: string;
    phoneEnc: string | null;
    addressEnc: string | null;
  }) {
    const user = await this.first<{ id: string }>(
      `INSERT INTO users (tenant_id, org_id, role, full_name, email_enc, email_hash)
       SELECT t.id, t.org_id, 'pet_owner', $2, $3, $4 FROM tenants t WHERE t.id = $1 RETURNING id`,
      [this.db.tenantId, o.fullName, o.emailEnc, o.emailHash],
    );
    const owner = await this.first<{ id: string }>(
      'INSERT INTO owners (tenant_id, user_id, phone_enc, address_enc) VALUES ($1, $2, $3, $4) RETURNING id',
      [this.db.tenantId, user.id, o.phoneEnc, o.addressEnc],
    );
    return this.owner(owner.id);
  }

  async updateOwner(
    owner: OwnerRow,
    o: {
      fullName: string;
      emailEnc: string;
      emailHash: string;
      phoneEnc: string | null;
      addressEnc: string | null;
    },
  ) {
    await this.db.query(
      'UPDATE users SET full_name = $2, email_enc = $3, email_hash = $4 WHERE id = $1',
      [owner.userId, o.fullName, o.emailEnc, o.emailHash],
    );
    await this.db.query('UPDATE owners SET phone_enc = $2, address_enc = $3 WHERE id = $1', [
      owner.id,
      o.phoneEnc,
      o.addressEnc,
    ]);
    return this.owner(owner.id);
  }
}
