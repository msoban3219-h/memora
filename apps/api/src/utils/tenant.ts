import type { Aggregate, Query, Schema } from 'mongoose';

/**
 * Tenant isolation as a safety net under every query.
 *
 * Any query on a model using this plugin must filter by `userId`. If a developer forgets, the query
 * throws instead of returning another user's data. Trusted background jobs that really need to look
 * across users must say so explicitly with the option `{ allTenants: true }`.
 */
export function tenantGuard(schema: Schema): void {
  const fail = (operation: string): never => {
    throw new Error(`Tenant guard: "${operation}" was called without a userId filter`);
  };

  schema.pre(
    [
      'find',
      'findOne',
      'findOneAndUpdate',
      'findOneAndDelete',
      'findOneAndReplace',
      'updateOne',
      'updateMany',
      'replaceOne',
      'deleteOne',
      'deleteMany',
      'countDocuments',
      'distinct',
    ],
    { query: true, document: false },
    function (this: Query<unknown, unknown>) {
      if (this.getOptions().allTenants) return;
      if (!this.getFilter().userId) fail((this as unknown as { op: string }).op);
    },
  );

  schema.pre('aggregate', function (this: Aggregate<unknown>) {
    if ((this.options as { allTenants?: boolean }).allTenants) return;
    const first = this.pipeline()[0] as Record<string, unknown> | undefined;
    const match = first?.$match as { userId?: unknown } | undefined;
    const vector = first?.$vectorSearch as { filter?: { userId?: unknown } } | undefined;
    const search = first?.$search as { compound?: { filter?: { equals?: { path?: string } }[] } } | undefined;
    const scoped =
      match?.userId ||
      vector?.filter?.userId ||
      search?.compound?.filter?.some((clause) => clause.equals?.path === 'userId');
    if (!scoped) fail('aggregate');
  });
}
