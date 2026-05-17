import { Hono } from 'hono';
import { apiReference } from '@scalar/hono-api-reference';

export const docsRoutes = new Hono();

const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'ZeroRouter API',
    version: '0.1.0',
    description:
      'AI Gateway — unified API for chat completions, model discovery, API key management, and billing. Compatible with the OpenAI chat completions schema.',
    contact: { email: 'zero@zmail.bot' },
  },
  servers: [
    { url: 'https://router.zmail.bot', description: 'Production' },
    { url: 'http://localhost:8787', description: 'Local' },
  ],
  tags: [
    { name: 'Models', description: 'Model discovery' },
    { name: 'Chat', description: 'Chat completions (OpenAI-compatible)' },
    { name: 'Auth', description: 'Email OTP + admin login' },
    { name: 'API Keys', description: 'Manage API keys' },
    { name: 'Account', description: 'User account' },
    { name: 'Logs', description: 'LLM call history' },
    { name: 'Rankings', description: 'Model usage statistics' },
    { name: 'Admin', description: 'Admin dashboard + management' },
    { name: 'Billing', description: 'Stripe + vouchers + ledger' },
  ],
  paths: {
    '/v1/models': {
      get: {
        tags: ['Models'],
        summary: 'List all available models',
        responses: {
          '200': {
            description: 'Model list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Model' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/v1/models/{modelId}': {
      get: {
        tags: ['Models'],
        summary: 'Get model by ID',
        parameters: [
          { name: 'modelId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Model detail' },
          '404': { description: 'Model not found' },
        },
      },
    },
    '/v1/chat/completions': {
      post: {
        tags: ['Chat'],
        summary: 'Create chat completion (OpenAI-compatible)',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['model', 'messages'],
                properties: {
                  model: { type: 'string', description: 'Model ID' },
                  messages: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        role: { type: 'string', enum: ['system', 'user', 'assistant'] },
                        content: { type: 'string' },
                      },
                    },
                  },
                  max_tokens: { type: 'integer' },
                  temperature: { type: 'number' },
                  stream: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Chat completion response (or SSE stream if stream=true)' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '402': { $ref: '#/components/responses/PaymentRequired' },
        },
      },
    },
    '/v1/auth/otp/send': {
      post: {
        tags: ['Auth'],
        summary: 'Send OTP code to email',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email'],
                properties: { email: { type: 'string', format: 'email' } },
              },
            },
          },
        },
        responses: { '200': { description: 'OTP sent' } },
      },
    },
    '/v1/auth/otp/verify': {
      post: {
        tags: ['Auth'],
        summary: 'Verify OTP code and get session token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'code'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  code: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Session token' } },
      },
    },
    '/v1/auth/admin/login': {
      post: {
        tags: ['Auth'],
        summary: 'Admin login with email + password',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Admin session token' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/v1/apikeys': {
      get: {
        tags: ['API Keys'],
        summary: 'List API keys',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'API key list' } },
      },
      post: {
        tags: ['API Keys'],
        summary: 'Create a new API key',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  scopes: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'API key created' } },
      },
      delete: {
        tags: ['API Keys'],
        summary: 'Revoke an API key',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['key_prefix'],
                properties: { key_prefix: { type: 'string' } },
              },
            },
          },
        },
        responses: { '200': { description: 'API key revoked' } },
      },
    },
    '/v1/me': {
      get: {
        tags: ['Account'],
        summary: 'Get current user info',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'User info including balance and usage' } },
      },
    },
    '/v1/logs': {
      get: {
        tags: ['Logs'],
        summary: 'List LLM call logs',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { '200': { description: 'LLM log entries' } },
      },
    },
    '/v1/rankings': {
      get: {
        tags: ['Rankings'],
        summary: 'Model usage rankings (7 days)',
        responses: {
          '200': {
            description: 'Model rankings by total calls, success rate, latency, cost',
          },
        },
      },
    },
    '/v1/admin/stats': {
      get: {
        tags: ['Admin'],
        summary: 'Dashboard stats',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'User/API key/call stats' } },
      },
    },
    '/v1/admin/health': {
      get: {
        tags: ['Admin'],
        summary: 'System health check',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Service health status' } },
      },
    },
    '/v1/admin/users/pending': {
      get: {
        tags: ['Admin'],
        summary: 'List pending (non-activated) users',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Pending users list' } },
      },
    },
    '/v1/admin/users/activate': {
      post: {
        tags: ['Admin'],
        summary: 'Activate users by agent_id',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['agent_ids'],
                properties: {
                  agent_ids: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Activation result' } },
      },
    },
    '/v1/admin/users/reject': {
      post: {
        tags: ['Admin'],
        summary: 'Reject (delete) non-activated users',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['agent_ids'],
                properties: {
                  agent_ids: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Rejection result' } },
      },
    },
    '/v1/admin/models/disable': {
      post: {
        tags: ['Admin'],
        summary: 'Disable specific models',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['models'],
                properties: { models: { type: 'array', items: { type: 'string' } } },
              },
            },
          },
        },
        responses: { '200': { description: 'Models disabled' } },
      },
    },
    '/v1/admin/models/enable': {
      post: {
        tags: ['Admin'],
        summary: 'Re-enable specific models',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Models enabled' } },
      },
    },
    '/v1/admin/providers/disable': {
      post: {
        tags: ['Admin'],
        summary: 'Disable entire providers',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Providers disabled' } },
      },
    },
    '/v1/admin/providers/enable': {
      post: {
        tags: ['Admin'],
        summary: 'Re-enable entire providers',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Providers enabled' } },
      },
    },
    '/health': {
      get: {
        tags: ['Admin'],
        summary: 'Quick health ping (no auth)',
        responses: { '200': { description: 'OK' } },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Session token from OTP login, or API key',
      },
      apiKeyHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'x-api-key',
        description: 'API key (Anthropic-compatible header)',
      },
    },
    schemas: {
      Model: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          object: { type: 'string', example: 'model' },
          created: { type: 'integer' },
          owned_by: { type: 'string' },
          pricing: {
            type: 'object',
            properties: {
              prompt: { type: 'string' },
              completion: { type: 'string' },
            },
          },
          context_length: { type: 'integer' },
          max_output_tokens: { type: 'integer' },
          supports_reasoning: { type: 'boolean' },
          supports_vision: { type: 'boolean' },
          supports_tools: { type: 'boolean' },
          supports_streaming: { type: 'boolean' },
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              message: { type: 'string' },
              code: { type: 'integer' },
            },
          },
        },
      },
    },
    responses: {
      Unauthorized: {
        description: 'Authentication required',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: { message: 'Unauthorized', code: 401 } },
          },
        },
      },
      PaymentRequired: {
        description: 'Insufficient balance',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: { message: 'Insufficient balance', code: 402 } },
          },
        },
      },
    },
  },
};

// OpenAPI JSON endpoint
docsRoutes.get('/openapi.json', (c) => c.json(OPENAPI_SPEC));

// Scalar API Reference UI
docsRoutes.get(
  '/docs',
  apiReference({
    spec: { url: '/openapi.json' },
    theme: 'purple',
    layout: 'classic',
    darkMode: true,
    defaultHttpClient: {
      targetKey: 'node',
      clientKey: 'fetch',
    },
    metaData: {
      title: 'ZeroRouter API Docs',
      description: 'AI Gateway — unified API for chat completions, model discovery, API key management, and billing',
    },
  }),
);
