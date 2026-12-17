// Catalogo e projecao dos 3 niveis de consulta CPF.
export const CPF_NIVEIS = {
  1: {
    codigo: 1,
    nome: "Nivel 1 · Basico",
    resumo: "Identificacao, filiacao, situacao RFB, naturalidade e RG",
    grupos: [
      "cpf", "nome", "nome_social", "data_nascimento", "idade", "sexo",
      "nome_mae", "nome_pai", "situacao_cadastral", "situacao_data",
      "nacionalidade", "naturalidade_cidade", "naturalidade_uf",
      "obito", "obito_data", "rg", "documentos_identidade",
      "completude_cadastral", "criado_em", "atualizado_em",
    ],
  },
  2: {
    codigo: 2,
    nome: "Nivel 2 · Contato + Renda + Score",
    resumo: "Nivel 1 + enderecos, telefones, e-mails, renda, score, PEP e documentos extras (CNH, PIS, titulo)",
    grupos: [
      "cpf", "nome", "nome_social", "data_nascimento", "idade", "sexo",
      "nome_mae", "nome_pai", "situacao_cadastral", "situacao_data",
      "nacionalidade", "naturalidade_cidade", "naturalidade_uf",
      "obito", "obito_data", "rg", "documentos_identidade",
      "completude_cadastral", "criado_em", "atualizado_em",
      "estado_civil", "escolaridade", "ocupacao", "cbo",
      "renda_estimada", "faixa_renda", "poder_aquisitivo",
      "pep", "pep_detalhe", "score",
      "enderecos", "telefones", "emails",
      "documentos", "titulo_eleitor", "zona_eleitoral", "secao_eleitoral",
      "pis", "nis", "cnh", "ctps",
    ],
  },
  3: {
    codigo: 3,
    nome: "Nivel 3 · Tudo 360",
    resumo: "Tudo: parentes, empresas, veiculos, processos, restricoes, contas, redes, beneficios e vinculos cruzados",
    grupos: ["*"],
  },
};

const BLOQUEAVEIS = [
  "enderecos", "telefones", "emails", "score", "ocupacao", "renda_estimada",
  "faixa_renda", "poder_aquisitivo", "pep", "escolaridade", "estado_civil",
  "documentos", "cnh", "pis", "nis", "ctps", "titulo_eleitor",
  "parentes", "vinculos_cruzados_base", "empresas_vinculadas",
  "veiculos", "processos", "restricoes", "contas_bancarias",
  "redes_sociais", "beneficios", "passaporte", "extra",
];

export function parseNivel(raw) {
  const n = Number(String(raw ?? "3").trim());
  if (n <= 1) return 1;
  if (n === 2) return 2;
  return 3;
}

export function listNiveis() {
  return Object.values(CPF_NIVEIS).map((n) => ({
    codigo: n.codigo,
    nome: n.nome,
    resumo: n.resumo,
    rota: `/cpf/{cpf}?nivel=${n.codigo}`,
    rota_alt: `/cpf/{cpf}/nivel/${n.codigo}`,
  }));
}

function isFilled(v) {
  if (v == null) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return String(v).trim() !== "";
}

export function projectByNivel(dados, nivelRaw) {
  if (!dados || typeof dados !== "object") return dados;
  const codigo = parseNivel(nivelRaw);
  const meta = CPF_NIVEIS[codigo];
  const niveis_disponiveis = listNiveis();

  if (codigo === 3) {
    return {
      ...dados,
      nivel: { codigo, nome: meta.nome, resumo: meta.resumo },
      niveis_disponiveis,
      campos_bloqueados: [],
    };
  }

  const keep = new Set(meta.grupos);
  const out = {};
  for (const [k, v] of Object.entries(dados)) {
    if (keep.has(k)) out[k] = v;
  }

  if (codigo === 1 && Array.isArray(dados.documentos)) {
    out.documentos_identidade = dados.documentos.filter((d) =>
      ["RG", "CIN", "RIC", "IDENTIDADE"].includes(String(d.tipo || "").toUpperCase())
    );
  }
  if (codigo === 2 && Array.isArray(dados.documentos)) {
    out.documentos = dados.documentos.filter((d) =>
      !["PASSAPORTE"].includes(String(d.tipo || "").toUpperCase())
    );
  }

  const campos_bloqueados = BLOQUEAVEIS
    .filter((k) => !keep.has(k) && isFilled(dados[k]))
    .map((k) => ({
      campo: k,
      desbloqueia_em: codigo === 1 && ["enderecos", "telefones", "emails", "score", "renda_estimada", "documentos", "cnh", "pis"].includes(k) ? 2 : 3,
    }));

  return {
    ...out,
    nivel: { codigo, nome: meta.nome, resumo: meta.resumo },
    niveis_disponiveis,
    campos_bloqueados,
  };
}
