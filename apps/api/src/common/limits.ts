import {
  type ASTVisitor,
  type DocumentNode,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';

export interface LimitOptions {
  maxDepth: number;
  maxFields: number;
}

interface Measure {
  depth: number;
  fields: number;
}

/** Depth and size of an operation with fragments expanded. A fragment cycle is left to the spec rule. */
export function measure(document: DocumentNode): Measure {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const d of document.definitions)
    if (d.kind === Kind.FRAGMENT_DEFINITION) fragments.set(d.name.value, d);

  const visit = (set: SelectionSetNode | undefined, seen: ReadonlySet<string>): Measure => {
    let depth = 0;
    let fields = 0;
    for (const s of set?.selections ?? []) {
      let inner: Measure;
      if (s.kind === Kind.FIELD) {
        inner = visit(s.selectionSet, seen);
        inner = { depth: inner.depth + 1, fields: inner.fields + 1 };
      } else if (s.kind === Kind.INLINE_FRAGMENT) {
        inner = visit(s.selectionSet, seen);
      } else {
        const name = s.name.value;
        inner = seen.has(name)
          ? { depth: 0, fields: 0 }
          : visit(fragments.get(name)?.selectionSet, new Set([...seen, name]));
      }
      depth = Math.max(depth, inner.depth);
      fields += inner.fields;
      if (fields > 10_000) break;
    }
    return { depth, fields };
  };

  let total: Measure = { depth: 0, fields: 0 };
  for (const d of document.definitions) {
    if (d.kind !== Kind.OPERATION_DEFINITION) continue;
    const m = visit(d.selectionSet, new Set());
    total = { depth: Math.max(total.depth, m.depth), fields: total.fields + m.fields };
  }
  return total;
}

export const operationLimits =
  (o: LimitOptions) =>
  (context: ValidationContext): ASTVisitor => ({
    Document(document) {
      const m = measure(document);
      if (m.depth > o.maxDepth)
        context.reportError(new GraphQLError(`Query is too deep (${m.depth} > ${o.maxDepth}).`));
      if (m.fields > o.maxFields)
        context.reportError(
          new GraphQLError(`Query is too large (${m.fields} > ${o.maxFields} fields).`),
        );
    },
  });
