import process from 'node:process';
import { buildApp } from './app.js';
import { loadEnv, type Env } from './config/env.js';

let env: Env;
try {
  env = loadEnv(process.env);
} catch (error: unknown) {
  // The logger isn't configured yet. stderr is the only place to say why we stop.
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const app = await buildApp({ env });

const shutdown = async (signal: string): Promise<void> => {
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
    process.exit(0);
  } catch (error: unknown) {
    app.log.error({ err: error }, 'error during shutdown');
    process.exit(1);
  }
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error: unknown) {
  app.log.error({ err: error }, 'could not start the server');
  process.exit(1);
}
