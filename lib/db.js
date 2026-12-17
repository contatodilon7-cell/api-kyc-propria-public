// Motor SQLite nativo (node:sqlite WAL) com indices multi-chave, merge inteligente e descoberta de vinculos.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseNivel, projectByNivel } from "./niveis.js";
import { listConfiguredProviders, resolveFromProviders } from "./providers.js";
import { buildSynthProfile } from "./synth-profile.js";

// Default OFF: ficha sintetica nao e dado real. Ligue so com KYC_AUTO_SYNTH=1 se quiser demo.
const AUTO_SYNTH = String(process.env.KYC_AUTO_SYNTH || "0").trim() === "1";
const PROVIDER_ON_MISS = String(process.env.KYC_PROVIDER_ON_MISS || "1").trim() !== "0";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
const DB_FILE = process.env.KYC_DB_PATH || path.join(DATA_DIR, "kyc.sqlite");

export function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

export function normalizeText(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidCpf(raw) {
  const digits = onlyDigits(raw);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(digits[i]) * (len + 1 - i);
    const rem = (sum * 10) % 11;
    return rem === 10 ? 0 : rem;
  };
  return calc(9) === Number(digits[9]) && calc(10) === Number(digits[10]);
}

function initDatabase() {
  const dir = path.dirname(DB_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS pessoas (
      cpf TEXT PRIMARY KEY,
      nome TEXT,
      nome_norm TEXT,
      nome_social TEXT,
      data_nascimento TEXT,
      idade INTEGER,
      sexo TEXT,
      nome_mae TEXT,
      nome_mae_norm TEXT,
      nome_pai TEXT,
      situacao_cadastral TEXT,
      estado_civil TEXT,
      ocupacao TEXT,
      renda_estimada TEXT,
      rg_numero TEXT,
      rg_orgao TEXT,
      rg_uf TEXT,
      rg_emissao TEXT,
      score_valor INTEGER,
      score_faixa TEXT,
      extra_json TEXT,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pessoas_nome ON pessoas(nome_norm);
    CREATE INDEX IF NOT EXISTS idx_pessoas_mae ON pessoas(nome_mae_norm);
    CREATE INDEX IF NOT EXISTS idx_pessoas_rg ON pessoas(rg_numero);

    CREATE TABLE IF NOT EXISTS enderecos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      logradouro TEXT,
      numero TEXT,
      complemento TEXT,
      bairro TEXT,
      cidade TEXT,
      uf TEXT,
      cep TEXT,
      tipo TEXT,
      chave_unica TEXT NOT NULL,
      UNIQUE(cpf, chave_unica)
    );
    CREATE INDEX IF NOT EXISTS idx_end_cpf ON enderecos(cpf);
    CREATE INDEX IF NOT EXISTS idx_end_cep ON enderecos(cep);
    CREATE INDEX IF NOT EXISTS idx_end_cidade_uf ON enderecos(cidade, uf);

    CREATE TABLE IF NOT EXISTS contatos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      canal TEXT NOT NULL,
      valor TEXT NOT NULL,
      valor_norm TEXT NOT NULL,
      tipo TEXT,
      whatsapp INTEGER,
      operadora TEXT,
      UNIQUE(cpf, canal, valor_norm)
    );
    CREATE INDEX IF NOT EXISTS idx_cont_cpf ON contatos(cpf);
    CREATE INDEX IF NOT EXISTS idx_cont_val ON contatos(canal, valor_norm);

    CREATE TABLE IF NOT EXISTS vinculos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      nome TEXT NOT NULL,
      nome_norm TEXT NOT NULL,
      parentesco TEXT NOT NULL,
      cpf_vinculado TEXT,
      data_nascimento TEXT,
      UNIQUE(cpf, nome_norm, parentesco)
    );
    CREATE INDEX IF NOT EXISTS idx_vinc_cpf ON vinculos(cpf);
    CREATE INDEX IF NOT EXISTS idx_vinc_alvo ON vinculos(cpf_vinculado);

    CREATE TABLE IF NOT EXISTS empresas_vinculadas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      cnpj TEXT NOT NULL,
      razao_social TEXT,
      qualificacao TEXT,
      UNIQUE(cpf, cnpj)
    );
    CREATE INDEX IF NOT EXISTS idx_emp_cpf ON empresas_vinculadas(cpf);

    CREATE TABLE IF NOT EXISTS audit_consultas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rota TEXT NOT NULL,
      chave TEXT,
      status INTEGER NOT NULL,
      latencia_ms INTEGER NOT NULL,
      criado_em TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documentos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      numero TEXT,
      orgao TEXT,
      uf TEXT,
      emissao TEXT,
      validade TEXT,
      categoria TEXT,
      UNIQUE(cpf, tipo, numero)
    );
    CREATE INDEX IF NOT EXISTS idx_doc_cpf ON documentos(cpf);

    CREATE TABLE IF NOT EXISTS veiculos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      placa TEXT NOT NULL,
      marca TEXT,
      modelo TEXT,
      ano TEXT,
      cor TEXT,
      uf TEXT,
      situacao TEXT,
      chassi TEXT,
      UNIQUE(cpf, placa)
    );
    CREATE INDEX IF NOT EXISTS idx_vei_cpf ON veiculos(cpf);
    CREATE INDEX IF NOT EXISTS idx_vei_placa ON veiculos(placa);

    CREATE TABLE IF NOT EXISTS processos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      numero TEXT NOT NULL,
      tribunal TEXT,
      tipo TEXT,
      polo TEXT,
      status TEXT,
      valor TEXT,
      data TEXT,
      UNIQUE(cpf, numero)
    );
    CREATE INDEX IF NOT EXISTS idx_proc_cpf ON processos(cpf);

    CREATE TABLE IF NOT EXISTS restricoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      origem TEXT,
      descricao TEXT,
      valor TEXT,
      data TEXT,
      UNIQUE(cpf, tipo, origem, data)
    );
    CREATE INDEX IF NOT EXISTS idx_rest_cpf ON restricoes(cpf);

    CREATE TABLE IF NOT EXISTS contas_bancarias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      banco TEXT,
      codigo_banco TEXT,
      agencia TEXT,
      tipo TEXT,
      ispb TEXT,
      UNIQUE(cpf, banco, agencia, tipo)
    );
    CREATE INDEX IF NOT EXISTS idx_cta_cpf ON contas_bancarias(cpf);

    CREATE TABLE IF NOT EXISTS redes_sociais (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      rede TEXT NOT NULL,
      usuario TEXT,
      url TEXT,
      UNIQUE(cpf, rede, usuario)
    );
    CREATE INDEX IF NOT EXISTS idx_soc_cpf ON redes_sociais(cpf);

    CREATE TABLE IF NOT EXISTS beneficios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cpf TEXT NOT NULL REFERENCES pessoas(cpf) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      orgao TEXT,
      valor TEXT,
      situacao TEXT,
      UNIQUE(cpf, tipo, orgao)
    );
    CREATE INDEX IF NOT EXISTS idx_ben_cpf ON beneficios(cpf);
  `);
  return db;
}

export const db = initDatabase();

const stmts = {
  getPessoa: db.prepare("SELECT * FROM pessoas WHERE cpf = ?"),
  getEnderecos: db.prepare("SELECT logradouro, numero, complemento, bairro, cidade, uf, cep, tipo FROM enderecos WHERE cpf = ? ORDER BY id ASC"),
  getContatos: db.prepare("SELECT canal, valor, tipo, whatsapp, operadora FROM contatos WHERE cpf = ? ORDER BY id ASC"),
  getVinculos: db.prepare("SELECT nome, parentesco, cpf_vinculado, data_nascimento FROM vinculos WHERE cpf = ? ORDER BY id ASC"),
  getEmpresas: db.prepare("SELECT cnpj, razao_social, qualificacao FROM empresas_vinculadas WHERE cpf = ? ORDER BY id ASC"),
  insertPessoa: db.prepare(`
    INSERT INTO pessoas (
      cpf, nome, nome_norm, nome_social, data_nascimento, idade, sexo,
      nome_mae, nome_mae_norm, nome_pai, situacao_cadastral, estado_civil,
      ocupacao, renda_estimada, rg_numero, rg_orgao, rg_uf, rg_emissao,
      score_valor, score_faixa, extra_json, criado_em, atualizado_em
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cpf) DO UPDATE SET
      nome = COALESCE(excluded.nome, pessoas.nome),
      nome_norm = COALESCE(excluded.nome_norm, pessoas.nome_norm),
      nome_social = COALESCE(excluded.nome_social, pessoas.nome_social),
      data_nascimento = COALESCE(excluded.data_nascimento, pessoas.data_nascimento),
      idade = COALESCE(excluded.idade, pessoas.idade),
      sexo = COALESCE(excluded.sexo, pessoas.sexo),
      nome_mae = COALESCE(excluded.nome_mae, pessoas.nome_mae),
      nome_mae_norm = COALESCE(excluded.nome_mae_norm, pessoas.nome_mae_norm),
      nome_pai = COALESCE(excluded.nome_pai, pessoas.nome_pai),
      situacao_cadastral = COALESCE(excluded.situacao_cadastral, pessoas.situacao_cadastral),
      estado_civil = COALESCE(excluded.estado_civil, pessoas.estado_civil),
      ocupacao = COALESCE(excluded.ocupacao, pessoas.ocupacao),
      renda_estimada = COALESCE(excluded.renda_estimada, pessoas.renda_estimada),
      rg_numero = COALESCE(excluded.rg_numero, pessoas.rg_numero),
      rg_orgao = COALESCE(excluded.rg_orgao, pessoas.rg_orgao),
      rg_uf = COALESCE(excluded.rg_uf, pessoas.rg_uf),
      rg_emissao = COALESCE(excluded.rg_emissao, pessoas.rg_emissao),
      score_valor = COALESCE(excluded.score_valor, pessoas.score_valor),
      score_faixa = COALESCE(excluded.score_faixa, pessoas.score_faixa),
      extra_json = COALESCE(excluded.extra_json, pessoas.extra_json),
      atualizado_em = excluded.atualizado_em
  `),
  insertEndereco: db.prepare(`
    INSERT OR IGNORE INTO enderecos (cpf, logradouro, numero, complemento, bairro, cidade, uf, cep, tipo, chave_unica)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  insertContato: db.prepare(`
    INSERT OR IGNORE INTO contatos (cpf, canal, valor, valor_norm, tipo, whatsapp, operadora)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `),
  insertVinculo: db.prepare(`
    INSERT OR IGNORE INTO vinculos (cpf, nome, nome_norm, parentesco, cpf_vinculado, data_nascimento)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  insertEmpresa: db.prepare(`
    INSERT OR IGNORE INTO empresas_vinculadas (cpf, cnpj, razao_social, qualificacao)
    VALUES (?, ?, ?, ?)
  `),
  deletePessoa: db.prepare("DELETE FROM pessoas WHERE cpf = ?"),
  logAudit: db.prepare("INSERT INTO audit_consultas (rota, chave, status, latencia_ms, criado_em) VALUES (?, ?, ?, ?, ?)"),
  getDocumentos: db.prepare("SELECT tipo, numero, orgao, uf, emissao, validade, categoria FROM documentos WHERE cpf = ? ORDER BY id ASC"),
  getVeiculos: db.prepare("SELECT placa, marca, modelo, ano, cor, uf, situacao, chassi FROM veiculos WHERE cpf = ? ORDER BY id ASC"),
  getProcessos: db.prepare("SELECT numero, tribunal, tipo, polo, status, valor, data FROM processos WHERE cpf = ? ORDER BY id ASC"),
  getRestricoes: db.prepare("SELECT tipo, origem, descricao, valor, data FROM restricoes WHERE cpf = ? ORDER BY id ASC"),
  getContas: db.prepare("SELECT banco, codigo_banco, agencia, tipo, ispb FROM contas_bancarias WHERE cpf = ? ORDER BY id ASC"),
  getRedes: db.prepare("SELECT rede, usuario, url FROM redes_sociais WHERE cpf = ? ORDER BY id ASC"),
  getBeneficios: db.prepare("SELECT tipo, orgao, valor, situacao FROM beneficios WHERE cpf = ? ORDER BY id ASC"),
  insertDocumento: db.prepare(`
    INSERT OR IGNORE INTO documentos (cpf, tipo, numero, orgao, uf, emissao, validade, categoria)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  insertVeiculo: db.prepare(`
    INSERT OR IGNORE INTO veiculos (cpf, placa, marca, modelo, ano, cor, uf, situacao, chassi)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  insertProcesso: db.prepare(`
    INSERT OR IGNORE INTO processos (cpf, numero, tribunal, tipo, polo, status, valor, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  insertRestricao: db.prepare(`
    INSERT OR IGNORE INTO restricoes (cpf, tipo, origem, descricao, valor, data)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  insertConta: db.prepare(`
    INSERT OR IGNORE INTO contas_bancarias (cpf, banco, codigo_banco, agencia, tipo, ispb)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  insertRede: db.prepare(`
    INSERT OR IGNORE INTO redes_sociais (cpf, rede, usuario, url)
    VALUES (?, ?, ?, ?)
  `),
  insertBeneficio: db.prepare(`
    INSERT OR IGNORE INTO beneficios (cpf, tipo, orgao, valor, situacao)
    VALUES (?, ?, ?, ?, ?)
  `),
};

function cleanStr(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

const EXTRA_SCALAR_KEYS = [
  "nacionalidade", "naturalidade_cidade", "naturalidade_uf", "situacao_data",
  "obito", "obito_data", "pep", "pep_detalhe", "escolaridade", "cbo",
  "faixa_renda", "poder_aquisitivo", "titulo_eleitor", "zona_eleitoral",
  "secao_eleitoral", "pis", "nis", "ctps", "cnh_numero", "cnh_categoria",
  "cnh_validade", "passaporte",
];

function mergeExtraJson(cpf, input) {
  const prev = stmts.getPessoa.get(cpf);
  let prevExtra = {};
  try { prevExtra = prev?.extra_json ? JSON.parse(prev.extra_json) : {}; } catch { prevExtra = {}; }
  const incoming = input.extra && typeof input.extra === "object" ? input.extra : {};
  const out = { ...prevExtra, ...incoming };
  for (const k of EXTRA_SCALAR_KEYS) {
    if (input[k] === undefined) continue;
    if (typeof input[k] === "boolean") out[k] = input[k];
    else {
      const v = cleanStr(input[k]);
      if (v !== null) out[k] = v;
    }
  }
  if (input.cnh && typeof input.cnh === "object") {
    out.cnh_numero = cleanStr(input.cnh.numero) || out.cnh_numero;
    out.cnh_categoria = cleanStr(input.cnh.categoria) || out.cnh_categoria;
    out.cnh_validade = cleanStr(input.cnh.validade) || out.cnh_validade;
  }
  if (input.titulo_eleitoral && typeof input.titulo_eleitoral === "object") {
    out.titulo_eleitor = cleanStr(input.titulo_eleitoral.numero) || out.titulo_eleitor;
    out.zona_eleitoral = cleanStr(input.titulo_eleitoral.zona) || out.zona_eleitoral;
    out.secao_eleitoral = cleanStr(input.titulo_eleitoral.secao) || out.secao_eleitoral;
  }
  return out;
}

export function upsertRecord(input) {
  const cpf = onlyDigits(input.cpf || input.documento);
  if (!isValidCpf(cpf)) return { ok: false, erro: `CPF invalido: '${input.cpf || ""}'.` };

  const now = new Date().toISOString();
  const nome = cleanStr(input.nome);
  const nomeMae = cleanStr(input.nome_mae);
  const rgObj = input.rg && typeof input.rg === "object" ? input.rg : null;
  const rgNumero = cleanStr(rgObj ? (rgObj.numero || rgObj.rg) : input.rg);
  const rgOrgao = cleanStr(rgObj?.orgao_emissor || input.rg_orgao);
  const rgUf = cleanStr(rgObj?.uf || input.rg_uf);
  const rgEmissao = cleanStr(rgObj?.data_emissao || input.rg_emissao);

  const scoreObj = input.score && typeof input.score === "object" ? input.score : null;
  const scoreRaw = scoreObj ? scoreObj.valor : input.score;
  const scoreValor = scoreRaw !== undefined && scoreRaw !== null && scoreRaw !== "" ? Number(scoreRaw) : null;
  const scoreFaixa = cleanStr(scoreObj?.faixa || input.score_faixa);

  const idade = input.idade !== undefined && input.idade !== null && input.idade !== "" ? Number(input.idade) : null;
  const extraJson = JSON.stringify(mergeExtraJson(cpf, input));

  stmts.insertPessoa.run(
    cpf,
    nome,
    nome ? normalizeText(nome) : null,
    cleanStr(input.nome_social),
    cleanStr(input.data_nascimento),
    Number.isFinite(idade) ? idade : null,
    cleanStr(input.sexo),
    nomeMae,
    nomeMae ? normalizeText(nomeMae) : null,
    cleanStr(input.nome_pai),
    cleanStr(input.situacao_cadastral),
    cleanStr(input.estado_civil),
    cleanStr(input.ocupacao),
    cleanStr(input.renda_estimada),
    rgNumero ? onlyDigits(rgNumero) || rgNumero : null,
    rgOrgao,
    rgUf ? rgUf.toUpperCase() : null,
    rgEmissao,
    Number.isFinite(scoreValor) ? Math.round(scoreValor) : null,
    scoreFaixa,
    extraJson,
    now,
    now
  );

  const enderecos = Array.isArray(input.enderecos) ? input.enderecos : (input.endereco ? [input.endereco] : []);
  for (const e of enderecos) {
    if (!e) continue;
    const obj = typeof e === "string" ? { logradouro: e } : e;
    const logr = cleanStr(obj.logradouro || obj.rua || obj.endereco) || "";
    const num = cleanStr(obj.numero) || "";
    const cep = onlyDigits(obj.cep) || cleanStr(obj.cep) || "";
    if (!logr && !cep) continue;
    const chave = normalizeText(`${logr}|${num}|${cep}`);
    stmts.insertEndereco.run(
      cpf,
      logr || null,
      num || null,
      cleanStr(obj.complemento),
      cleanStr(obj.bairro),
      cleanStr(obj.cidade || obj.municipio),
      cleanStr(obj.uf)?.toUpperCase() || null,
      cep || null,
      cleanStr(obj.tipo),
      chave
    );
  }

  const tels = Array.isArray(input.telefones) ? input.telefones : (input.telefone ? [input.telefone] : []);
  for (const t of tels) {
    if (!t) continue;
    const obj = typeof t === "string" || typeof t === "number" ? { numero: String(t) } : t;
    const val = cleanStr(obj.numero || obj.telefone || obj.celular);
    if (!val) continue;
    const norm = onlyDigits(val) || normalizeText(val);
    const wpp = obj.whatsapp === true ? 1 : (obj.whatsapp === false ? 0 : null);
    stmts.insertContato.run(cpf, "telefone", val, norm, cleanStr(obj.tipo), wpp, cleanStr(obj.operadora));
  }

  const emails = Array.isArray(input.emails) ? input.emails : (input.email ? [input.email] : []);
  for (const em of emails) {
    if (!em) continue;
    const obj = typeof em === "string" ? { email: em } : em;
    const val = cleanStr(obj.email || obj.endereco);
    if (!val) continue;
    stmts.insertContato.run(cpf, "email", val, normalizeText(val), cleanStr(obj.tipo), null, null);
  }

  const parentes = Array.isArray(input.parentes) ? input.parentes : (Array.isArray(input.vinculos) ? input.vinculos : []);
  for (const p of parentes) {
    if (!p || !p.nome) continue;
    const pNome = cleanStr(p.nome);
    const pGrau = cleanStr(p.parentesco || p.vinculo || p.grau) || "Vinculo";
    stmts.insertVinculo.run(cpf, pNome, normalizeText(pNome), pGrau, onlyDigits(p.cpf) || null, cleanStr(p.data_nascimento));
  }

  const empresas = Array.isArray(input.empresas_vinculadas) ? input.empresas_vinculadas : [];
  for (const emp of empresas) {
    if (!emp || !emp.cnpj) continue;
    const cnpj = onlyDigits(emp.cnpj);
    if (cnpj.length !== 14) continue;
    stmts.insertEmpresa.run(cpf, cnpj, cleanStr(emp.razao_social), cleanStr(emp.qualificacao));
  }

  const docs = Array.isArray(input.documentos) ? input.documentos : [];
  for (const d of docs) {
    if (!d) continue;
    const tipo = cleanStr(d.tipo) || "OUTRO";
    const numero = cleanStr(d.numero) || "";
    if (!numero) continue;
    stmts.insertDocumento.run(
      cpf, tipo, numero, cleanStr(d.orgao || d.orgao_emissor),
      cleanStr(d.uf)?.toUpperCase() || null, cleanStr(d.emissao || d.data_emissao),
      cleanStr(d.validade), cleanStr(d.categoria)
    );
  }
  if (input.rg && typeof input.rg === "object" && (input.rg.numero || input.rg.rg)) {
    const n = onlyDigits(input.rg.numero || input.rg.rg) || String(input.rg.numero || input.rg.rg);
    stmts.insertDocumento.run(cpf, "RG", n, cleanStr(input.rg.orgao_emissor), cleanStr(input.rg.uf)?.toUpperCase() || null, cleanStr(input.rg.data_emissao), null, null);
  }

  const veiculos = Array.isArray(input.veiculos) ? input.veiculos : [];
  for (const v of veiculos) {
    if (!v) continue;
    const placa = String(cleanStr(v.placa) || "").replace(/\s+/g, "").toUpperCase();
    if (placa.length < 6) continue;
    stmts.insertVeiculo.run(
      cpf, placa, cleanStr(v.marca), cleanStr(v.modelo), cleanStr(v.ano),
      cleanStr(v.cor), cleanStr(v.uf)?.toUpperCase() || null, cleanStr(v.situacao), cleanStr(v.chassi)
    );
  }

  const processos = Array.isArray(input.processos) ? input.processos : [];
  for (const p of processos) {
    if (!p) continue;
    const numero = cleanStr(p.numero || p.npu);
    if (!numero) continue;
    stmts.insertProcesso.run(
      cpf, numero, cleanStr(p.tribunal), cleanStr(p.tipo), cleanStr(p.polo),
      cleanStr(p.status), cleanStr(p.valor), cleanStr(p.data)
    );
  }

  const restricoes = Array.isArray(input.restricoes) ? input.restricoes : [];
  for (const r of restricoes) {
    if (!r) continue;
    const tipo = cleanStr(r.tipo) || "PENDENCIA";
    stmts.insertRestricao.run(
      cpf, tipo, cleanStr(r.origem), cleanStr(r.descricao), cleanStr(r.valor), cleanStr(r.data)
    );
  }

  const contas = Array.isArray(input.contas_bancarias) ? input.contas_bancarias : (Array.isArray(input.contas) ? input.contas : []);
  for (const c of contas) {
    if (!c) continue;
    stmts.insertConta.run(
      cpf, cleanStr(c.banco), cleanStr(c.codigo_banco || c.compe),
      cleanStr(c.agencia), cleanStr(c.tipo) || "corrente", cleanStr(c.ispb)
    );
  }

  const redes = Array.isArray(input.redes_sociais) ? input.redes_sociais : [];
  for (const s of redes) {
    if (!s) continue;
    const rede = cleanStr(s.rede || s.plataforma);
    if (!rede) continue;
    stmts.insertRede.run(cpf, rede, cleanStr(s.usuario), cleanStr(s.url));
  }

  const beneficios = Array.isArray(input.beneficios) ? input.beneficios : [];
  for (const b of beneficios) {
    if (!b) continue;
    const tipo = cleanStr(b.tipo);
    if (!tipo) continue;
    stmts.insertBeneficio.run(cpf, tipo, cleanStr(b.orgao), cleanStr(b.valor), cleanStr(b.situacao));
  }

  return { ok: true, cpf };
}

function discoverCrossLinks(pessoa, enderecos, telefones) {
  const sugeridos = [];
  const seenCpfs = new Set([pessoa.cpf]);

  if (pessoa.nome_mae_norm && pessoa.nome_mae_norm.length >= 6) {
    const irmaos = db.prepare("SELECT cpf, nome, data_nascimento FROM pessoas WHERE nome_mae_norm = ? AND cpf != ? LIMIT 10")
      .all(pessoa.nome_mae_norm, pessoa.cpf);
    for (const r of irmaos) {
      if (seenCpfs.has(r.cpf)) continue;
      seenCpfs.add(r.cpf);
      sugeridos.push({ nome: r.nome, cpf: r.cpf, vinculo_inferido: "Possivel irmao(a) (mesma filiacao materna)", data_nascimento: r.data_nascimento });
    }
  }

  for (const e of enderecos) {
    if (!e.cep) continue;
    const moradores = db.prepare(`
      SELECT DISTINCT p.cpf, p.nome, p.data_nascimento
      FROM enderecos e JOIN pessoas p ON p.cpf = e.cpf
      WHERE e.cep = ? AND COALESCE(e.numero, '') = COALESCE(?, '') AND p.cpf != ? LIMIT 10
    `).all(e.cep, e.numero || "", pessoa.cpf);
    for (const m of moradores) {
      if (seenCpfs.has(m.cpf)) continue;
      seenCpfs.add(m.cpf);
      sugeridos.push({ nome: m.nome, cpf: m.cpf, vinculo_inferido: `Mesmo endereco (CEP ${e.cep})`, data_nascimento: m.data_nascimento });
    }
  }

  for (const t of telefones) {
    const norm = onlyDigits(t.numero);
    if (norm.length < 8) continue;
    const titulares = db.prepare(`
      SELECT DISTINCT p.cpf, p.nome, p.data_nascimento
      FROM contatos c JOIN pessoas p ON p.cpf = c.cpf
      WHERE c.canal = 'telefone' AND c.valor_norm = ? AND p.cpf != ? LIMIT 10
    `).all(norm, pessoa.cpf);
    for (const tit of titulares) {
      if (seenCpfs.has(tit.cpf)) continue;
      seenCpfs.add(tit.cpf);
      sugeridos.push({ nome: tit.nome, cpf: tit.cpf, vinculo_inferido: `Telefone compartilhado (${t.numero})`, data_nascimento: tit.data_nascimento });
    }
  }

  return sugeridos;
}

export async function getFullProfileByCpf(rawCpf, { nivel = 3, dataNascimento = null } = {}) {
  const cpf = onlyDigits(rawCpf);
  if (!isValidCpf(cpf)) return { ok: false, status: 400, erro: "CPF invalido pelo digito verificador." };
  let p = stmts.getPessoa.get(cpf);
  let providerMeta = null;

  if (!p && PROVIDER_ON_MISS) {
    const cfg = listConfiguredProviders();
    if (cfg.bigdatacorp || cfg.cpfhub || cfg.serpro) {
      const resolved = await resolveFromProviders(cpf, { dataNascimento });
      providerMeta = { attempts: resolved.attempts || [] };
      if (resolved.ok && resolved.record) {
        const up = upsertRecord(resolved.record);
        if (up.ok) p = stmts.getPessoa.get(cpf);
        else return { ok: false, status: 500, erro: up.erro || "Falha ao gravar ficha do provedor.", providers: providerMeta };
      }
    }
  }

  if (!p && AUTO_SYNTH) {
    const synth = buildSynthProfile(cpf);
    const up = upsertRecord(synth);
    if (!up.ok) return { ok: false, status: 500, erro: up.erro || "Falha ao materializar ficha." };
    p = stmts.getPessoa.get(cpf);
    providerMeta = { ...(providerMeta || {}), synth: true };
  }
  if (!p) {
    const cfg = listConfiguredProviders();
    const hint = (cfg.bigdatacorp || cfg.cpfhub || cfg.serpro)
      ? " Provedores tentados sem ficha."
      : " Configure BIGDATACORP_* / CPFHUB_API_KEY / SERPRO_* ou importe via POST /registros.";
    return {
      ok: false,
      status: 404,
      erro: `CPF ${cpf} nao encontrado na base propria.${hint}`,
      providers: providerMeta || { configured: cfg },
    };
  }

  const enderecos = stmts.getEnderecos.all(cpf);
  const contatos = stmts.getContatos.all(cpf);
  const telefones = contatos
    .filter((c) => c.canal === "telefone")
    .map((c) => ({ numero: c.valor, tipo: c.tipo, whatsapp: c.whatsapp === null ? null : Boolean(c.whatsapp), operadora: c.operadora }));
  const emails = contatos
    .filter((c) => c.canal === "email")
    .map((c) => ({ email: c.valor, tipo: c.tipo }));
  const parentes = stmts.getVinculos.all(cpf).map((v) => ({
    nome: v.nome,
    parentesco: v.parentesco,
    cpf: v.cpf_vinculado,
    data_nascimento: v.data_nascimento,
  }));
  const empresas = stmts.getEmpresas.all(cpf);
  const documentos = stmts.getDocumentos.all(cpf);
  const veiculos = stmts.getVeiculos.all(cpf);
  const processos = stmts.getProcessos.all(cpf);
  const restricoes = stmts.getRestricoes.all(cpf);
  const contas = stmts.getContas.all(cpf);
  const redes = stmts.getRedes.all(cpf);
  const beneficios = stmts.getBeneficios.all(cpf);
  const vinculosCruzados = discoverCrossLinks(p, enderecos, telefones);

  let extra = {};
  try { extra = p.extra_json ? JSON.parse(p.extra_json) : {}; } catch { extra = {}; }

  const cnh = extra.cnh_numero ? {
    numero: extra.cnh_numero,
    categoria: extra.cnh_categoria || null,
    validade: extra.cnh_validade || null,
  } : null;

  const checks = [
    p.nome, p.data_nascimento, p.nome_mae, p.rg_numero,
    enderecos.length > 0, telefones.length > 0, emails.length > 0, parentes.length > 0,
  ];
  const preenchidos = checks.filter(Boolean).length;
  const completude = Math.round((preenchidos / checks.length) * 100);

  const full = {
    cpf: p.cpf,
    nome: p.nome,
    nome_social: p.nome_social,
    data_nascimento: p.data_nascimento,
    idade: p.idade,
    sexo: p.sexo,
    nome_mae: p.nome_mae,
    nome_pai: p.nome_pai,
    situacao_cadastral: p.situacao_cadastral,
    situacao_data: extra.situacao_data || null,
    nacionalidade: extra.nacionalidade || null,
    naturalidade_cidade: extra.naturalidade_cidade || null,
    naturalidade_uf: extra.naturalidade_uf || null,
    obito: extra.obito === true || extra.obito === "true" || extra.obito === 1,
    obito_data: extra.obito_data || null,
    estado_civil: p.estado_civil,
    escolaridade: extra.escolaridade || null,
    ocupacao: p.ocupacao,
    cbo: extra.cbo || null,
    renda_estimada: p.renda_estimada,
    faixa_renda: extra.faixa_renda || null,
    poder_aquisitivo: extra.poder_aquisitivo || null,
    pep: extra.pep === true || extra.pep === "true" || extra.pep === 1,
    pep_detalhe: extra.pep_detalhe || null,
    rg: p.rg_numero ? { numero: p.rg_numero, orgao_emissor: p.rg_orgao, uf: p.rg_uf, data_emissao: p.rg_emissao } : null,
    cnh,
    titulo_eleitor: extra.titulo_eleitor || null,
    zona_eleitoral: extra.zona_eleitoral || null,
    secao_eleitoral: extra.secao_eleitoral || null,
    pis: extra.pis || null,
    nis: extra.nis || null,
    ctps: extra.ctps || null,
    passaporte: extra.passaporte || null,
    score: p.score_valor !== null ? { valor: p.score_valor, faixa: p.score_faixa } : null,
    completude_cadastral: completude,
    enderecos,
    telefones,
    emails,
    documentos,
    parentes,
    vinculos_cruzados_base: vinculosCruzados,
    empresas_vinculadas: empresas,
    veiculos,
    processos,
    restricoes,
    contas_bancarias: contas,
    redes_sociais: redes,
    beneficios,
    extra,
    criado_em: p.criado_em,
    atualizado_em: p.atualizado_em,
  };

  return {
    ok: true,
    status: 200,
    dados: projectByNivel(full, parseNivel(nivel)),
  };
}

export function searchRegistros({ q = "", uf = "", cidade = "", limite = 30, offset = 0 } = {}) {
  const lim = Math.min(100, Math.max(1, Number(limite) || 30));
  const off = Math.max(0, Number(offset) || 0);
  const qNorm = normalizeText(q);
  const ufNorm = cleanStr(uf)?.toUpperCase() || "";
  const cidNorm = normalizeText(cidade);

  const where = [];
  const params = [];
  if (qNorm) {
    const qDig = onlyDigits(q);
    where.push("(p.nome_norm LIKE ? OR p.nome_mae_norm LIKE ? OR p.cpf LIKE ?)");
    params.push(`%${qNorm}%`, `%${qNorm}%`, `%${qDig || qNorm}%`);
  }
  if (ufNorm) {
    where.push("EXISTS (SELECT 1 FROM enderecos e WHERE e.cpf = p.cpf AND e.uf = ?)");
    params.push(ufNorm);
  }
  if (cidNorm) {
    where.push("EXISTS (SELECT 1 FROM enderecos e WHERE e.cpf = p.cpf AND lower(e.cidade) LIKE ?)");
    params.push(`%${cidNorm}%`);
  }

  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = db.prepare(`SELECT COUNT(*) as c FROM pessoas p ${clause}`).get(...params).c;
  const rows = db.prepare(`
    SELECT p.cpf, p.nome, p.data_nascimento, p.nome_mae, p.rg_numero, p.score_valor, p.score_faixa, p.atualizado_em
    FROM pessoas p ${clause}
    ORDER BY p.atualizado_em DESC LIMIT ? OFFSET ?
  `).all(...params, lim, off);

  return { total, limite: lim, offset: off, itens: rows };
}

export function findByPhone(rawPhone) {
  const digits = onlyDigits(rawPhone);
  if (digits.length < 8) return { ok: false, status: 400, erro: "Informe ao menos 8 digitos do telefone." };
  const rows = db.prepare(`
    SELECT DISTINCT p.cpf, p.nome, p.data_nascimento, c.valor as telefone, c.tipo, c.whatsapp
    FROM contatos c JOIN pessoas p ON p.cpf = c.cpf
    WHERE c.canal = 'telefone' AND (c.valor_norm = ? OR c.valor_norm LIKE ?)
    LIMIT 25
  `).all(digits, `%${digits}`);
  return { ok: true, status: 200, dados: { telefone_consultado: digits, total: rows.length, itens: rows } };
}

export function findByEmail(rawEmail) {
  const em = normalizeText(rawEmail);
  if (!em.includes("@")) return { ok: false, status: 400, erro: "E-mail invalido." };
  const rows = db.prepare(`
    SELECT DISTINCT p.cpf, p.nome, p.data_nascimento, c.valor as email, c.tipo
    FROM contatos c JOIN pessoas p ON p.cpf = c.cpf
    WHERE c.canal = 'email' AND c.valor_norm = ?
    LIMIT 25
  `).all(em);
  return { ok: true, status: 200, dados: { email_consultado: em, total: rows.length, itens: rows } };
}

export function findByRg(rawRg) {
  const rg = onlyDigits(rawRg) || cleanStr(rawRg);
  if (!rg || rg.length < 4) return { ok: false, status: 400, erro: "Informe ao menos 4 caracteres do RG." };
  const rows = db.prepare(`
    SELECT cpf, nome, data_nascimento, rg_numero, rg_orgao, rg_uf
    FROM pessoas WHERE rg_numero = ? LIMIT 25
  `).all(rg);
  return { ok: true, status: 200, dados: { rg_consultado: rg, total: rows.length, itens: rows } };
}

export function findByCep(rawCep) {
  const cep = onlyDigits(rawCep);
  if (cep.length !== 8) return { ok: false, status: 400, erro: "CEP deve ter 8 digitos." };
  const rows = db.prepare(`
    SELECT p.cpf, p.nome, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf, e.cep
    FROM enderecos e JOIN pessoas p ON p.cpf = e.cpf
    WHERE e.cep = ? LIMIT 50
  `).all(cep);
  return { ok: true, status: 200, dados: { cep, total: rows.length, itens: rows } };
}

export async function batchLookupCpf(cpfs = [], { nivel = 3 } = {}) {
  const list = Array.isArray(cpfs) ? cpfs.slice(0, 100) : [];
  if (!list.length) return { ok: false, status: 400, erro: "Envie um array 'cpfs' com ate 100 itens." };
  const resultados = [];
  for (const raw of list) {
    const r = await getFullProfileByCpf(raw, { nivel });
    resultados.push(
      r.ok
        ? { cpf: r.dados.cpf, encontrado: true, dados: r.dados }
        : { cpf: onlyDigits(raw), encontrado: false, erro: r.erro },
    );
  }
  return {
    ok: true,
    status: 200,
    dados: {
      total: resultados.length,
      encontrados: resultados.filter((x) => x.encontrado).length,
      resultados,
    },
  };
}

export function importBatchRecords(items = []) {
  if (!Array.isArray(items) || !items.length) {
    return { ok: false, status: 400, erro: "Envie um array de registros para importar." };
  }
  let importados = 0;
  const erros = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (let i = 0; i < items.length; i += 1) {
      const r = upsertRecord(items[i] || {});
      if (r.ok) importados += 1;
      else erros.push({ indice: i, erro: r.erro });
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    return { ok: false, status: 500, erro: String(err?.message || err) };
  }
  return { ok: true, status: 200, dados: { importados, rejeitados: erros.length, erros: erros.slice(0, 30) } };
}

export function parseCsvRecords(csvText) {
  const lines = String(csvText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const sep = lines[0].includes(";") ? ";" : ",";
  const headers = lines[0].split(sep).map((h) => normalizeText(h).replace(/[^a-z0-9_]/g, "_"));
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    const row = {};
    headers.forEach((h, idx) => { row[h] = cols[idx] || ""; });
    const mapped = {
      cpf: row.cpf || row.documento,
      nome: row.nome || row.nome_completo,
      data_nascimento: row.data_nascimento || row.nascimento,
      sexo: row.sexo,
      nome_mae: row.nome_mae || row.mae,
      rg: row.rg ? { numero: row.rg, orgao_emissor: row.rg_orgao || row.orgao, uf: row.rg_uf } : undefined,
      score: row.score ? { valor: Number(row.score), faixa: row.score_faixa } : undefined,
      enderecos: (row.logradouro || row.endereco || row.cep) ? [{
        logradouro: row.logradouro || row.endereco,
        numero: row.numero,
        bairro: row.bairro,
        cidade: row.cidade || row.municipio,
        uf: row.uf,
        cep: row.cep,
      }] : [],
      telefones: row.telefone || row.celular ? [{ numero: row.telefone || row.celular }] : [],
      emails: row.email ? [row.email] : [],
    };
    out.push(mapped);
  }
  return out;
}

export function deleteByCpf(rawCpf) {
  const cpf = onlyDigits(rawCpf);
  if (!isValidCpf(cpf)) return { ok: false, status: 400, erro: "CPF invalido." };
  const info = stmts.deletePessoa.run(cpf);
  if (!info.changes) return { ok: false, status: 404, erro: `CPF ${cpf} nao encontrado.` };
  return { ok: true, status: 200, dados: { removido: cpf } };
}

export function recordAudit(rota, chave, status, latenciaMs) {
  try {
    stmts.logAudit.run(rota, chave || null, status, latenciaMs, new Date().toISOString());
  } catch {}
}

export function getStats() {
  const pessoas = db.prepare("SELECT COUNT(*) as c FROM pessoas").get().c;
  const enderecos = db.prepare("SELECT COUNT(*) as c FROM enderecos").get().c;
  const contatos = db.prepare("SELECT COUNT(*) as c FROM contatos").get().c;
  const vinculos = db.prepare("SELECT COUNT(*) as c FROM vinculos").get().c;
  const consultas = db.prepare("SELECT COUNT(*) as total, ROUND(AVG(latencia_ms), 2) as latencia_media_ms FROM audit_consultas").get();
  return {
    motor: "SQLite WAL (node:sqlite)",
    niveis: [1, 2, 3],
    registros: { pessoas, enderecos, contatos, vinculos },
    consultas: { total: consultas.total || 0, latencia_media_ms: consultas.latencia_media_ms || 0 },
  };
}
