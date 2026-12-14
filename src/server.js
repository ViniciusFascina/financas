#!/usr/bin/env node
// Interface web local: mesmo banco e mesmas regras da CLI, só que numa página.
// Sem dependências externas: http nativo + parser de multipart escrito à mão.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, basename } from 'node:path';
import { addUserRule, applyRules, listRules, removeUserRule } from './categorize.js';
import { openDb, ROOT } from './db.js';
import { importFiles } from './import.js';
import { getMonthDetail, getMonthlySummary, getPending, getPendingCount } from './queries.js';

const PORT = Number(process.env.PORT) || 4173;
const PUBLIC_DIR = join(ROOT, 'src', 'public');
const EXTRATOS_DIR = join(ROOT, 'extratos');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buf = await readBody(req);
  return buf.length ? JSON.parse(buf.toString('utf8')) : {};
}

// multipart/form-data básico: cobre os campos de arquivo que o formulário de
// importação envia, sem puxar uma dependência só para isso.
function parseMultipart(buffer, boundary) {
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const parts = [];
  let start = buffer.indexOf(boundaryBuf);
  while (start !== -1) {
    const next = buffer.indexOf(boundaryBuf, start + boundaryBuf.length);
    if (next === -1) break;
    let part = buffer.subarray(start + boundaryBuf.length, next);
    if (part.subarray(0, 2).toString('latin1') === '\r\n') part = part.subarray(2);
    if (part.subarray(-2).toString('latin1') === '\r\n') part = part.subarray(0, -2);
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const header = part.subarray(0, headerEnd).toString('utf8');
      const body = part.subarray(headerEnd + 4);
      const name = header.match(/name="([^"]*)"/)?.[1];
      const filename = header.match(/filename="([^"]*)"/)?.[1];
      if (name) parts.push({ name, filename, data: body });
    }
    start = next;
  }
  return parts;
}

async function handleImport(db, req, res) {
  const contentType = req.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
  if (!boundaryMatch) return sendJson(res, 400, { error: 'Envie um formulário multipart/form-data.' });
  const boundary = boundaryMatch[1] || boundaryMatch[2];

  const buf = await readBody(req);
  const parts = parseMultipart(buf, boundary).filter((p) => p.filename);
  if (!parts.length) return sendJson(res, 400, { error: 'Nenhum arquivo enviado.' });

  await mkdir(EXTRATOS_DIR, { recursive: true });
  const paths = [];
  for (const part of parts) {
    let name = basename(part.filename).replace(/[^\w.\-]/g, '_');
    let dest = join(EXTRATOS_DIR, name);
    if (existsSync(dest)) {
      const stamp = Date.now();
      dest = join(EXTRATOS_DIR, name.replace(/(\.[^.]*)?$/, `.${stamp}$1`));
    }
    await writeFile(dest, part.data);
    paths.push(dest);
  }

  try {
    const results = importFiles(db, paths);
    sendJson(res, 200, { results, pending: getPendingCount(db) });
  } catch (err) {
    sendJson(res, 400, { error: err.message });
  }
}

async function serveStatic(pathname, res) {
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  const path = join(PUBLIC_DIR, file);
  if (!path.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Proibido.' });
  try {
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Não encontrado');
  }
}

const db = openDb();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;

  try {
    if (pathname === '/api/summary' && req.method === 'GET') {
      return sendJson(res, 200, { rows: getMonthlySummary(db), pending: getPendingCount(db) });
    }

    if (pathname.startsWith('/api/month/') && req.method === 'GET') {
      const month = decodeURIComponent(pathname.slice('/api/month/'.length));
      return sendJson(res, 200, getMonthDetail(db, month));
    }

    if (pathname === '/api/pending' && req.method === 'GET') {
      return sendJson(res, 200, getPending(db));
    }

    if (pathname === '/api/classify' && req.method === 'POST') {
      const { merchant, category, internal } = await readJson(req);
      if (!merchant || !category) return sendJson(res, 400, { error: 'Informe contraparte e categoria.' });
      const n = addUserRule(db, merchant, category, { internal: !!internal });
      return sendJson(res, 200, { n });
    }

    if (pathname === '/api/reapply' && req.method === 'POST') {
      return sendJson(res, 200, { n: applyRules(db) });
    }

    if (pathname === '/api/rules' && req.method === 'GET') {
      return sendJson(res, 200, listRules());
    }

    if (pathname === '/api/rules/user' && req.method === 'DELETE') {
      const { pattern } = await readJson(req);
      if (!pattern) return sendJson(res, 400, { error: 'Informe a regra a remover.' });
      removeUserRule(db, pattern);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/import' && req.method === 'POST') {
      return await handleImport(db, req, res);
    }

    if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Rota não encontrada.' });

    return await serveStatic(pathname, res);
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Finanças rodando em http://localhost:${PORT}`);
});
