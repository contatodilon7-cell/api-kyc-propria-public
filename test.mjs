import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3898;
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = "chave-teste-kyc";
const TEST_DB = path.join(__dirname, "data", "kyc-test.sqlite");

function makeCpf(base9) {
  const digits = base9.split("").map(Number);
  const calc = (arr) => {
    let s = 0;
    for (let i = 0; i < arr.length; i += 1) s += arr[i] * (arr.length + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = calc(digits);
  const d2 = calc([...digits, d1]);
  return digits.join("") + d1 + d2;
}

async function waitHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Servidor api-kyc-propria nao subiu.");
}

async function run() {
  for (const ext of ["", "-wal", "-shm"]) {
    if (fs.existsSync(TEST_DB + ext)) fs.unlinkSync(TEST_DB + ext);
  }

  const proc = spawn(process.execPath, ["--no-warnings", "server.js"], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", API_KEY: KEY, KYC_DB_PATH: TEST_DB },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitHealth();

    const h = await fetch(`${BASE}/health`).then((r) => r.json());
    assert.equal(h.ok, true);
    assert.equal(h.versao, "3.2.0");
    assert.match(h.motor, /SQLite WAL/);
    assert.equal(h.niveis.length, 3);

    const docs = await fetch(`${BASE}/docs`).then((r) => r.json());
    assert.equal(docs.openapi, "3.0.3");
    assert.ok(docs.paths["/buscar/telefone/{numero}"]);
    console.log("OK [1] GET /health (v3.2.0 SQLite WAL + providers + 3 niveis) e GET /docs (OpenAPI)");

    const cpf1 = makeCpf("529982247");
    const cpf2 = makeCpf("111444777");
    const noAuth = await fetch(`${BASE}/cpf/${cpf1}`);
    assert.equal(noAuth.status, 401);
    console.log("OK [2] Bloqueio 401 sem API_KEY");

    const hdrs = { "Content-Type": "application/json", "X-API-Key": KEY };
    const r1 = await fetch(`${BASE}/registros`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({
        cpf: cpf1,
        nome: "Carlos Eduardo Silva",
        data_nascimento: "1988-03-22",
        sexo: "M",
        nome_mae: "Ana Maria Silva",
        rg: { numero: "445556661", orgao_emissor: "SSP", uf: "SP" },
        score: { valor: 810, faixa: "Excelente" },
        enderecos: [{ logradouro: "Rua das Flores", numero: "250", bairro: "Centro", cidade: "Campinas", uf: "SP", cep: "13010000" }],
        telefones: [{ numero: "19999887766", tipo: "Celular", whatsapp: true }],
        emails: ["carlos@exemplo.com.br"],
        parentes: [{ nome: "Ana Maria Silva", parentesco: "Mae" }],
        nacionalidade: "Brasileira",
        naturalidade_cidade: "Campinas",
        naturalidade_uf: "SP",
        pep: false,
        cnh: { numero: "12345678900", categoria: "B", validade: "2028-01-01" },
        veiculos: [{ placa: "ABC1D23", marca: "Fiat", modelo: "Argo", ano: "2022", uf: "SP" }],
        processos: [{ numero: "0000001-23.2024.8.26.0100", tribunal: "TJSP", polo: "Reu", status: "Ativo" }],
        restricoes: [{ tipo: "Protesto", origem: "Cartorio", descricao: "Titulo protestado", valor: "1200.00" }],
        empresas_vinculadas: [{ cnpj: "00000000000191", razao_social: "BANCO DO BRASIL SA", qualificacao: "Socio" }],
      }),
    });
    assert.equal(r1.status, 201);

    // Merge inteligente: adiciona 2o telefone sem apagar o 1o
    const r1Merge = await fetch(`${BASE}/registros`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({
        cpf: cpf1,
        telefones: [{ numero: "1932321000", tipo: "Fixo" }],
      }),
    });
    assert.equal(r1Merge.status, 201);
    const mergeJson = await r1Merge.json();
    assert.equal(mergeJson.dados.telefones.length, 2);
    assert.equal(mergeJson.dados.nome, "Carlos Eduardo Silva");
    console.log("OK [3] POST /registros + merge inteligente sem perda de dados");

    // Cria 2o registro com mesma mae e mesmo CEP para testar descoberta de vinculos cruzados
    await fetch(`${BASE}/registros`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({
        cpf: cpf2,
        nome: "Lucas Eduardo Silva",
        nome_mae: "Ana Maria Silva",
        enderecos: [{ logradouro: "Rua das Flores", numero: "250", cidade: "Campinas", uf: "SP", cep: "13010000" }],
      }),
    });

    const full = await fetch(`${BASE}/cpf/${cpf1}`, { headers: { Authorization: `Bearer ${KEY}` } }).then((r) => r.json());
    assert.equal(full.dados.completude_cadastral, 100);
    assert.ok(full.dados.vinculos_cruzados_base.some((v) => v.cpf === cpf2));
    console.log("OK [4] GET /cpf/:cpf + completude 100% + descoberta automatica de vinculos");

    const byTel = await fetch(`${BASE}/buscar/telefone/19999887766`, { headers: hdrs }).then((r) => r.json());
    assert.equal(byTel.dados.total, 1);
    const byEmail = await fetch(`${BASE}/buscar/email/carlos@exemplo.com.br`, { headers: hdrs }).then((r) => r.json());
    assert.equal(byEmail.dados.total, 1);
    const byRg = await fetch(`${BASE}/buscar/rg/445556661`, { headers: hdrs }).then((r) => r.json());
    assert.equal(byRg.dados.total, 1);
    const byCep = await fetch(`${BASE}/buscar/cep/13010000`, { headers: hdrs }).then((r) => r.json());
    assert.equal(byCep.dados.total, 2);
    const byNome = await fetch(`${BASE}/buscar/nome?q=Carlos&uf=SP`, { headers: hdrs }).then((r) => r.json());
    assert.equal(byNome.total, 1);
    console.log("OK [5] Buscas reversas (telefone, email, RG, CEP, nome+UF)");

    const lote = await fetch(`${BASE}/lote`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ cpfs: [cpf1, cpf2, "00000000000"] }),
    }).then((r) => r.json());
    assert.equal(lote.dados.encontrados, 2);
    console.log("OK [6] POST /lote");

    const cpf3 = makeCpf("987654321");
    const csvImp = await fetch(`${BASE}/registros/importar`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ csv: `cpf;nome;cidade;uf;telefone\n${cpf3};Juliana Alves;Curitiba;PR;41988887777` }),
    }).then((r) => r.json());
    assert.equal(csvImp.importados, 1);
    console.log("OK [7] POST /registros/importar (CSV em transacao unica)");

    const stats = await fetch(`${BASE}/stats`, { headers: hdrs }).then((r) => r.json());
    assert.equal(stats.dados.registros.pessoas, 3);
    const del = await fetch(`${BASE}/registros/${cpf3}`, { method: "DELETE", headers: hdrs });
    assert.equal(del.status, 200);
    console.log("OK [8] GET /stats e DELETE /registros/:cpf");

    const n1 = await fetch(`${BASE}/cpf/${cpf1}?nivel=1`, { headers: hdrs }).then((r) => r.json());
    assert.equal(n1.dados.nivel.codigo, 1);
    assert.equal(n1.dados.nome, "Carlos Eduardo Silva");
    assert.equal(n1.dados.enderecos, undefined);
    assert.equal(n1.dados.parentes, undefined);
    assert.equal(n1.dados.veiculos, undefined);
    assert.ok(n1.dados.campos_bloqueados.some((c) => c.campo === "enderecos" && c.desbloqueia_em === 2));
    assert.ok(n1.dados.campos_bloqueados.some((c) => c.campo === "parentes" && c.desbloqueia_em === 3));

    const n2 = await fetch(`${BASE}/cpf/${cpf1}/nivel/2`, { headers: hdrs }).then((r) => r.json());
    assert.equal(n2.dados.nivel.codigo, 2);
    assert.ok(n2.dados.enderecos.length >= 1);
    assert.ok(n2.dados.score.valor >= 800);
    assert.equal(n2.dados.parentes, undefined);
    assert.equal(n2.dados.veiculos, undefined);
    assert.ok(n2.dados.cnh.numero);

    const n3 = await fetch(`${BASE}/cpf/${cpf1}?nivel=3`, { headers: hdrs }).then((r) => r.json());
    assert.equal(n3.dados.nivel.codigo, 3);
    assert.equal(n3.dados.veiculos[0].placa, "ABC1D23");
    assert.equal(n3.dados.processos[0].tribunal, "TJSP");
    assert.equal(n3.dados.restricoes[0].tipo, "Protesto");
    assert.equal(n3.dados.empresas_vinculadas[0].cnpj, "00000000000191");
    assert.ok(n3.dados.parentes.length >= 1);
    console.log("OK [9] Tres niveis de CPF (N1 basico, N2 contato/renda/score, N3 tudo 360)");

    console.log("\nTodos os testes da api-kyc-propria v3.2.0 passaram.");
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => {
      proc.once("exit", r);
      setTimeout(r, 1000);
    });
    for (const ext of ["", "-wal", "-shm"]) {
      if (fs.existsSync(TEST_DB + ext)) fs.unlinkSync(TEST_DB + ext);
    }
  }
}

run().catch((err) => {
  console.error("FALHA:", err);
  process.exit(1);
});
