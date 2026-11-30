'use client';
import {
  type MyPetQuery,
  AddMyPetDocument,
  MyPetDocument,
  PortalHomeDocument,
  UpdateMyPetDocument,
} from '@vetos/graphql-schema';
import { type MutationForm, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import { SPECIES, titleCase } from '@vetos/utils';
import { petProfileSchema } from '@vetos/validators';
import { useRouter } from 'next/navigation';
import { BackLink } from '@/components/common';

export type Pet = MyPetQuery['myPet'];

function Fields({ f }: { f: MutationForm<typeof petProfileSchema> }) {
  const { register } = f.form;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Input label="Name" {...register('name')} error={f.error('name')} />
      <Select
        label="Species"
        placeholder="Choose a species"
        {...register('species')}
        error={f.error('species')}
        options={SPECIES.map((s) => ({ value: s, label: titleCase(s) }))}
      />
      <Input label="Breed" optional {...register('breed')} error={f.error('breed')} />
      <Input label="Colour" optional {...register('colour')} error={f.error('colour')} />
      <Select
        label="Sex"
        {...register('sex')}
        options={[
          { value: 'unknown', label: 'Not sure' },
          { value: 'female', label: 'Female' },
          { value: 'male', label: 'Male' },
        ]}
      />
      <Input
        label="Date of birth"
        optional
        type="date"
        {...register('dob')}
        error={f.error('dob')}
      />
      <Input
        label="Weight (kg)"
        optional
        type="number"
        step="0.1"
        inputMode="decimal"
        {...register('weightKg', {
          setValueAs: (v) => (v === '' || v === null ? null : Number(v)),
        })}
        error={f.error('weightKg')}
      />
      <Input
        label="Microchip number"
        optional
        inputMode="numeric"
        {...register('microchip')}
        error={f.error('microchip')}
      />
      <Checkbox label="Desexed" {...register('desexed')} />
    </div>
  );
}

export function NewPetScreen() {
  const router = useRouter();
  const toast = useToast();
  const f = useMutationForm({
    schema: petProfileSchema,
    defaults: {
      name: '',
      breed: '',
      sex: 'unknown',
      desexed: false,
      dob: '',
      weightKg: null,
      microchip: '',
      colour: '',
    },
    document: AddMyPetDocument,
    variables: (input) => ({ input }),
    invalidates: [PortalHomeDocument],
    onDone: ({ addMyPet }) => {
      toast.success('Pet added.');
      router.push(`/book?pet=${addMyPet.id}`);
    },
  });
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add a pet" back={<BackLink href="/pets">Pets</BackLink>} />
      <Card>
        <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
          {f.formError && <Alert tone="bad">{f.formError}</Alert>}
          <Fields f={f} />
          <Button type="submit" loading={f.pending} className="self-start">
            Add pet
          </Button>
        </form>
      </Card>
    </div>
  );
}

export function EditPetDialog({ pet: p, onClose }: { pet: Pet; onClose: () => void }) {
  const toast = useToast();
  const f = useMutationForm({
    schema: petProfileSchema,
    defaults: {
      name: p.name,
      species: p.species,
      breed: p.breed ?? '',
      sex: p.sex as 'male',
      desexed: p.desexed,
      dob: p.dob ?? '',
      weightKg: p.weightKg,
      microchip: p.microchip ?? '',
      colour: p.colour ?? '',
    },
    document: UpdateMyPetDocument,
    variables: (input) => ({ id: p.id, input }),
    invalidates: [MyPetDocument, PortalHomeDocument],
    onDone: () => {
      toast.success('Details saved.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${p.name}`}
      footer={
        <Button type="submit" form="pet" loading={f.pending}>
          Save details
        </Button>
      }
    >
      <form id="pet" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Fields f={f} />
      </form>
    </Modal>
  );
}
