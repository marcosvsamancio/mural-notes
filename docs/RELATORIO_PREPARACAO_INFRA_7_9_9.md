# Relatório — Preparação da infraestrutura de testes 7.9.9 (contas, autenticação e espaços)

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`) — único tocado.
**Natureza:** preparação da matriz integrada; nenhum card foi criado e T03–T12 não foram executadas.

## Autenticação (em tempo de execução, sem gravar JWTs)

- Credenciais das contas de teste A/B fornecidas pelo operador em `.env.test.local` (local, ignorado pelo git) e usadas apenas em memória pelo script de preparação — nenhum token, senha ou e-mail foi impresso, gravado ou versionado.
- Novas autenticações via API de Auth (`POST /auth/v1/token?grant_type=password`): **A autenticada** (`sub` confere com a conta A da POC, prefixo `46622739`) e **B autenticada** (`sub` confere com a conta B da POC, prefixo `4e24eff8`).

## Espaços criados (autenticado como A, via RPC existente `create_space`)

| Espaço | UUID | Criação |
|---|---|---|
| `TESTE 7.9.9 — CRUD` | `d0571d2f-143b-46db-a451-8e4410410ab1` | HTTP 200 |
| `TESTE 7.9.9 — PRIVADO` | `cb842164-2089-4e40-8c05-0f14e77ce616` | HTTP 200 |

## Associações confirmadas (consulta de leitura posterior)

| Espaço | A (`46622739…`) | B (`4e24eff8…`) |
|---|---|---|
| CRUD (`d0571d2f…`) | **owner** | **member** (inserção HTTP 201 pela política do criador) |
| PRIVADO (`cb842164…`) | **owner** | **ausente** (não é membro — confirmado) |

## Estado

**Preparação concluída e pronta para T03–T12:** contas A/B autenticáveis, espaços dedicados criados e associações exatamente como planejado na matriz (`docs/MATRIZ_VALIDACAO_INTEGRADA_7_9_9.md`). Nenhum card foi criado, nenhuma operação da matriz foi executada, nenhum dado foi excluído/limpo e nenhum outro ambiente foi acessado.

Nota operacional: `.env.test.local` permanece apenas local e ignorado pelo git; remova-o quando a validação integrada terminar.
