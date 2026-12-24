/**
 * Host half of the bundle's configuration page: serves the preset's compaction
 * settings over a same-origin route (`/dsh-claude-preset/config`) so the web
 * client can read and write `$DSH_HOME/claude-code-preset.json`.
 * @module dsh-claude-preset/settings
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
function parseYamlScalar(raw) {
  const s = raw.trim();
  if (!s) return '';
  if (s.startsWith('"') || s.startsWith("'")) {
    const quote = s[0];
    let out = '';
    for (let i = 1; i < s.length; i += 1) {
      if (quote === '"' && s[i] === '\\' && i + 1 < s.length) {
        out += s[i + 1];
        i += 1;
        continue;
      }
      if (s[i] === quote) return out.trim();
      out += s[i];
    }
    return out.trim();
  }
  const commentIdx = s.search(/\s+#/);
  const unquoted = (commentIdx >= 0 ? s.slice(0, commentIdx) : s).trim();
  const lower = unquoted.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  return unquoted;
}

/** Read the `claude-code-preset` block of `$DSH_HOME/settings.yaml`. */
function readSettingsYamlCompaction(dshHome = process.env.DSH_HOME) {
  const homeDir = (typeof dshHome === 'string' && dshHome.trim()) ? dshHome.trim() : join(homedir(), '.dsh');
  const yamlResult = {};
  try {
    const raw = readFileSync(join(homeDir, 'settings.yaml'), 'utf8');
    const lines = raw.split(/\r?\n/);
    let inBlock = false;
    let blockIndent = -1;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (!inBlock) {
        if (/^claude-code-preset\s*:\s*(?:#.*)?$/.test(line)) inBlock = true;
        continue;
      }
      const indentMatch = /^(\s+)/.exec(line);
      if (!indentMatch) break;
      const indent = indentMatch[1].length;
      if (blockIndent < 0) blockIndent = indent;
      if (indent < blockIndent) break;
      if (indent > blockIndent) continue;
      const kvMatch = /^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (!kvMatch) continue;
      const [, key, rawVal] = kvMatch;
      if (key === 'compaction') yamlResult.compaction = parseYamlScalar(rawVal);
      else if (key === 'disableCompaction' || key === 'disable_compaction') yamlResult.disableCompaction = parseYamlScalar(rawVal);
    }
  } catch {
    // Missing or unreadable settings.yaml.
  }
  return yamlResult;
}

/** Normalize a boolean or string compaction mode into `'claude' | 'weave' | 'basic' | 'off'`. */
function normalizeCompactionMode(value) {
  if (value === false) return 'off';
  if (value === true) return 'claude';
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (['claude', 'claude-code', 'true', '1', 'on', 'enabled', 'enable'].includes(normalized)) return 'claude';
  if (['weave', 'dsh-compaction-weave', 'external'].includes(normalized)) return 'weave';
  if (['basic', 'dsh', 'default', 'native'].includes(normalized)) return 'basic';
  if (['off', 'false', '0', 'disabled', 'disable', 'none'].includes(normalized)) return 'off';
  return undefined;
}

/** Cordis plugin name. */
export const name = 'claude-code-preset-settings';

const ROUTE_PATH = '/dsh-claude-preset/config';
const COMPACTION_MODES = Object.freeze(['claude', 'weave', 'basic', 'off']);
const MAX_BODY_BYTES = 16 * 1024;
const FILE_NAME = 'claude-code-preset.json';

function resolveDshHome(env = process.env) {
  const fromEnv = typeof env?.DSH_HOME === 'string' ? env.DSH_HOME.trim() : '';
  return fromEnv || join(homedir(), '.dsh');
}

function settingsFilePath(env = process.env) {
  return join(resolveDshHome(env), FILE_NAME);
}

function truthyFlag(value) {
  if (value === true) return true;
  if (typeof value === 'string') return ['true', '1', 'yes', 'on'].includes(value.trim().toLowerCase());
  return false;
}

function readJsonConfig(filePath) {
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { exists: true, value: parsed, error: undefined };
    }
    return { exists: true, value: {}, error: 'config file must contain a JSON object' };
  } catch (error) {
    if (error && error.code === 'ENOENT') return { exists: false, value: {}, error: undefined };
    return { exists: true, value: {}, error: error instanceof Error ? error.message : String(error) };
  }
}

function writeJsonConfig(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const payload = JSON.stringify(value, null, 2) + '\n';
  const tempPath = `${filePath}.tmp-${process.pid}`;
  try {
    writeFileSync(tempPath, payload, 'utf8');
    renameSync(tempPath, filePath);
  } catch (error) {
    try { rmSync(tempPath, { force: true }); } catch { /* ignore temp cleanup */ }
    writeFileSync(filePath, payload, 'utf8');
  }
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

/** Describe the on-disk configuration and the effective compaction mode with its source. */
export function describeConfigState(env = process.env) {
  const home = resolveDshHome(env);
  const filePath = join(home, FILE_NAME);
  const json = readJsonConfig(filePath);
  const yaml = readSettingsYamlCompaction(home);

  const envCompaction = typeof env?.DSH_CLAUDE_PRESET_COMPACTION === 'string' ? env.DSH_CLAUDE_PRESET_COMPACTION : '';
  const envDisable = typeof env?.DSH_CLAUDE_PRESET_DISABLE_COMPACTION === 'string' ? env.DSH_CLAUDE_PRESET_DISABLE_COMPACTION : '';
  const envDisableActive = envDisable.trim() !== '' && !['0', 'false', 'off'].includes(envDisable.trim().toLowerCase());
  const envMode = normalizeCompactionMode(envCompaction);

  let effective = 'claude';
  let source = 'default';
  if (envDisableActive) {
    effective = 'off';
    source = 'env:DSH_CLAUDE_PRESET_DISABLE_COMPACTION';
  } else if (envMode !== undefined) {
    effective = envMode;
    source = 'env:DSH_CLAUDE_PRESET_COMPACTION';
  } else if (truthyFlag(json.value.disableCompaction) || truthyFlag(json.value.disable_compaction)) {
    effective = 'off';
    source = FILE_NAME;
  } else if (normalizeCompactionMode(json.value.compaction) !== undefined) {
    effective = normalizeCompactionMode(json.value.compaction);
    source = FILE_NAME;
  } else if (truthyFlag(yaml.disableCompaction)) {
    effective = 'off';
    source = 'settings.yaml';
  } else if (normalizeCompactionMode(yaml.compaction) !== undefined) {
    effective = normalizeCompactionMode(yaml.compaction);
    source = 'settings.yaml';
  }

  const envNames = [];
  if (envDisable.trim() !== '') envNames.push('DSH_CLAUDE_PRESET_DISABLE_COMPACTION');
  if (envCompaction.trim() !== '') envNames.push('DSH_CLAUDE_PRESET_COMPACTION');

  return {
    effective: { compaction: effective, source },
    file: { path: filePath, exists: json.exists, value: json.value, error: json.error ?? null },
    yaml: { path: join(home, 'settings.yaml'), compaction: yaml.compaction ?? null, disableCompaction: yaml.disableCompaction ?? null },
    env: { compaction: envCompaction, disableCompaction: envDisable },
    envOverride: { active: envDisableActive || envMode !== undefined, names: envNames },
    modes: [...COMPACTION_MODES],
  };
}

/** Persist one compaction mode to `$DSH_HOME/claude-code-preset.json`, preserving unrelated keys. */
export function saveCompactionMode(mode, env = process.env) {
  const normalized = normalizeCompactionMode(mode);
  if (normalized === undefined || !COMPACTION_MODES.includes(normalized)) {
    throw httpError(400, `compaction must be one of: ${COMPACTION_MODES.join(', ')}`);
  }
  const filePath = settingsFilePath(env);
  const json = readJsonConfig(filePath);
  if (json.error) throw httpError(400, `existing ${FILE_NAME} is invalid: ${json.error}`);
  const next = { ...json.value, compaction: normalized };
  delete next.disableCompaction;
  delete next.disable_compaction;
  writeJsonConfig(filePath, next);
  return describeConfigState(env);
}

/** Remove the page-managed overrides so the default (`claude`) applies again. */
export function resetCompactionConfig(env = process.env) {
  const filePath = settingsFilePath(env);
  const json = readJsonConfig(filePath);
  if (json.exists && !json.error) {
    const next = { ...json.value };
    delete next.compaction;
    delete next.disableCompaction;
    delete next.disable_compaction;
    if (Object.keys(next).length === 0) {
      rmSync(filePath, { force: true });
    } else {
      writeJsonConfig(filePath, next);
    }
  }
  return describeConfigState(env);
}

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(httpError(413, 'request body too large'));
        req.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Answer one configuration page request (GET/PUT/POST/DELETE). */
export async function handleConfigRequest(req, res, env = process.env) {
  try {
    const method = String(req?.method || 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD') {
      sendJson(res, 200, describeConfigState(env));
      return;
    }
    if (method === 'PUT' || method === 'POST') {
      const raw = await readBody(req);
      let body;
      try {
        body = raw.trim() ? JSON.parse(raw) : {};
      } catch {
        throw httpError(400, 'request body must be valid JSON');
      }
      if (!body || typeof body !== 'object' || typeof body.compaction !== 'string') {
        throw httpError(400, `compaction must be one of: ${COMPACTION_MODES.join(', ')}`);
      }
      sendJson(res, 200, { ok: true, ...saveCompactionMode(body.compaction, env) });
      return;
    }
    if (method === 'DELETE') {
      sendJson(res, 200, { ok: true, ...resetCompactionConfig(env) });
      return;
    }
    res.setHeader('Allow', 'GET, PUT, POST, DELETE');
    sendJson(res, 405, { error: 'method not allowed' });
  } catch (error) {
    const statusCode = error && typeof error.statusCode === 'number' ? error.statusCode : 500;
    sendJson(res, statusCode, { error: error instanceof Error ? error.message : String(error) });
  }
}

/** Mount the configuration route once a web server is available. */
export function apply(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.webServer;
    if (!server || typeof server.register !== 'function') return;
    webCtx.effect(() => {
      const dispose = server.register({
        kind: 'exact',
        path: ROUTE_PATH,
        handler: (req, res) => handleConfigRequest(req, res),
      });
      return typeof dispose === 'function' ? dispose : () => {};
    }, 'claude-code-preset-settings: config route');
  });
}

