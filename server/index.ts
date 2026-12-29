import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { MODELS, type ServerEvent } from '../shared/types.js';
import { ClaudeEngine, MockEngine } from './engine.js';
import { HttpError, SessionManager } from './sessions.js';
import { flush, HOME, load } from './store.js';
import { listDocs, readDoc } from './docs.js';
import { pickFolder } from './picker.js';
import { readAudit } from './audit.js';
import { scanSkills } from './kitfiles.js';
import os from 'node:os';

const PORT = Number(process.env.PORT || 4317);
const HOST = process.env.HOST || '127.0.0.1';
const MOCK = process.env.INVOKE_MOCK === '1';

if (!MOCK && !process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_CODE_OAUTH_TOKEN) {
  console.warn('\n[invoke] No ANTHROPIC_API_KEY set. Sessions will fail until you set one (or run with INVOKE_MOCK=1 to try the UI).\n');
}

const state = load();
const clients = new Set<WebSocket>();
const broadcast = (ev: ServerEvent) => {
  const data = JSON.stringify(ev);
  for (const c of clients) if (c.readyState === WebSocket.OPEN) c.send(data);
};
const mgr = new SessionManager(state.workspace, state.sessions, MOCK ? new MockEngine() : new ClaudeEngine(), broadcast);

const app = express();
app.use(express.json({ limit: '30mb' })); // attachments arrive as base64

// Local-only app: refuse requests from other sites (CSRF) and other host names (DNS rebinding).
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (!LOCAL.test(req.headers.host || '') || (origin && !LOCAL.test(origin.replace(/^https?:\/\//, '')))) {
    res.status(403).json({ error: 'Invoke only accepts requests from this machine' });
    return;
  }
  next();
});

type Handler = (req: Request, res: Response) => unknown;
const wrap = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) { next(e); }
};
const p = (req: Request, k: string) => String(req.params[k]);

app.get('/api/state', wrap(() => ({ workspace: mgr.workspace, sessions: mgr.sessions, mock: MOCK, models: MODELS })));
app.put('/api/workspace', wrap(req => { mgr.setWorkspace(req.body); return mgr.workspace; }));

app.post('/api/pick-folder', wrap(req => pickFolder(req.body?.start)));

app.post('/api/sessions', wrap(req => mgr.create(req.body)));
app.patch('/api/sessions/:id', wrap(req => mgr.update(p(req, 'id'), req.body)));
app.delete('/api/sessions/:id', wrap(req => mgr.delete(p(req, 'id'))));
app.post('/api/sessions/:id/message', wrap(req => mgr.send(p(req, 'id'), String(req.body?.text ?? ''))));
app.post('/api/sessions/:id/stop', wrap(req => mgr.stop(p(req, 'id'))));
app.post('/api/sessions/:id/approvals/:aid', wrap(req => mgr.decide(p(req, 'id'), p(req, 'aid'), req.body?.decision, req.body?.note)));
app.post('/api/sessions/:id/link', wrap(req => mgr.link(p(req, 'id'), String(req.body?.otherId))));
app.delete('/api/sessions/:id/link/:other', wrap(req => mgr.unlink(p(req, 'id'), p(req, 'other'))));
app.post('/api/sessions/:id/share', wrap(async req => {
  const { targetId, mode, docPath } = req.body ?? {};
  const src = mgr.get(p(req, 'id'));
  const docText = mode === 'doc' ? readDoc(src.folder, String(docPath)) : undefined;
  await mgr.share(src.id, String(targetId), mode, docText, docPath);
}));
app.post('/api/sessions/:id/handoff', wrap(req => mgr.handoff(p(req, 'id'), String(req.body?.targetId), req.body?.itemId)));
app.post('/api/sessions/:id/fork', wrap(req => mgr.fork(p(req, 'id'))));
app.post('/api/sessions/:id/rewind', wrap(req => mgr.rewindTo(p(req, 'id'), String(req.body?.itemId))));
app.post('/api/sessions/:id/compare', wrap(req => mgr.compare(p(req, 'id'), String(req.body?.itemId), req.body?.models ?? [], req.body?.mode ?? 'plan')));
app.delete('/api/sessions/:id/queue/:qid', wrap(req => mgr.removeQueued(p(req, 'id'), p(req, 'qid'))));
app.post('/api/sessions/:id/attachments', wrap(req => mgr.saveAttachment(p(req, 'id'), String(req.body?.name ?? ''), String(req.body?.data ?? ''))));
app.get('/api/sessions/:id/export', wrap((req, res) => {
  const { filename, body } = mgr.exportSession(p(req, 'id'), req.query.format === 'json' ? 'json' : 'md');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/"/g, '')}"`);
  res.type(filename.endsWith('.json') ? 'application/json' : 'text/markdown').send(body);
}));
app.post('/api/sessions/:id/export', wrap(req => mgr.saveExport(p(req, 'id'), req.body?.format === 'json' ? 'json' : 'md', String(req.body?.folder ?? ''))));
app.get('/api/skills/scan', wrap(req => {
  const dir = String(req.query.dir || path.join(os.homedir(), '.claude', 'skills')).replace(/^~(?=$|\/)/, os.homedir());
  return { dir, skills: scanSkills(dir) };
}));
app.get('/api/audit', wrap(req => readAudit(req.query.session ? String(req.query.session) : undefined, Math.min(Number(req.query.limit) || 300, 2000))));
app.get('/api/sessions/:id/commands', wrap(req => mgr.commands(p(req, 'id'))));
app.get('/api/sessions/:id/docs', wrap(req => listDocs(mgr.get(p(req, 'id')).folder)));
app.get('/api/sessions/:id/doc', wrap(req => ({ path: String(req.query.path), content: readDoc(mgr.get(p(req, 'id')).folder, String(req.query.path)) })));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : 400;
  res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
});

// Serve the built web app in production.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  // Local app: only accept browser connections from this machine's own origin.
  const origin = req.headers.origin;
  if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) { ws.close(1008, 'origin not allowed'); return; }
  clients.add(ws);
  ws.send(JSON.stringify({ type: 'snapshot', workspace: mgr.workspace, sessions: mgr.sessions, mock: MOCK, models: MODELS } satisfies ServerEvent));
  ws.on('close', () => clients.delete(ws));
});

server.listen(PORT, HOST, () => {
  console.log(`[invoke] ${MOCK ? 'MOCK MODE · ' : ''}http://${HOST}:${PORT}  (data in ${HOME})`);
});

const shutdown = () => { flush(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
