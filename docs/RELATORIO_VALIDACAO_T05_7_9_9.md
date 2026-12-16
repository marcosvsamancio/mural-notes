# Relatório — Execução de T05 da matriz integrada 7.9.9

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), Edge Function `upload-crud` v1.
**Escopo:** somente T05 (PATCH válido). JWT obtido em tempo de execução; nenhum token/credencial foi impresso ou gravado.

## Identificadores

| Item | Valor |
|---|---|
| Card C1 | `af170dd6-0ee5-4ea6-baca-0ce41226a60a` |
| `operation_id` (T05) | `b20f716d-051c-801f-af3a-d4def33f1f43` |
| Espaço CRUD | `d0571d2f-143b-46db-a451-8e4410410ab1` |
| `powersyncClientId` / `crudClientIds` | `cliente-teste-a` / `[102]` |

Derivação conferida antes do envio contra o vetor oficial da 7.9.2.

## Resultado HTTP

**T05** PATCH (`title` → `TESTE 7.9.9 cartão 1 editado`, `previousValues.space_id` do espaço CRUD):
**200** `{"status":"accepted","operationId":"b20f716d-…","alreadyProcessed":false}`

## Verificação persistida (somente leitura)

| Checagem | Esperado | Observado |
|---|---|---|
| Título de C1 atualizado | `TESTE 7.9.9 cartão 1 editado` | confere |
| Recibos das operações T03+T05 (ator A) | exatamente 2 | **2** |
| Atividades `created` de C1 | 1 | **1** |
| Atividades `updated` de C1 | 1 | **1** |
| Tombstone para C1 | nenhum | **0** |

**Conclusão: T05 PASSOU.** Nenhum outro card foi criado, nada foi excluído/limpo, T06–T12 não foram executados e nenhum código/migration/função/configuração foi alterado.
