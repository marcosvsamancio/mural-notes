# Relatório — Grupo 1 (T08, T09 e T10) da matriz integrada 7.9.9

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), Edge Function `upload-crud` v1.
**Resultado do grupo: T08, T09 e T10 APROVADOS.** Execução sequencial com verificação somente-leitura entre cenários; JWTs obtidos em tempo de execução e nunca impressos/gravados.

Nota de execução: após T08, a sessão administrativa de leitura retornou 503 por manutenção programada do pooler (até 15:00 UTC); o grupo foi retomado após o término, sem repetir T08, e a verificação pendente foi concluída antes de T09.

## Identificadores

| Item | Valor |
|---|---|
| Card C1 | `af170dd6-0ee5-4ea6-baca-0ce41226a60a` |
| Espaço CRUD | `d0571d2f-143b-46db-a451-8e4410410ab1` |
| Espaço PRIVADO (alvo da troca em T08) | `cb842164-2089-4e40-8c05-0f14e77ce616` |
| `operation_id` T08 (ids `[104]`) | `87f2968b-6319-88b9-96b3-a136b15a2897` |
| `operation_id` T09 (ids `[105]`) | `59cd1182-4bcf-88ca-8bf7-8d2e8ea0cb2a` |
| `operation_id` T10 (ids `[106]`) | `402e46b4-4bbd-8cf2-888d-05e8be359c1f` |

Todas as derivações foram conferidas antes do envio contra o vetor oficial da 7.9.2, com `powersyncClientId = cliente-teste-a`.

## T08 — Tentativa de alterar `space_id` (PATCH direto)

- Requisição: PATCH `opData{space_id: PRIVADO, title:'movido'}`, `previousValues{space_id: CRUD}`, `routingSpaceId: CRUD`.
- **HTTP 200** `{"status":"permanent-rejection","code":"rejected","operationId":"87f2968b-…"}` ✅
- Persistência: C1 continua no espaço CRUD com título `TESTE 7.9.9 cartão 1 editado`; recibos de A = 2 (nenhum de T08); atividades de C1 = 2 (1 `created` + 1 `updated`, sem novas); tombstones de C1 = 0. ✅

## T09 — DELETE válido

- Requisição: DELETE sem `opData`, `previousValues{space_id: CRUD}`, `routingSpaceId: CRUD`.
- **HTTP 200** `{"status":"accepted","alreadyProcessed":false}` ✅
- Persistência: C1 removido de `cards` (0); **tombstone** `(cards, C1, CRUD)` criado (1); recibo de T09 `applied` (1; total de A = 3); atividades de C1 = **0** (removidas em cascata). ✅

## T10 — Tentativa de ressurreição

- Requisição: PUT do mesmo UUID de C1 no espaço CRUD, título `TESTE 7.9.9 tentativa de ressurreição`.
- **HTTP 200** `{"status":"permanent-rejection","code":"rejected","operationId":"402e46b4-…"}` ✅
- Persistência: C1 continua ausente (0); tombstone intacto (1); nenhum recibo novo para T10 (total de A permanece 3); atividades de C1 = 0. ✅

## Conclusão do grupo

**T08, T09 e T10 passaram integralmente**, nas respostas HTTP e em todas as verificações persistidas (`cards`, `mutation_receipts`, `card_activity`, `sync_tombstones`). Nenhum outro card foi criado, outros registros não foram excluídos/alterados, nenhuma limpeza foi feita, T11/T12 não foram executados e nenhum código, migration, função ou configuração foi alterado.
