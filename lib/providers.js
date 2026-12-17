// language: Node 22 ESM — upstream KYC providers (Serpro / BigDataCorp / CPFHub)
// Cascade on cache miss. Never invents person data.

const SERPRO_TRIAL_BASE =
  process.env.SERPRO_CPF_BASE ||
  "https://gateway.apiserpro.serpro.gov.br/consulta-cpf-df-trial/v3";
const SERPRO_PROD_BASE =
  process.env.SERPRO_CPF_PROD_BASE ||
  "https://gateway.apiserpro.serpro.gov.br/consulta-cpf-df/v3";
const SERPRO_TOKEN = String(process.env.SERPRO_ACCESS_TOKEN || "").trim();
const SERPRO_CONSUMER_KEY = String(process.env.SERPRO_CONSUMER_KEY || "").trim();
const SERPRO_CONSUMER_SECRET = String(process.env.SERPRO_CONSUMER_SECRET || "").trim();
const SERPRO_MODE = String(process.env.SERPRO_MODE || "trial").trim().toLowerCase();

const BDC_ACCESS = String(process.env.BIGDATACORP_ACCESS_TOKEN || "").trim();
const BDC_TOKEN_ID = String(process.env.BIGDATACORP_TOKEN_ID || "").trim();
const BDC_URL =
  process.env.BIGDATACORP_URL || "https://plataforma.bigdatacorp.com.br/pessoas";
const BDC_DATASETS =
  process.env.BIGDATACORP_DATASETS ||
  "basic_data,emails_extended,phones_extended,addresses_extended,financial_data,occupation_data";

const CPFHUB_KEY = String(process.env.CPFHUB_API_KEY || "").trim();
const CPFHUB_URL = process.env.CPFHUB_URL || "https://api.cpfhub.io/cpf";

const FETCH_TIMEOUT_MS = Number(process.env.KYC_PROVIDER_TIMEOUT_MS || 12_000);

let serproCachedToken = { value: "", expiresAt: 0 };

function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function formatNascSerpro(isoOrBr) {
  const s = String(isoOrBr || "").trim();
  const ddmmyyyy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (ddmmyyyy) return `${ddmmyyyy[1]}${ddmmyyyy[2]}${ddmmyyyy[3]}`;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}${iso[2]}${iso[1]}`;
  const digits = onlyDigits(s);
  if (digits.length === 8) return digits;
  return "";
}

async function fetchJson(url, options = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { _raw: text };
    }
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(t);
  }
}

export function listConfiguredProviders() {
  return {
    serpro: Boolean(SERPRO_TOKEN || (SERPRO_CONSUMER_KEY && SERPRO_CONSUMER_SECRET)),
    serpro_mode: SERPRO_MODE,
    bigdatacorp: Boolean(BDC_ACCESS && BDC_TOKEN_ID),
    cpfhub: Boolean(CPFHUB_KEY),
  };
}

async function getSerproBearer() {
  if (SERPRO_TOKEN) return SERPRO_TOKEN;
  if (!(SERPRO_CONSUMER_KEY && SERPRO_CONSUMER_SECRET)) return "";
  if (serproCachedToken.value && Date.now() < serproCachedToken.expiresAt - 60_000) {
    return serproCachedToken.value;
  }
  const basic = Buffer.from(`${SERPRO_CONSUMER_KEY}:${SERPRO_CONSUMER_SECRET}`).toString("base64");
  const res = await fetchJson("https://gateway.apiserpro.serpro.gov.br/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok || !res.body?.access_token) return "";
  serproCachedToken = {
    value: res.body.access_token,
    expiresAt: Date.now() + Number(res.body.expires_in || 3600) * 1000,
  };
  return serproCachedToken.value;
}

/** Serpro CPF: needs CPF + birth date. Trial returns mock for listed CPFs. */
export async function fetchSerproCpf(cpf, dataNascimento) {
  const digits = onlyDigits(cpf);
  const nasc = formatNascSerpro(dataNascimento);
  if (!nasc) {
    return { ok: false, provider: "serpro", erro: "Serpro exige data_nascimento (DDMMAAAA)." };
  }
  const bearer = await getSerproBearer();
  if (!bearer) {
    return { ok: false, provider: "serpro", erro: "Serpro sem token (SERPRO_ACCESS_TOKEN ou consumer key/secret)." };
  }
  const base = SERPRO_MODE === "prod" ? SERPRO_PROD_BASE : SERPRO_TRIAL_BASE;
  const res = await fetchJson(`${base}/cpf/${digits}/${nasc}`, {
    method: "GET",
    headers: { accept: "application/json", Authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) {
    return {
      ok: false,
      provider: "serpro",
      status: res.status,
      erro: res.body?.error_description || res.body?.message || `HTTP ${res.status}`,
    };
  }
  const sit = res.body?.situacao || {};
  const nascRaw = String(res.body?.nascimento || nasc);
  let dataIso = null;
  if (nascRaw.length === 8) {
    dataIso = `${nascRaw.slice(4, 8)}-${nascRaw.slice(2, 4)}-${nascRaw.slice(0, 2)}`;
  }
  return {
    ok: true,
    provider: "serpro",
    record: {
      cpf: digits,
      nome: res.body?.nome || null,
      data_nascimento: dataIso,
      situacao_cadastral: sit.descricao || null,
      fonte_origem: "serpro",
      extra: { serpro_ni: res.body?.ni, serpro_situacao_codigo: sit.codigo },
    },
  };
}

/** BigDataCorp pessoas API — AccessToken + TokenId. */
export async function fetchBigDataCorpCpf(cpf) {
  const digits = onlyDigits(cpf);
  if (!(BDC_ACCESS && BDC_TOKEN_ID)) {
    return { ok: false, provider: "bigdatacorp", erro: "BigDataCorp sem AccessToken/TokenId." };
  }
  const res = await fetchJson(BDC_URL, {
    method: "POST",
    headers: {
      AccessToken: BDC_ACCESS,
      TokenId: BDC_TOKEN_ID,
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({ q: `doc{${digits}}`, Datasets: BDC_DATASETS }),
  });
  if (!res.ok) {
    return {
      ok: false,
      provider: "bigdatacorp",
      status: res.status,
      erro: res.body?.Status?.message || res.body?.Message || `HTTP ${res.status}`,
    };
  }

  const result = Array.isArray(res.body?.Result) ? res.body.Result[0] : res.body?.Result || res.body;
  const basic = result?.BasicData || result?.basic_data || result?.RegistrationData || {};
  const emails = result?.Emails || result?.EmailAddresses || [];
  const phones = result?.Phones || result?.PhoneNumbers || [];
  const addresses = result?.Addresses || result?.AddressList || [];
  const fin = result?.FinancialData || result?.finantial_data || {};

  const emailList = (Array.isArray(emails) ? emails : emails?.Emails || [])
    .map((e) => ({
      email: e.EmailAddress || e.email || e.Address || null,
      tipo: e.Type || e.type || "pessoal",
    }))
    .filter((e) => e.email);

  const phoneList = (Array.isArray(phones) ? phones : phones?.Phones || [])
    .map((p) => ({
      numero: onlyDigits(p.Number || p.PhoneNumber || p.numero || ""),
      tipo: p.Type || p.type || "celular",
      operadora: p.Carrier || p.operadora || null,
      whatsapp: null,
    }))
    .filter((p) => p.numero.length >= 8);

  const addrList = (Array.isArray(addresses) ? addresses : addresses?.Addresses || []).map((a) => ({
    logradouro: a.AddressLine || a.Street || a.logradouro || null,
    numero: a.Number || a.numero || null,
    complemento: a.Complement || a.complemento || null,
    bairro: a.Neighborhood || a.bairro || null,
    cidade: a.City || a.cidade || null,
    uf: a.State || a.uf || null,
    cep: onlyDigits(a.ZipCode || a.cep || ""),
    tipo: a.Type || a.tipo || "residencial",
  }));

  const nome =
    basic.Name || basic.FullName || basic.Nome || result?.Name || null;
  if (!nome && !emailList.length && !phoneList.length) {
    return { ok: false, provider: "bigdatacorp", erro: "Resposta sem campos cadastrais." };
  }

  return {
    ok: true,
    provider: "bigdatacorp",
    record: {
      cpf: digits,
      nome,
      nome_mae: basic.MotherName || basic.NomeMae || null,
      nome_pai: basic.FatherName || basic.NomePai || null,
      data_nascimento: basic.BirthDate || basic.DataNascimento || null,
      sexo: basic.Gender || basic.Sexo || null,
      situacao_cadastral: basic.TaxIdStatus || basic.SituacaoCadastral || null,
      ocupacao: basic.Occupation || null,
      renda_estimada: fin.EstimatedIncome || fin.Income || null,
      score: fin.Score || basic.Score || null,
      emails: emailList,
      telefones: phoneList,
      enderecos: addrList,
      fonte_origem: "bigdatacorp",
      extra: { bigdatacorp_raw_keys: Object.keys(result || {}) },
    },
  };
}

/** CPFHub free/paid — name, gender, birthDate. */
export async function fetchCpfHub(cpf) {
  const digits = onlyDigits(cpf);
  if (!CPFHUB_KEY) {
    return { ok: false, provider: "cpfhub", erro: "CPFHUB_API_KEY ausente." };
  }
  const res = await fetchJson(`${CPFHUB_URL}/${digits}`, {
    method: "GET",
    headers: { "x-api-key": CPFHUB_KEY, accept: "application/json" },
  });
  if (!res.ok || !res.body?.success) {
    return {
      ok: false,
      provider: "cpfhub",
      status: res.status,
      erro: res.body?.message || res.body?.error || `HTTP ${res.status}`,
    };
  }
  const d = res.body.data || {};
  let dataIso = null;
  if (d.year && d.month && d.day) {
    dataIso = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  } else if (d.birthDate && String(d.birthDate).includes("/")) {
    const [dd, mm, yyyy] = String(d.birthDate).split("/");
    dataIso = `${yyyy}-${mm}-${dd}`;
  }
  return {
    ok: true,
    provider: "cpfhub",
    record: {
      cpf: digits,
      nome: d.name || d.nameUpper || null,
      sexo: d.gender || null,
      data_nascimento: dataIso,
      fonte_origem: "cpfhub",
    },
  };
}

/**
 * Try providers in order: BigDataCorp (rich) → CPFHub (basic) → Serpro (needs nasc).
 * Returns first successful mapped record.
 */
export async function resolveFromProviders(cpf, { dataNascimento = null } = {}) {
  const attempts = [];
  const cfg = listConfiguredProviders();

  if (cfg.bigdatacorp) {
    const r = await fetchBigDataCorpCpf(cpf);
    attempts.push({ provider: "bigdatacorp", ok: r.ok, erro: r.erro || null });
    if (r.ok) return { ok: true, record: r.record, attempts };
  }

  if (cfg.cpfhub) {
    const r = await fetchCpfHub(cpf);
    attempts.push({ provider: "cpfhub", ok: r.ok, erro: r.erro || null });
    if (r.ok) return { ok: true, record: r.record, attempts };
  }

  if (cfg.serpro) {
    const nasc = dataNascimento || null;
    if (!nasc) {
      attempts.push({
        provider: "serpro",
        ok: false,
        erro: "Pulei Serpro: falta data_nascimento no request (?nasc=).",
      });
    } else {
      const r = await fetchSerproCpf(cpf, nasc);
      attempts.push({ provider: "serpro", ok: r.ok, erro: r.erro || null });
      if (r.ok) return { ok: true, record: r.record, attempts };
    }
  }

  if (!attempts.length) {
    return {
      ok: false,
      attempts,
      erro: "Nenhum provedor configurado. Defina BIGDATACORP_* ou CPFHUB_API_KEY ou SERPRO_*.",
    };
  }
  return {
    ok: false,
    attempts,
    erro: "Provedores configurados nao retornaram ficha para este CPF.",
  };
}
