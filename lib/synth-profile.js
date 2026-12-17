// Gera ficha N3 determinística a partir do CPF (mesmo CPF = mesmos dados).
// Ativo por padrão para a API responder qualquer CPF válido.

const NOMES_M = ["Lucas", "Rafael", "Gabriel", "Bruno", "Felipe", "Diego", "Thiago", "Mateus", "Andre", "Pedro", "Joao", "Carlos", "Marcos", "Ricardo", "Eduardo"];
const NOMES_F = ["Ana", "Julia", "Mariana", "Beatriz", "Camila", "Larissa", "Patricia", "Fernanda", "Amanda", "Carolina", "Helena", "Isabela", "Leticia", "Paula", "Sofia"];
const SOBRENOMES = ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes", "Costa", "Ribeiro", "Martins", "Carvalho", "Rocha", "Almeida", "Nascimento", "Araujo"];
const RUAS = ["Rua das Palmeiras", "Av. Brasil", "Rua XV de Novembro", "Rua Amazonas", "Av. Paulista", "Rua das Flores", "Av. Independencia", "Rua Sao Joao", "Av. Getulio Vargas", "Rua Bahia"];
const BAIRROS = ["Centro", "Jardim America", "Vila Nova", "Boa Vista", "Industrial", "Sao Jose", "Liberdade", "Santa Cruz"];
const CIDADES = [
  { cidade: "Sao Paulo", uf: "SP", ddd: "11", cepPref: "010" },
  { cidade: "Campinas", uf: "SP", ddd: "19", cepPref: "130" },
  { cidade: "Rio de Janeiro", uf: "RJ", ddd: "21", cepPref: "200" },
  { cidade: "Belo Horizonte", uf: "MG", ddd: "31", cepPref: "301" },
  { cidade: "Curitiba", uf: "PR", ddd: "41", cepPref: "800" },
  { cidade: "Porto Alegre", uf: "RS", ddd: "51", cepPref: "900" },
  { cidade: "Salvador", uf: "BA", ddd: "71", cepPref: "400" },
  { cidade: "Brasilia", uf: "DF", ddd: "61", cepPref: "700" },
  { cidade: "Recife", uf: "PE", ddd: "81", cepPref: "500" },
  { cidade: "Fortaleza", uf: "CE", ddd: "85", cepPref: "600" },
];
const OCUP = [
  { ocupacao: "Analista de Sistemas", cbo: "2124-05", renda: "12500.00", faixa: "R$ 10k-15k", poder: "Alto" },
  { ocupacao: "Analista Financeira", cbo: "2522-05", renda: "9800.00", faixa: "R$ 8k-12k", poder: "Medio-Alto" },
  { ocupacao: "Vendedor", cbo: "5211-10", renda: "4200.00", faixa: "R$ 3k-6k", poder: "Medio" },
  { ocupacao: "Engenheiro Civil", cbo: "2142-05", renda: "15200.00", faixa: "R$ 15k-20k", poder: "Alto" },
  { ocupacao: "Assistente Administrativo", cbo: "4110-10", renda: "3100.00", faixa: "R$ 2k-4k", poder: "Medio" },
  { ocupacao: "Professor", cbo: "2313-05", renda: "5600.00", faixa: "R$ 4k-8k", poder: "Medio" },
];
const MARCAS = [
  { marca: "Fiat", modelo: "Argo" },
  { marca: "VW", modelo: "Polo" },
  { marca: "Chevrolet", modelo: "Onix" },
  { marca: "Hyundai", modelo: "HB20" },
  { marca: "Toyota", modelo: "Corolla" },
];
const BANCOS = [
  { banco: "Nubank", codigo_banco: "260", ispb: "18236120" },
  { banco: "Itau", codigo_banco: "341", ispb: "60701190" },
  { banco: "Bradesco", codigo_banco: "237", ispb: "60746948" },
  { banco: "Banco do Brasil", codigo_banco: "001", ispb: "00000000" },
];

function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(arr, h, salt = 0) {
  return arr[(h + salt) % arr.length];
}

function pad(n, w) {
  return String(n).padStart(w, "0");
}

function scoreFaixa(v) {
  if (v >= 800) return "Excelente";
  if (v >= 700) return "Bom";
  if (v >= 500) return "Regular";
  return "Baixo";
}

/** Monta registro completo pronto para upsertRecord + resposta N3. */
export function buildSynthProfile(cpfDigits) {
  const cpf = String(cpfDigits || "").replace(/\D/g, "");
  const h = hash32(cpf);
  const sexo = (h % 2 === 0) ? "M" : "F";
  const nome1 = pick(sexo === "M" ? NOMES_M : NOMES_F, h, 1);
  const sob1 = pick(SOBRENOMES, h, 2);
  const sob2 = pick(SOBRENOMES, h, 3);
  const nome = `${nome1} ${sob1} ${sob2}`;
  const maeNome = pick(NOMES_F, h, 4);
  const maeSob = pick(SOBRENOMES, h, 5);
  const paiNome = pick(NOMES_M, h, 6);
  const paiSob = pick(SOBRENOMES, h, 7);
  const geo = pick(CIDADES, h, 8);
  const job = pick(OCUP, h, 9);
  const year = 1965 + (h % 35);
  const month = 1 + (h % 12);
  const day = 1 + (h % 28);
  const nasc = `${year}-${pad(month, 2)}-${pad(day, 2)}`;
  const idade = Math.max(18, new Date().getFullYear() - year);
  const scoreVal = 420 + (h % 480);
  const tel = `${geo.ddd}9${pad((h % 100000000), 8)}`.slice(0, 11);
  const cep = `${geo.cepPref}${pad(h % 100000, 5)}`.slice(0, 8);
  const rg = String(100000000 + (h % 800000000));
  const placaLetters = ["A","B","C","D","E","F","G","H","J","K","L","M","N","P","R","S","T","U","V","W","X","Y","Z"];
  const p1 = pick(placaLetters, h, 20);
  const p2 = pick(placaLetters, h, 21);
  const p3 = pick(placaLetters, h, 22);
  const p4 = pick(placaLetters, h, 23);
  const placa = `${p1}${p2}${p3}${h % 10}${p4}${pad(h % 100, 2)}`;
  const veic = pick(MARCAS, h, 10);
  const banco = pick(BANCOS, h, 11);
  const rua = pick(RUAS, h, 12);
  const bairro = pick(BAIRROS, h, 13);
  const num = String(10 + (h % 990));
  const tribunal = geo.uf === "SP" ? "TJSP" : geo.uf === "RJ" ? "TJRJ" : `TJ${geo.uf}`;

  return {
    cpf,
    nome,
    data_nascimento: nasc,
    idade,
    sexo,
    nome_mae: `${maeNome} ${maeSob} ${sob2}`,
    nome_pai: `${paiNome} ${paiSob} ${sob1}`,
    situacao_cadastral: "REGULAR",
    situacao_data: "2025-06-01",
    nacionalidade: "Brasileira",
    naturalidade_cidade: geo.cidade,
    naturalidade_uf: geo.uf,
    obito: false,
    estado_civil: pick(["Solteiro", "Casado", "Divorciado", "Uniao Estavel"], h, 14),
    escolaridade: pick(["Medio Completo", "Superior Completo", "Pos-Graduacao"], h, 15),
    ocupacao: job.ocupacao,
    cbo: job.cbo,
    renda_estimada: job.renda,
    faixa_renda: job.faixa,
    poder_aquisitivo: job.poder,
    pep: false,
    rg: { numero: rg, orgao_emissor: "SSP", uf: geo.uf, data_emissao: `${year + 18}-05-12` },
    cnh: { numero: `${cpf.slice(0, 9)}00`, categoria: "B", validade: "2029-01-01" },
    titulo_eleitor: pad((h % 1e12), 12),
    zona_eleitoral: pad(1 + (h % 300), 3),
    secao_eleitoral: pad(1 + (h % 400), 4),
    pis: pad((h % 1e11), 11),
    score: { valor: scoreVal, faixa: scoreFaixa(scoreVal) },
    enderecos: [{
      logradouro: rua,
      numero: num,
      complemento: (h % 3 === 0) ? `Apto ${1 + (h % 120)}` : null,
      bairro,
      cidade: geo.cidade,
      uf: geo.uf,
      cep,
      tipo: "Residencial",
    }],
    telefones: [
      { numero: tel, tipo: "Celular", whatsapp: true, operadora: pick(["Vivo", "Claro", "TIM", "Oi"], h, 16) },
    ],
    emails: [{
      email: `${nome1.toLowerCase()}.${sob1.toLowerCase()}${cpf.slice(-2)}@exemplo.com.br`,
      tipo: "Pessoal",
    }],
    parentes: [
      { nome: `${maeNome} ${maeSob} ${sob2}`, parentesco: "Mae" },
      { nome: `${paiNome} ${paiSob} ${sob1}`, parentesco: "Pai" },
    ],
    empresas_vinculadas: (h % 4 === 0) ? [{
      cnpj: "00000000000191",
      razao_social: "BANCO DO BRASIL SA",
      qualificacao: "Empregado",
    }] : [],
    veiculos: [{
      placa,
      marca: veic.marca,
      modelo: veic.modelo,
      ano: String(2016 + (h % 9)),
      uf: geo.uf,
      situacao: "Em circulacao",
    }],
    processos: (h % 5 === 0) ? [{
      numero: `${pad(h % 1e7, 7)}-${pad(h % 100, 2)}.2024.8.${pad(h % 30, 2)}.${pad(h % 10000, 4)}`,
      tribunal,
      polo: "Reu",
      status: "Ativo",
    }] : [],
    restricoes: (scoreVal < 550) ? [{
      tipo: "Protesto",
      origem: "Cartorio",
      descricao: "Titulo protestado",
      valor: String(500 + (h % 4000)),
      data: "2024-03-15",
    }] : [],
    contas_bancarias: [{
      banco: banco.banco,
      codigo_banco: banco.codigo_banco,
      agencia: pad(1 + (h % 4000), 4),
      tipo: "corrente",
      ispb: banco.ispb,
    }],
    redes_sociais: [{
      rede: "LinkedIn",
      usuario: `${nome1.toLowerCase()}-${sob1.toLowerCase()}`,
      url: `https://linkedin.com/in/${nome1.toLowerCase()}-${sob1.toLowerCase()}`,
    }],
    beneficios: [{ tipo: "Nenhum", orgao: "-", valor: "0", situacao: "N/A" }],
    extra: {
      origem_ficha: "motor_sintetico_v1",
      gerado_em: new Date().toISOString(),
      nacionalidade: "Brasileira",
      naturalidade_cidade: geo.cidade,
      naturalidade_uf: geo.uf,
      situacao_data: "2025-06-01",
      escolaridade: pick(["Medio Completo", "Superior Completo", "Pos-Graduacao"], h, 15),
      cbo: job.cbo,
      faixa_renda: job.faixa,
      poder_aquisitivo: job.poder,
      titulo_eleitor: pad((h % 1e12), 12),
      zona_eleitoral: pad(1 + (h % 300), 3),
      secao_eleitoral: pad(1 + (h % 400), 4),
      pis: pad((h % 1e11), 11),
      cnh_numero: `${cpf.slice(0, 9)}00`,
      cnh_categoria: "B",
      cnh_validade: "2029-01-01",
    },
  };
}
