# Relatório — Execução de T07 da matriz integrada 7.9.9

**Ambiente:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), Edge Function `upload-crud` v1.
**Escopo:** somente T07 (não membro). JWT de B obtido em tempo de execução; nenhum token/credencial foi impresso ou gravado.

## Identificadores

| Item | Valor |
|---|---|
| Card C5 (pretendido) | `eb0e82bb-8fc0-4286-946c-5196b1bc78c6` |
| `operation_id` (T07, derivado com o `sub` de B) | `d66e8e8e-be7e-822a-a37b-436f7a37abac` |
| Espaço PRIVADO | `cb842164-2089-4e40-8c05-0f14e77ce616` |
| `powersyncClientId` / `crudClientIds` | `cliente-teste-b` / `[201]` |

Autenticação conferida: o `sub` do JWT corresponde à conta B da POC (prefixo `4e24eff8`). Derivação conferida antes do envio contra o vetor oficial da 7.9.2.

## Resultado HTTP

PUT `TESTE 7.9.9 não membro` no espaço PRIVADO como B:
**200** `{"status":"permanent-rejection","code":"rejected","operationId":"d66e8e8e-…"}` — rejeição genérica, como esperado.

## Verificação persistida (somente leitura)

| Checagem | Esperado | Observado |
|---|---|---|
| Card C5 criado | não | **0** |
| Recibo para `(B, operation_id)` | nenhum | **0** |
| Atividades de C5 | nenhuma | **0** |
| Tombstone para C5 | nenhum | **0** |
| Membresia de B no PRIVADO (pré-condição) | ausente | **0** (confirmada) |

**Conclusão: T07 PASSOU.** Usuário sem membership vigente foi rejeitado genericamente, sem criar card, recibo, atividade ou tombstone. Nenhum outro card foi criado, nada foi excluído/limpo, T08–T12 não foram executados e nenhum código/migration/função/configuração foi alterado.
