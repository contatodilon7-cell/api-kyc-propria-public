export function buildOpenApiSpec(baseUrl = "http://127.0.0.1:3855") {
  return {
    openapi: "3.0.3",
    info: {
      title: "API Propria KYC & Cadastro (v3.0.0)",
      version: "3.0.0",
      description: "Motor SQLite WAL com 3 niveis de CPF (Basico, Contato+Renda+Score, Tudo 360), buscas reversas, vinculos, lote e ingestao JSON/CSV.",
    },
    servers: [{ url: baseUrl }],
    paths: {
      "/health": { get: { summary: "Saude do servico e estatisticas basicas", responses: { 200: { description: "OK" } } } },
      "/stats": { get: { summary: "Metricas do banco SQLite e latencia de consultas", responses: { 200: { description: "Stats" } } } },
      "/docs": { get: { summary: "Especificacao OpenAPI 3.0.3", responses: { 200: { description: "OpenAPI JSON" } } } },
      "/niveis": { get: { summary: "Catalogo dos 3 niveis de consulta CPF", responses: { 200: { description: "Niveis" } } } },
      "/cpf/{cpf}": {
        get: {
          summary: "Consulta CPF por nivel (1 basico, 2 contato/renda/score, 3 tudo 360)",
          parameters: [
            { name: "cpf", in: "path", required: true, schema: { type: "string" } },
            { name: "nivel", in: "query", schema: { type: "integer", enum: [1, 2, 3], default: 3 } },
          ],
          responses: { 200: { description: "Ficha no nivel pedido" }, 404: { description: "Nao encontrado" } },
        },
      },
      "/cpf/{cpf}/nivel/{nivel}": {
        get: {
          summary: "Alias de consulta CPF por nivel na URL",
          parameters: [
            { name: "cpf", in: "path", required: true, schema: { type: "string" } },
            { name: "nivel", in: "path", required: true, schema: { type: "integer", enum: [1, 2, 3] } },
          ],
          responses: { 200: { description: "Ficha no nivel pedido" } },
        },
      },
      "/buscar/nome": { get: { summary: "Busca por nome, mae, cidade ou UF", parameters: [{ name: "q", in: "query", schema: { type: "string" } }, { name: "uf", in: "query", schema: { type: "string" } }, { name: "cidade", in: "query", schema: { type: "string" } }], responses: { 200: { description: "Resultados" } } } },
      "/buscar/telefone/{numero}": { get: { summary: "Busca reversa por telefone/celular", parameters: [{ name: "numero", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "Titulares" } } } },
      "/buscar/email/{email}": { get: { summary: "Busca reversa por e-mail", parameters: [{ name: "email", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "Titulares" } } } },
      "/buscar/rg/{rg}": { get: { summary: "Busca por numero de RG", parameters: [{ name: "rg", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "Titulares" } } } },
      "/buscar/cep/{cep}": { get: { summary: "Busca registros por CEP", parameters: [{ name: "cep", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "Moradores/registros" } } } },
      "/lote": { post: { summary: "Consulta em lote (ate 100 CPFs)", responses: { 200: { description: "Resultados em lote" } } } },
      "/registros": {
        get: { summary: "Lista/pesquisa registros paginados", responses: { 200: { description: "Lista" } } },
        post: { summary: "Cria ou faz merge inteligente de 1 registro", responses: { 201: { description: "Salvo" } } },
      },
      "/registros/importar": { post: { summary: "Importacao em transacao unica (JSON array ou CSV)", responses: { 200: { description: "Importado" } } } },
      "/registros/{cpf}": { delete: { summary: "Remove registro e cascata de enderecos/contatos/vinculos", parameters: [{ name: "cpf", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "Removido" } } } },
    },
  };
}
