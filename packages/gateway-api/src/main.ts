import { loadConfig } from './config.js';
import { createGateway } from './gateway.js';

const config = loadConfig(process.env);
const gateway = await createGateway(config);

const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
  gateway.app.log.info({ signal }, 'Shutting down');
  await gateway.close();
  process.exit(0);
};

process.once('SIGTERM', (signal) => void shutdown(signal));
process.once('SIGINT', (signal) => void shutdown(signal));

await gateway.app.listen({ host: config.host, port: config.port });
