# Relatório — Grupo 2 (T11 e T12) da matriz integrada 7.9.9

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), Edge Function `upload-crud` v1, conta de teste A (JWT obtido em tempo de execução; nenhum token/credencial impresso ou gravado).
**Escopo:** exclusivamente T11 e T12, nesta ordem. Nenhuma limpeza foi executada.

## Identificadores

| Item | Valor |
|---|---|
| Card C3 (T11) | `cf3579d5-d5a4-4c42-8e0a-9a2583b901c6` |
| `operation_id` T11 (`[107]`) | `d2a54926-a09c-8c18-b78d-e0ffc4655165` |
| Card C4 (T12) | `9755a03f-71d6-4853-a7f0-601bcd8296ad` |
| `operation_id` T12-PUT (`[108]`) | `d7afcdd5-e6ad-8f93-91ae-0d6affa7ae5c` |
| `operation_id` T12-PATCH (`[109]`) | `f5e82f7d-167d-8e1b-9eb6-617ec259cd41` |
| Espaço CRUD | `d0571d2f-143b-46db-a451-8e4410410ab1` |
| `powersyncClientId` | `cliente-teste-a` (ambas) |

Pré-condições conferidas antes dos envios: espaço CRUD acessível a A via REST (200, nome confere) e C3/C4 inexistentes. Derivações conferidas contra o vetor oficial antes de cada envio.

## T11 — Concorrência (mesma operação, duas requisições simultâneas)

Duas requisições HTTP **idênticas** disparadas em paralelo (PUT de C3):

| Requisição | HTTP | `alreadyProcessed` |
|---|---|---|
| req1 (primeira submetida) | 200 `accepted` | **false** |
| req2 (segunda submetida) | 200 `accepted` | **true** |

Verificação persistida: C3 existe **1** vez no espaço CRUD; recibo `(A, operation_id)` = **1**; atividades de C3: `created` = **1**, `updated` = **0**; tombstones = **0**.

**T11: PASSOU** — exatamente uma aplicação/recibo/atividade apesar de dois envios simultâneos idênticos.

## T12 — Duas operações distintas sobre o mesmo registro

PUT de C4 (`[108]`) seguido, somente após a resposta, de PATCH (`[109]`, título → `TESTE 7.9.9 cartão 4 editado`, `previousValues.space_id` do CRUD):

| Etapa | HTTP |
|---|---|
| PUT C4 | 200 `accepted`, `alreadyProcessed:false` |
| PATCH C4 | 200 `accepted`, `alreadyProcessed:false` |

Os dois `operation_id`s são distintos (conferido antes dos envios).

Verificação persistida: C4 existe no espaço CRUD com título persistido = `TESTE 7.9.9 cartão 4 editado`; recibos das duas operações = **2**; atividades de C4: `created` = **1**, `updated` = **1**; tombstones = **0**.

**T12: PASSOU.**

## Conclusão do Grupo 2

**T11 e T12 passaram integralmente** nas respostas HTTP e em todas as verificações persistidas. Nenhuma limpeza foi executada, nenhuma infraestrutura foi alterada, nenhum outro cenário foi executado e nenhuma credencial foi exposta.
