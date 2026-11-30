'use client';
import { Checkbox, Input, Select } from '@vetos/ui';
import { SPECIES, titleCase } from '@vetos/utils';
import type { UseFormRegister } from 'react-hook-form';

export interface PatientFieldValues {
  name: string;
  species: string;
  breed?: string | null | undefined;
  sex?: string | undefined;
  desexed?: boolean | undefined;
  dob?: string | null | undefined;
  weightKg?: number | null | undefined;
  microchip?: string | null | undefined;
  colour?: string | null | undefined;
}

export const weightValue = {
  setValueAs: (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v)),
};

/** The fields shared by the new and edit patient forms. */
export function PatientFields({
  register,
  error,
}: {
  register: UseFormRegister<PatientFieldValues>;
  error: (path: string) => string | undefined;
}) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Input label="Name" {...register('name')} error={error('name')} />
      <Select
        label="Species"
        placeholder="Choose a species"
        {...register('species')}
        error={error('species')}
        options={SPECIES.map((s) => ({ value: s, label: titleCase(s) }))}
      />
      <Input label="Breed" optional {...register('breed')} error={error('breed')} />
      <Input label="Colour" optional {...register('colour')} error={error('colour')} />
      <Select
        label="Sex"
        {...register('sex')}
        error={error('sex')}
        options={[
          { value: 'unknown', label: 'Unknown' },
          { value: 'female', label: 'Female' },
          { value: 'male', label: 'Male' },
        ]}
      />
      <Input label="Date of birth" optional type="date" {...register('dob')} error={error('dob')} />
      <Input
        label="Weight (kg)"
        optional
        type="number"
        step="0.01"
        inputMode="decimal"
        {...register('weightKg', weightValue)}
        error={error('weightKg')}
      />
      <Input
        label="Microchip"
        optional
        inputMode="numeric"
        {...register('microchip')}
        error={error('microchip')}
      />
      <Checkbox label="Desexed" {...register('desexed')} />
    </div>
  );
}
