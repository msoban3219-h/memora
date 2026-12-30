import { z } from 'zod';
import { documentedRoutes } from './utils/route.js';

const toSchema = (schema: z.ZodType, io: 'input' | 'output') => {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io, unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return json;
};
const parameters = (schema: z.ZodType | undefined, where: 'path' | 'query') => {
  if (!schema) return [];
  const json = toSchema(schema, 'input') as { properties?: Record<string, unknown>; required?: string[] };
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    name,
    in: where,
    required: where === 'path' || (json.required?.includes(name) ?? false),
    schema: property,
  }));
};

/** Built from the same route declarations that Express uses. */
export function buildOpenApi(serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const { tag, fullPath, config } of documentedRoutes) {
    const path = fullPath.replace(/\/$/, '').replace(/:(\w+)/g, '{$1}') || '/';
    const status = String(config.status ?? (config.response || config.produces ? 200 : 204));
    const content =
      config.produces && config.produces !== 'redirect'
        ? {
            [config.produces === 'file' ? 'application/octet-stream' : config.produces]: {
              schema: { type: 'string' },
            },
          }
        : config.response
          ? {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['success', 'data'],
                  properties: {
                    success: { type: 'boolean', enum: [true] },
                    data: toSchema(config.response, 'output'),
                    meta: { type: 'object', properties: { nextCursor: { type: 'string', nullable: true } } },
                  },
                },
              },
            }
          : undefined;
    const body = config.body ? toSchema(config.body, 'input') : undefined;
    (paths[path] ??= {})[config.method] = {
      tags: [tag],
      summary: config.summary,
      security: config.auth === false ? [] : [{ bearer: [] }],
      parameters: [...parameters(config.params, 'path'), ...parameters(config.query, 'query')],
      ...(config.upload
        ? {
            requestBody: {
              content: {
                'multipart/form-data': {
                  schema: {
                    type: 'object',
                    properties: {
                      ...((body?.properties as object | undefined) ?? {}),
                      [fullPath.endsWith('avatar') ? 'avatar' : 'file']: { type: 'string', format: 'binary' },
                    },
                  },
                },
              },
            },
          }
        : body
          ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } }
          : {}),
      responses: {
        [config.produces === 'redirect' ? '302' : status]: {
          description: 'Success',
          ...(content ? { content } : {}),
        },
        default: {
          description: 'Error',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
        },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'Memora API',
      version: '1.0.0',
      description: 'Personal digital memory. Sign in, then use the access token as a bearer token.',
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            success: { type: 'boolean', enum: [false] },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                requestId: { type: 'string' },
                details: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { path: { type: 'string' }, message: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
    paths,
  };
}
