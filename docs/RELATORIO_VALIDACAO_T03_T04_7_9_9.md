# Relatório — Execução de T03 e T04 da matriz integrada 7.9.9

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), Edge Function `upload-crud` v1.
**Escopo desta execução:** somente T03 (PUT válido) e T04 (repetição idêntica). Nenhum outro cenário foi executado; nenhum token/credencial foi impresso ou gravado (JWT obtido em tempo de execução).

## Identificadores

| Item | Valor |
|---|---|
| Card C1 | `af170dd6-0ee5-4ea6-baca-0ce41226a60a` |
| `operation_id` (T03) | `985a76fa-f4c3-8d4a-a6fd-5548149b57cf` |
| Espaço CRUD | `d0571d2f-143b-46db-a451-8e4410410ab1` |
| `powersyncClientId` / `crudClientIds` | `cliente-teste-a` / `[101]` |

A derivação foi autoverificada antes do envio contra o vetor oficial da 7.9.2 (`649bc1b9-…` para `user-1/client-x/[1]` — OK) e usa o `sub` de A como componente de ator.

## Resultados HTTP

| Caso | Resposta |
|---|---|
| **T03** PUT `TESTE 7.9.9 cartão 1` | **200** `{"status":"accepted","operationId":"985a76fa-…","alreadyProcessed":false}` |
| **T04** repetição byte a byte de T03 | **200** `{"status":"accepted","alreadyProcessed":true,"result":"applied",…}` |

## Verificação persistida (consulta somente-leitura)

| Checagem | Esperado (matriz) | Observado |
|---|---|---|
| Card C1 existe no espaço CRUD | 1 | **1** |
| `created_by` = A | prefixo `46622739` | `46622739` |
| Título | `TESTE 7.9.9 cartão 1` | confere |
| Recibos para `(A, operation_id)` | exatamente 1, `result='applied'` | **1 / applied** |
| Atividades `created` de C1 | exatamente 1 | **1** |
| Tombstone para C1 | nenhum | **0** |

**Conclusão: T03 e T04 PASSARAM** — escrita aplicada uma única vez, repetição reconhecida como já processada sem duplicar card, recibo ou atividade. Nenhum outro card foi criado, nada foi excluído/limpo, e nenhum código, migration, função ou configuração foi alterada nesta execução.
