# Relatório — Execução de T06 da matriz integrada 7.9.9

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), Edge Function `upload-crud` v1.
**Escopo:** somente T06 (divergência de `operationId`). JWT obtido em tempo de execução; nenhum token/credencial foi impresso ou gravado.

## Identificadores

| Item | Valor |
|---|---|
| Card C2 (pretendido) | `2d3520db-8462-4ca7-9aa9-7d7d28a8a285` |
| `operation_id` correto (calculado, **não enviado**) | `445452d0-62df-8bc6-b7f4-359db885780a` |
| `operationId` enviado (v8 arbitrário, divergente) | `27ae41a0-995d-8eb7-bb9d-3fcb4a6be24c` |
| Espaço CRUD | `d0571d2f-143b-46db-a451-8e4410410ab1` |
| `powersyncClientId` / `crudClientIds` | `cliente-teste-a` / `[103]` |

A derivação foi conferida antes do envio contra o vetor oficial da 7.9.2; o envio usou deliberadamente o UUID divergente.

## Resultado HTTP

**200** `{"status":"permanent-rejection","code":"rejected","operationId":"27ae41a0-…"}` — rejeição permanente genérica, como esperado.

## Verificação persistida (somente leitura)

| Checagem | Esperado | Observado |
|---|---|---|
| Card C2 criado | não | **0** |
| Recibos (id enviado ou correto) | nenhum | **0** |
| Atividades de C2 | nenhuma | **0** |
| Tombstone para C2 | nenhum | **0** |
| Recibos totais de A (T03+T05 anteriores) | 2 (inalterados) | **2** |

**Conclusão: T06 PASSOU.** A divergência de identidade foi detectada e rejeitada sem aplicar a mutação e sem gerar recibo/atividade/tombstone. Nenhum outro card foi criado (C2 não existe), nada foi excluído/limpo, T07–T12 não foram executados e nenhum código/migration/função/configuração foi alterado.
