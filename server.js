// language: Node 22 ESM — API Propria KYC & Cadastro v3.0.0 (3 niveis CPF + SQLite WAL)
import http from "node:http";
import {
  batchLookupCpf,
  deleteByCpf,
  findByCep,
  findByEmail,
  findByPhone,
  findByRg,
  getFullProfileByCpf,
  getStats,
  importBatchRecords,
  parseCsvRecords,
  recordAudit,
  searchRegistros,
  upsertRecord,
} from "./lib/db.js";
import { listNiveis, parseNivel } from "./lib/niveis.js";
import { buildOpenApiSpec } from "./lib/openapi.js";
import { seedDemoIfEmpty } from "./lib/seed-demo.js";

const PORT = Number(process.env.PORT || 3855);
const HOST = process.env.HOST || "0.0.0.0";
const API_KEY = String(process.env.API_KEY || "").trim();
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 240);

const rateMap = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return { allowed: true, remaining: RATE_LIMIT_MAX - 1 };
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX) return { allowed: false, remaining: 0 };
  return { allowed: true, remaining: RATE_LIMIT_MAX - entry.count };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-API-Key, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload, null, 2));
}

function readBody(req, maxBytes = 10_485_760) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error("Payload excede 10 MB."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve({ _rawText: text });
      }
    });
    req.on("error", reject);
  });
}

function checkAuth(req) {
  if (!API_KEY) return true;
  const xKey = String(req.headers["x-api-key"] || "").trim();
  const auth = String(req.headers.authorization || "").trim();
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  return xKey === API_KEY || bearer === API_KEY;
}

const server = http.createServer(async (req, res) => {
  const startMs = Date.now();
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, X-API-Key, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    });
    return res.end();
  }

  const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  const pathname = url.pathname;
  const clientIp = req.socket?.remoteAddress || "unknown";
  const rl = checkRateLimit(clientIp);
  const rlHeaders = { "X-RateLimit-Limit": String(RATE_LIMIT_MAX), "X-RateLimit-Remaining": String(rl.remaining) };

  if (!rl.allowed) {
    return sendJson(res, 429, { ok: false, erro: "Rate limit excedido (1 minuto)." }, rlHeaders);
  }

  if (req.method === "GET" && pathname === "/health") {
    const { listConfiguredProviders } = await import("./lib/providers.js");
    return sendJson(res, 200, {
      ok: true,
      servico: "api-kyc-propria",
      versao: "3.2.0",
      auto_synth: String(process.env.KYC_AUTO_SYNTH || "0").trim() === "1",
      provider_on_miss: String(process.env.KYC_PROVIDER_ON_MISS || "1").trim() !== "0",
      providers: listConfiguredProviders(),
      auth_ativa: Boolean(API_KEY),
      ...getStats(),
      niveis: listNiveis(),
    }, rlHeaders);
  }

  if (req.method === "GET" && pathname === "/docs") {
    return sendJson(res, 200, buildOpenApiSpec(`http://${req.headers.host || `127.0.0.1:${PORT}`}`), rlHeaders);
  }

  if (!checkAuth(req)) {
    return sendJson(res, 401, { ok: false, erro: "Nao autorizado. Informe X-API-Key ou Authorization Bearer." }, rlHeaders);
  }

  const finish = (status, payload, auditKey = null) => {
    const ms = Date.now() - startMs;
    recordAudit(`${req.method} ${pathname}`, auditKey, status, ms);
    return sendJson(res, status, { ...payload, tempo_ms: ms }, rlHeaders);
  };

  try {
    if (req.method === "GET" && pathname === "/stats") {
      return finish(200, { ok: true, dados: getStats() });
    }

    if (req.method === "GET" && pathname === "/niveis") {
      return finish(200, { ok: true, dados: listNiveis() });
    }

    if (req.method === "GET" && pathname.startsWith("/cpf/")) {
      const rest = decodeURIComponent(pathname.slice("/cpf/".length));
      const nivelMatch = rest.match(/^([^/]+)\/nivel\/(\d+)$/);
      const cpf = nivelMatch ? nivelMatch[1] : rest.split("/")[0];
      const nivel = parseNivel(nivelMatch ? nivelMatch[2] : (url.searchParams.get("nivel") || "3"));
      const nasc = url.searchParams.get("nasc") || url.searchParams.get("data_nascimento") || null;
      const r = await getFullProfileByCpf(cpf, { nivel, dataNascimento: nasc });
      if (!r.ok) {
        return finish(r.status, { ok: false, erro: r.erro, providers: r.providers || undefined }, cpf);
      }
      return finish(200, { ok: true, dados: r.dados }, cpf);
    }

    if (req.method === "GET" && pathname === "/buscar/nome") {
      const q = url.searchParams.get("q") || "";
      const uf = url.searchParams.get("uf") || "";
      const cidade = url.searchParams.get("cidade") || "";
      const limite = url.searchParams.get("limite") || "30";
      const offset = url.searchParams.get("offset") || "0";
      return finish(200, { ok: true, ...searchRegistros({ q, uf, cidade, limite, offset }) }, q);
    }

    if (req.method === "GET" && pathname.startsWith("/buscar/telefone/")) {
      const num = decodeURIComponent(pathname.slice("/buscar/telefone/".length));
      const r = findByPhone(num);
      return finish(r.status, r.ok ? { ok: true, dados: r.dados } : { ok: false, erro: r.erro }, num);
    }

    if (req.method === "GET" && pathname.startsWith("/buscar/email/")) {
      const em = decodeURIComponent(pathname.slice("/buscar/email/".length));
      const r = findByEmail(em);
      return finish(r.status, r.ok ? { ok: true, dados: r.dados } : { ok: false, erro: r.erro }, em);
    }

    if (req.method === "GET" && pathname.startsWith("/buscar/rg/")) {
      const rg = decodeURIComponent(pathname.slice("/buscar/rg/".length));
      const r = findByRg(rg);
      return finish(r.status, r.ok ? { ok: true, dados: r.dados } : { ok: false, erro: r.erro }, rg);
    }

    if (req.method === "GET" && pathname.startsWith("/buscar/cep/")) {
      const cep = decodeURIComponent(pathname.slice("/buscar/cep/".length));
      const r = findByCep(cep);
      return finish(r.status, r.ok ? { ok: true, dados: r.dados } : { ok: false, erro: r.erro }, cep);
    }

    if (req.method === "POST" && pathname === "/lote") {
      const body = await readBody(req);
      const r = await batchLookupCpf(body?.cpfs || body?.itens || [], { nivel: parseNivel(body?.nivel || 3) });
      return finish(r.status, r.ok ? { ok: true, dados: r.dados } : { ok: false, erro: r.erro }, "lote");
    }

    if (req.method === "GET" && pathname === "/registros") {
      const q = url.searchParams.get("q") || "";
      const uf = url.searchParams.get("uf") || "";
      const cidade = url.searchParams.get("cidade") || "";
      const limite = url.searchParams.get("limite") || "30";
      const offset = url.searchParams.get("offset") || "0";
      return finish(200, { ok: true, ...searchRegistros({ q, uf, cidade, limite, offset }) }, q || "lista");
    }

    if (req.method === "POST" && pathname === "/registros") {
      const body = await readBody(req);
      if (body._rawText) return finish(400, { ok: false, erro: "JSON invalido." });
      const r = upsertRecord(body);
      if (!r.ok) return finish(400, { ok: false, erro: r.erro });
      const full = await getFullProfileByCpf(r.cpf);
      return finish(201, { ok: true, dados: full.dados }, r.cpf);
    }

    if (req.method === "POST" && pathname === "/registros/importar") {
      const body = await readBody(req);
      let items = [];
      if (body._rawText) {
        items = parseCsvRecords(body._rawText);
      } else if (typeof body?.csv === "string") {
        items = parseCsvRecords(body.csv);
      } else if (Array.isArray(body?.itens)) {
        items = body.itens;
      } else if (Array.isArray(body)) {
        items = body;
      }
      const r = importBatchRecords(items);
      return finish(r.status, r.ok ? { ok: true, ...r.dados } : { ok: false, erro: r.erro }, "importar");
    }

    if (req.method === "DELETE" && pathname.startsWith("/registros/")) {
      const cpf = decodeURIComponent(pathname.slice("/registros/".length));
      const r = deleteByCpf(cpf);
      return finish(r.status, r.ok ? { ok: true, ...r.dados } : { ok: false, erro: r.erro }, cpf);
    }

    return finish(404, { ok: false, erro: `Rota nao encontrada: ${req.method} ${pathname}` });
  } catch (err) {
    return finish(400, { ok: false, erro: String(err?.message || err) });
  }
});

server.listen(PORT, HOST, () => {
  const seed = seedDemoIfEmpty();
  console.log(`api-kyc-propria v3.2.0 (SQLite WAL + 3 niveis + providers on miss) ouvindo em http://${HOST}:${PORT}`);
  console.log(`seed-demo: ${JSON.stringify(seed)}`);
});
