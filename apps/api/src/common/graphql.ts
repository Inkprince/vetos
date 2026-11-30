import { type Type, type ArgumentMetadata, type PipeTransform, Injectable } from '@nestjs/common';
import {
  Field,
  type FieldMiddleware,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import type { Permission } from '@vetos/auth';
import type { AuthenticatedRequest } from '@vetos/auth/nest';
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_TYPES,
  AppError,
  INVOICE_STATUSES,
  NOTIFICATION_CHANNELS,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  SPECIES,
} from '@vetos/utils';
import { toFieldErrors } from '@vetos/validators';
import { GraphQLScalarType, Kind, type ValueNode } from 'graphql';
import type { z } from 'zod';

const enumOf = (name: string, values: readonly string[]): object => {
  const e = Object.fromEntries(values.map((v) => [v, v]));
  registerEnumType(e, { name });
  return e;
};
export const AppointmentStatusEnum = enumOf('AppointmentStatus', APPOINTMENT_STATUSES);
export const AppointmentTypeEnum = enumOf('AppointmentType', APPOINTMENT_TYPES);
export const SpeciesEnum = enumOf('Species', SPECIES);
export const InvoiceStatusEnum = enumOf('InvoiceStatus', INVOICE_STATUSES);
export const PaymentMethodEnum = enumOf('PaymentMethod', PAYMENT_METHODS);
export const PaymentKindEnum = enumOf('PaymentKind', PAYMENT_KINDS);
export const NotificationChannelEnum = enumOf('NotificationChannel', NOTIFICATION_CHANNELS);

const literal = (node: ValueNode): unknown => {
  switch (node.kind) {
    case Kind.STRING:
    case Kind.BOOLEAN:
      return node.value;
    case Kind.INT:
    case Kind.FLOAT:
      return Number(node.value);
    case Kind.LIST:
      return node.values.map(literal);
    case Kind.OBJECT:
      return Object.fromEntries(node.fields.map((f) => [f.name.value, literal(f.value)]));
    default:
      return null;
  }
};

export const JsonScalar = new GraphQLScalarType({
  name: 'JSON',
  description: 'Structured settings whose keys are validated by the service layer.',
  serialize: (v) => v,
  parseValue: (v) => v,
  parseLiteral: literal,
});

@ObjectType()
export class PageInfo {
  @Field(() => Boolean) hasNextPage: boolean;
  @Field(() => Boolean) hasPreviousPage: boolean;
  @Field(() => String, { nullable: true }) startCursor: string | null;
  @Field(() => String, { nullable: true }) endCursor: string | null;
}

@InputType()
export class PaginationInput {
  @Field(() => Int, { nullable: true }) first?: number | null;
  @Field(() => String, { nullable: true }) after?: string | null;
  @Field(() => Int, { nullable: true }) last?: number | null;
  @Field(() => String, { nullable: true }) before?: string | null;
}

@InputType('DateRangeInput')
export class DateRangeInputType {
  @Field(() => String, { description: 'YYYY-MM-DD, in the clinic timezone' }) from: string;
  @Field(() => String, { description: 'YYYY-MM-DD, inclusive' }) to: string;
}

/** Relay connection type for a node. */
export function ConnectionOf<T>(node: Type<T>, name: string) {
  @ObjectType(`${name}Edge`)
  class EdgeType {
    @Field(() => String) cursor: string;
    @Field(() => node) node: T;
  }
  @ObjectType(`${name}Connection`)
  class ConnectionType {
    @Field(() => [EdgeType]) edges: EdgeType[];
    @Field(() => PageInfo) pageInfo: PageInfo;
    @Field(() => Int) totalCount: number;
  }
  return ConnectionType;
}

/** The same Zod schema the form used, so both sides give identical messages. */
@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown, _metadata?: ArgumentMetadata): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) throw AppError.validation(toFieldErrors(result.error));
    return result.data;
  }
}

/** Field-level authorisation: the field resolves to null for anyone without the permission. */
export const visibleTo =
  (...permissions: Permission[]): FieldMiddleware =>
  async ({ context }, next) => {
    const { user } = (context as { req: AuthenticatedRequest }).req;
    return permissions.some((p) => user?.permissions.includes(p)) ? next() : null;
  };
