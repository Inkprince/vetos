'use client';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { zodResolver } from '@hookform/resolvers/zod';
import { type FormEvent, useState } from 'react';
import { type DefaultValues, type FieldValues, type UseFormReturn, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { type GqlMutationOptions, applyServerErrors, useGqlMutation } from './hooks';

export interface MutationFormOptions<
  S extends z.ZodType<FieldValues, FieldValues>,
  TData,
  TVariables,
> {
  schema: S;
  defaults: DefaultValues<z.input<S>>;
  document: TypedDocumentNode<TData, TVariables>;
  variables: (values: z.output<S>) => TVariables;
  invalidates?: GqlMutationOptions<TData, TVariables>['invalidates'];
  optimistic?: GqlMutationOptions<TData, TVariables>['optimistic'];
  onDone?: (data: TData) => void;
}

export interface MutationForm<S extends z.ZodType<FieldValues, FieldValues>> {
  form: UseFormReturn<z.input<S>, unknown, z.output<S>>;
  /** Message for a field, by dotted path. */
  error: (path: string) => string | undefined;
  /** A problem that belongs to no single field. */
  formError: string | null;
  pending: boolean;
  onSubmit: (event: FormEvent) => void;
  reset: () => void;
}

/**
 * The one form pattern: a shared Zod schema on the client, the same schema on the server, and server
 * errors placed beside the field they belong to.
 */
export function useMutationForm<S extends z.ZodType<FieldValues, FieldValues>, TData, TVariables>(
  o: MutationFormOptions<S, TData, TVariables>,
): MutationForm<S> {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<S>, unknown, z.output<S>>({
    // The resolver's overloads cannot see through a generic schema; its types are fixed by `S` above.
    resolver: zodResolver(o.schema as never) as never,
    defaultValues: o.defaults,
  });
  const { errors } = form.formState;
  const mutation = useGqlMutation(o.document, {
    ...(o.invalidates ? { invalidates: o.invalidates } : {}),
    ...(o.optimistic ? { optimistic: o.optimistic } : {}),
    onSuccess: (data) => o.onDone?.(data),
    onError: (e) => setFormError(applyServerErrors(e, form, Object.keys(form.getValues()))),
  });

  return {
    form,
    formError,
    pending: mutation.isPending,
    error: (path) => {
      let node: unknown = errors;
      for (const key of path.split('.')) {
        node =
          node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined;
      }
      const message =
        node && typeof node === 'object' ? (node as { message?: unknown }).message : undefined;
      return typeof message === 'string' ? message : undefined;
    },
    onSubmit: (event) => {
      setFormError(null);
      void form.handleSubmit((values) => mutation.mutate(o.variables(values)))(event);
    },
    reset: () => {
      form.reset();
      setFormError(null);
    },
  };
}
