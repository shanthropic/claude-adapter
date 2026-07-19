// Fastify proxy server setup
import Fastify, { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ActiveAdapterConfig } from '../types/config';
import { createMessagesHandler } from './handlers';
import { logger } from '../utils/logger';

export interface ProxyServer {
  app: FastifyInstance;
  start: (port: number) => Promise<string>;
  stop: (timeout?: number) => Promise<void>;
}

// Default graceful shutdown timeout in milliseconds
const DEFAULT_SHUTDOWN_TIMEOUT = 10000;

/**
 * Create the proxy server with configured routes
 */
export function createServer(config: ActiveAdapterConfig): ProxyServer {
  if (typeof config.proxyAuthToken !== 'string' || config.proxyAuthToken.length === 0) {
    throw new Error('proxyAuthToken is required to start the Claude Adapter server');
  }

  const app = Fastify({ logger: false });

  // Health check endpoint
  app.get('/health', async (_request: FastifyRequest, _reply: FastifyReply) => {
    return { status: 'ok', adapter: 'claude-adapter' };
  });

  // Main messages endpoint (matches Anthropic API)
  app.post('/v1/messages', createMessagesHandler(config));

  return {
    app,
    start: async (port: number): Promise<string> => {
      try {
        await app.listen({ port, host: '127.0.0.1' });
        const address = app.server.address();
        const actualPort = typeof address === 'object' && address ? address.port : port;
        const url = `http://127.0.0.1:${actualPort}`;
        return url;
      } catch (err: any) {
        if (err.code === 'EADDRINUSE') {
          throw new Error(`Port ${port} is already in use. Try a different port.`);
        }
        throw err;
      }
    },
    stop: async (timeout: number = DEFAULT_SHUTDOWN_TIMEOUT): Promise<void> => {
      // Create a timeout promise for force shutdown
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const forceShutdown = new Promise<void>((resolve) => {
        timeoutId = setTimeout(() => {
          logger.warn('Graceful shutdown timeout exceeded, forcing close');
          resolve();
        }, timeout);
      });

      try {
        // Race between graceful close and timeout
        await Promise.race([app.close(), forceShutdown]);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    },
  };
}

/**
 * Find an available port starting from the preferred port
 */
export async function findAvailablePort(preferredPort: number): Promise<number> {
  const net = await import('net');

  return new Promise((resolve) => {
    const server = net.createServer();

    server.listen(preferredPort, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : preferredPort;
      server.close(() => resolve(port));
    });

    server.on('error', () => {
      // Port is in use, try next port
      resolve(findAvailablePort(preferredPort + 1));
    });
  });
}
