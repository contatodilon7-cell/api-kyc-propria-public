// Seed idempotente do CPF demo (sobrevive a container efêmero sem volume)
import { getStats, upsertRecord } from "./db.js";

const DEMO = {
  cpf: "52998224725",
  nome: "Carlos Eduardo Silva",
  data_nascimento: "1988-03-22",
  sexo: "M",
  nome_mae: "Ana Maria Silva",
  nome_pai: "Jose Carlos Silva",
  situacao_cadastral: "REGULAR",
  situacao_data: "2024-11-10",
  nacionalidade: "Brasileira",
  naturalidade_cidade: "Campinas",
  naturalidade_uf: "SP",
  obito: false,
  estado_civil: "Casado",
  escolaridade: "Superior Completo",
  ocupacao: "Analista de Sistemas",
  cbo: "2124-05",
  renda_estimada: "12500.00",
  faixa_renda: "R$ 10k-15k",
  poder_aquisitivo: "Alto",
  pep: false,
  rg: { numero: "445556661", orgao_emissor: "SSP", uf: "SP", data_emissao: "2010-05-12" },
  cnh: { numero: "12345678900", categoria: "B", validade: "2028-01-01" },
  titulo_eleitor: "123456789012",
  zona_eleitoral: "127",
  secao_eleitoral: "0456",
  pis: "12345678901",
  score: { valor: 810, faixa: "Excelente" },
  enderecos: [
    { logradouro: "Rua das Flores", numero: "250", complemento: "Apto 42", bairro: "Centro", cidade: "Campinas", uf: "SP", cep: "13010000", tipo: "Residencial" },
  ],
  telefones: [
    { numero: "19999887766", tipo: "Celular", whatsapp: true, operadora: "Vivo" },
    { numero: "1932321000", tipo: "Fixo" },
  ],
  emails: [{ email: "carlos.silva@exemplo.com.br", tipo: "Pessoal" }],
  parentes: [
    { nome: "Ana Maria Silva", parentesco: "Mae" },
    { nome: "Mariana Souza Silva", parentesco: "Conjuge", cpf: "11144477735" },
  ],
  empresas_vinculadas: [
    { cnpj: "00000000000191", razao_social: "BANCO DO BRASIL SA", qualificacao: "Socio" },
  ],
  veiculos: [
    { placa: "ABC1D23", marca: "Fiat", modelo: "Argo", ano: "2022", uf: "SP", situacao: "Em circulacao" },
  ],
  processos: [
    { numero: "0000001-23.2024.8.26.0100", tribunal: "TJSP", polo: "Reu", status: "Ativo" },
  ],
  restricoes: [
    { tipo: "Protesto", origem: "Cartorio", descricao: "Titulo protestado", valor: "1200.00", data: "2023-08-15" },
  ],
  contas_bancarias: [
    { banco: "Nubank", codigo_banco: "260", agencia: "0001", tipo: "corrente", ispb: "18236120" },
  ],
  redes_sociais: [
    { rede: "LinkedIn", usuario: "carlos-silva", url: "https://linkedin.com/in/carlos-silva" },
  ],
  beneficios: [{ tipo: "Nenhum", orgao: "-", valor: "0", situacao: "N/A" }],
};

export function seedDemoIfEmpty() {
  try {
    const st = getStats();
    if ((st?.pessoas || 0) > 0) return { seeded: false, pessoas: st.pessoas };
    const r = upsertRecord(DEMO);
    return { seeded: true, ok: r?.ok !== false, cpf: DEMO.cpf };
  } catch (err) {
    return { seeded: false, erro: String(err?.message || err) };
  }
}
