---
name: fastify-best-practices
description: Fastify + TypeScript patterns for the backend — buildApp factory, encapsulated plugins with fastify-plugin, Zod type provider for request/response schemas, decorators (authenticate, requireRole, per-request Supabase client), hooks lifecycle, setErrorHandler for the spec error format, helmet/cors/rate-limit/multipart, pino redaction, and testing with app.inject. Use when writing or reviewing any code in backend/src.
---

# Fastify Best Practices

Reference: https://fastify.dev/docs/latest/ (check the installed `fastify` major version, since this project targets v5). Zod type provider: the `fastify-type-provider-zod` package. Verify its exported names against its README for the installed version.

## App factory (testable)
```ts
// src/app.ts
export async function buildApp(opts: { config: AppConfig; logger?: FastifyServerOptions['logger'] }) {
  const app = Fastify({
    logger: opts.logger ?? { level: opts.config.LOG_LEVEL, redact: ['req.headers.authorization', '*.password', '*.accessToken', '*.refreshToken', '*.qrToken'] },
    genReqId: (req) => (req.headers['x-request-id'] as string) ?? randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);   // response schemas strip unknown fields → no leaks

  await app.register(errorsPlugin);                 // setErrorHandler + setNotFoundHandler
  await app.register(securityPlugin, opts.config);  // helmet, cors allow-list, rate-limit
  await app.register(supabasePlugin, opts.config);  // decorates app.supabaseAdmin + request.supabase
  await app.register(authPlugin, opts.config);      // decorates app.authenticate / app.requireRole
  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: '/auth' });
  // … feature modules
  return app;
}
// src/server.ts → const app = await buildApp({ config: loadConfig() }); await app.listen({ port, host: '0.0.0.0' });
```

## Plugins & encapsulation
- Use `fastify-plugin` (`fp`) for plugins whose decorators must be visible to siblings (auth, supabase, errors). Plain plugins for route modules, which stay encapsulated.
- Declare decorator types through `declare module 'fastify' { interface FastifyInstance { … } interface FastifyRequest { … } }`.
- Use `app.decorateRequest('user', null)` (a null initial value), then set it in a hook. Don't decorate with reference types.

## Request lifecycle (order)
onRequest → preParsing → preValidation → **validation** → preHandler → handler → preSerialization → onSend → onResponse. Auth runs as an `onRequest`/`preHandler` hook so validation errors don't leak to unauthenticated callers. Use `preHandler: [app.authenticate, app.requireRole('admin')]`.

## Routes with Zod
```ts
app.post('/', {
  preHandler: [app.authenticate, app.requireRole('admin')],
  schema: { body: CreateRoomBody, response: { 201: RoomAdmin } },
}, async (req, reply) => {
  const room = await roomsService.create(req.supabase, req.body);
  return reply.code(201).send(room);
});
```
- Body schemas `.strict()`. Response schemas for every status you return.
- Return values (or `reply.send`). Don't do both.

## Error handler (spec format)
```ts
app.setErrorHandler((err, req, reply) => {
  if (hasZodFastifySchemaValidationErrors(err)) return send(reply, 400, 'VALIDATION_FAILED', 'Invalid request', toDetails(err));
  if (err instanceof AppError) return send(reply, err.statusCode, err.code, err.message, err.details);
  if (err.statusCode === 429) return send(reply, 429, 'RATE_LIMITED', 'Too many requests');
  req.log.error({ err }, 'unhandled error');
  return send(reply, 500, 'INTERNAL_ERROR', 'Internal server error');
});
// send → reply.code(s).send({ statusCode: s, error: STATUS_CODES[s], message, code, details })
```

## Security plugins
- `@fastify/helmet`, `@fastify/cors` (`origin: config.CORS_ORIGINS`), `@fastify/rate-limit` (global plus per-route `config: { rateLimit: { max: 5, timeWindow: '1 minute' } }`), `@fastify/multipart` (`limits: { fileSize: 5 * 1024 * 1024, files: 1 }`). Body limit through `bodyLimit`.

## Testing
```ts
const app = await buildApp({ config: testConfig, logger: false });
const res = await app.inject({ method: 'GET', url: '/auth/me', headers: { authorization: `Bearer ${token}` } });
expect(res.statusCode).toBe(200);
await app.close();
```

## Anti-patterns
`process.env` outside config · SQL or business logic in handlers · `reply.send` + `return` together · missing response schemas · catching errors just to rethrow · async plugins that never `await` their registration.
