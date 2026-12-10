// Tests for server setup (no port binding)
import { createServer, findAvailablePort } from '../src/server';
import { ActiveAdapterConfig } from '../src/types/config';

// Mock logger
jest.mock('../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    withRequestId: jest.fn(() => ({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
    })),
  },
  LogLevel: { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 },
}));

const testConfig: ActiveAdapterConfig = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'test-key',
  models: {
    opus: 'gpt-4',
    sonnet: 'gpt-4',
    haiku: 'gpt-3.5-turbo',
  },
  proxyAuthToken: 'test-proxy-token',
};

describe('Server', () => {
  describe('createServer', () => {
    it('should create a server with app instance', () => {
      const server = createServer(testConfig);
      expect(server).toBeDefined();
      expect(server.app).toBeDefined();
      expect(typeof server.start).toBe('function');
      expect(typeof server.stop).toBe('function');
    });

    it('should refuse to start without a proxy authentication token', () => {
      expect(() => createServer({ ...testConfig, proxyAuthToken: '' })).toThrow(
        'proxyAuthToken is required'
      );
    });

    it('should register health endpoint', async () => {
      const server = createServer(testConfig);
      const response = await server.app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.status).toBe('ok');
      expect(body.adapter).toBe('claude-adapter');
    });

    it('should register messages endpoint', async () => {
      const server = createServer(testConfig);
      const response = await server.app.inject({
        method: 'POST',
        url: '/v1/messages',
        payload: {},
        headers: { authorization: 'Bearer test-proxy-token' },
      });

      expect(response.statusCode).toBe(400);
    });

    it('should not expose CORS or an OPTIONS shortcut', async () => {
      const server = createServer(testConfig);
      const response = await server.app.inject({
        method: 'OPTIONS',
        url: '/v1/messages',
      });

      expect(response.statusCode).toBe(404);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should not set CORS headers on GET', async () => {
      const server = createServer(testConfig);
      const response = await server.app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should reject unauthenticated POST requests', async () => {
      const server = createServer(testConfig);
      const response = await server.app.inject({
        method: 'POST',
        url: '/v1/messages',
        payload: {},
      });

      expect(response.statusCode).toBe(401);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should accept bearer and x-api-key authentication before validation', async () => {
      const server = createServer(testConfig);
      const bearerResponse = await server.app.inject({
        method: 'POST',
        url: '/v1/messages',
        headers: { authorization: 'Bearer test-proxy-token' },
        payload: {},
      });
      const apiKeyResponse = await server.app.inject({
        method: 'POST',
        url: '/v1/messages',
        headers: { 'x-api-key': 'test-proxy-token' },
        payload: {},
      });

      expect(bearerResponse.statusCode).toBe(400);
      expect(apiKeyResponse.statusCode).toBe(400);
    });

    it('should listen on loopback and return the bound URL', async () => {
      const server = createServer(testConfig);
      const url = await server.start(0);

      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(server.app.server.address()).toMatchObject({ address: '127.0.0.1' });
      await server.stop();
    });

    it('should close active connections when graceful shutdown times out', async () => {
      const net = await import('net');
      const server = createServer(testConfig);
      const url = await server.start(0);
      const socket = net.createConnection(Number(new URL(url).port), '127.0.0.1');
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('error', reject);
      });
      socket.write('GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\n');

      await server.stop(25);
      await new Promise<void>((resolve) => {
        if (socket.destroyed) resolve();
        else socket.once('close', resolve);
      });
      expect(socket.destroyed).toBe(true);
    });

    it('should reject ports outside the valid range', async () => {
      await expect(findAvailablePort(65536)).rejects.toThrow('between 0 and 65535');
      await expect(findAvailablePort(-1)).rejects.toThrow('between 0 and 65535');
    });
  });
});
