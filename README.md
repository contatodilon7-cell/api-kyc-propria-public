# API Própria de Cadastro & KYC (`api-kyc-propria`)

Serviço REST independente para armazenar e servir seus registros autorizados de CPF (dados cadastrais, RG, score, endereços, telefones, e-mails e parentes) e plugar direto no conector `kyc_custom` do **SMART CONSULTAS BR**.

A API é propria: Node 22 + SQLite WAL no disco, sem dependencia de Serpro, BigDataCorp ou qualquer fonte externa. Os dados saem so do que voce importar.

Tres niveis de consulta:
- **Nivel 1 Basico** — nome, filiacao, situacao RFB, naturalidade, obito e RG
- **Nivel 2 Contato + Renda + Score** — nivel 1 + enderecos, telefones, e-mails, renda, score, PEP, CNH, PIS e titulo
- **Nivel 3 Tudo 360** — tudo: parentes, empresas, veiculos, processos, restricoes, contas, redes, beneficios e vinculos cruzados

## Rotas principais
- `GET /health` — status e total de registros
- `GET /niveis` — catalogo dos 3 niveis
- `GET /cpf/:cpf?nivel=1|2|3` — consulta por CPF no nivel pedido (padrao 3)
- `GET /cpf/:cpf/nivel/1` — alias do nivel na URL
- `GET /registros?q=&limite=&offset=` — lista/pesquisa registros
- `POST /registros` — cria ou atualiza um registro
- `POST /registros/importar` — importa lote `{ "itens": [...] }`
- `DELETE /registros/:cpf` — remove registro

## Como plugar no painel SMART CONSULTAS BR
1. Suba este serviço (`npm start` local na porta `3855`, ou no Coolify com o `Dockerfile` incluso).
2. Defina `API_KEY=sua-chave-secreta` no ambiente.
3. No painel, abra **Conectores & Fontes -> `Conector KYC Comercial`** (`kyc_custom`):
   - **URL Base:** `http://127.0.0.1:3855/cpf/{cpf}` (ou sua URL pública no Coolify)
   - **API Key:** `sua-chave-secreta`
