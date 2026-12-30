import type { Request, RequestHandler, Response, Router } from 'express';
import type { z } from 'zod';
import { authenticate } from '../middleware/auth.js';
import { AppError } from './errors.js';

type Schema = z.ZodType;
type Out<S> = S extends Schema ? z.output<S> : undefined;

interface RouteConfig<B, Q, P> {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  summary: string;
  /** Defaults to true: a route is private unless it says otherwise. */
  auth?: boolean;
  body?: B;
  query?: Q;
  params?: P;
  response?: Schema;
  status?: number;
  use?: RequestHandler[];
  /** Content type when the endpoint does not return JSON. */
  produces?: string;
  upload?: boolean;
}

interface Context<B, Q, P> {
  req: Request;
  res: Response;
  userId: string;
  sessionId: string;
  body: Out<B>;
  query: Out<Q>;
  params: Out<P>;
}

export class Page<T> {
  constructor(
    readonly items: T[],
    readonly nextCursor: string | null,
  ) {}
}

export interface DocumentedRoute {
  tag: string;
  fullPath: string;
  config: RouteConfig<Schema | undefined, Schema | undefined, Schema | undefined>;
}
export const documentedRoutes: DocumentedRoute[] = [];

function parse(schema: Schema | undefined, value: unknown, where: string): unknown {
  if (!schema) return undefined;
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const details = result.error.issues.map((issue) => ({
    path: issue.path.join('.') || where,
    message: issue.message,
  }));
  throw new AppError(422, 'VALIDATION_ERROR', details[0]?.message ?? 'Invalid request', details);
}

/**
 * Declares an endpoint once. The same schemas validate the request, type the handler and generate the
 * OpenAPI document, so the documentation cannot drift from the code.
 */
export function createRoutes(router: Router, tag: string, prefix: string) {
  return function route<
    B extends Schema | undefined = undefined,
    Q extends Schema | undefined = undefined,
    P extends Schema | undefined = undefined,
  >(config: RouteConfig<B, Q, P>, handler: (ctx: Context<B, Q, P>) => Promise<unknown>): void {
    documentedRoutes.push({ tag, fullPath: `${prefix}${config.path}`, config });
    const guards = config.auth === false ? [] : [authenticate];
    router[config.method](
      config.path,
      ...guards,
      ...(config.use ?? []),
      async (req: Request, res: Response) => {
        const data = await handler({
          req,
          res,
          userId: req.auth?.userId ?? '',
          sessionId: req.auth?.sessionId ?? '',
          body: parse(config.body, req.body ?? {}, 'body') as Out<B>,
          query: parse(config.query, req.query, 'query') as Out<Q>,
          params: parse(config.params, req.params, 'params') as Out<P>,
        });
        if (res.headersSent) return;
        if (data === undefined) {
          res.status(204).end();
        } else if (data instanceof Page) {
          res
            .status(config.status ?? 200)
            .json({ success: true, data: data.items, meta: { nextCursor: data.nextCursor } });
        } else {
          res.status(config.status ?? 200).json({ success: true, data });
        }
      },
    );
  };
}
