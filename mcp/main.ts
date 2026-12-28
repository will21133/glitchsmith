import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './server.ts';

const { server, stop } = createMcpServer();
await server.connect(new StdioServerTransport());
const end = () => void stop().finally(() => process.exit(0));
process.on('SIGINT', end);
process.on('SIGTERM', end);
process.stdin.on('close', end);
