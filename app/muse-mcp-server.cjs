#!/usr/bin/env node
/**
 * Optional local MCP stdio server for Muse Windows.
 * Communicates strictly with the localhost bridge at 127.0.0.1:47892.
 * Provides: muse_status, muse_send_message, muse_read_messages.
 */
const http = require('node:http');
const readline = require('node:readline');

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = 47892;
const keyFile = require('node:path').join(process.env.LOCALAPPDATA,'MuseWindows','profile','mcp.key');

function callBridge(method, reqPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: BRIDGE_HOST,
        port: BRIDGE_PORT,
        path: reqPath,
        method,
        timeout: 15000,
        headers: {
          Authorization: 'Bearer ' + require('node:fs').readFileSync(keyFile,'utf8').trim(),
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
        },
      },
      res => {
        let data = '';
        res.on('data', chunk => (data += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data || '{}'));
          } catch {
            resolve({ ok: false, raw: data });
          }
        });
      },
    );
    req.on('error', err => reject(new Error(`Muse Windows não está aberto ou bridge offline (${err.message}).`)));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Timeout ao comunicar com Muse Windows (127.0.0.1:47892).'));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

const TOOLS = [
  {
    name: 'muse_status',
    description: 'Verifica se o aplicativo Muse Windows está aberto e qual URL/conversa está ativa.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'muse_send_message',
    description: 'Envia uma mensagem de texto diretamente para a conversa aberta no aplicativo Muse Windows.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string', description: 'Texto do prompt/mensagem a enviar para o Muse.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'muse_read_messages',
    description: 'Lê as mensagens mais recentes visíveis na conversa aberta do Muse Windows.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Quantidade máxima de blocos recentes (padrão 15).' },
      },
      additionalProperties: false,
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async line => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === 'notifications/initialized') return;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'muse-chat', version: '1.0.0' },
      },
    });
  }
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }
  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};
    try {
      let data;
      if (toolName === 'muse_status') {
        data = await callBridge('GET', '/status');
      } else if (toolName === 'muse_read_messages') {
        const limit = Number(args.limit) || 15;
        data = await callBridge('GET', `/messages?limit=${limit}`);
      } else if (toolName === 'muse_send_message') {
        data = await callBridge('POST', '/send', { text: String(args.text || '') });
      } else {
        throw new Error(`Ferramenta desconhecida: ${toolName}`);
      }
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          ...(data?.ok === false ? { isError: true } : {}),
        },
      });
    } catch (err) {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }) }],
          isError: true,
        },
      });
    }
  }
  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Método não suportado: ${method}` } });
  }
});
