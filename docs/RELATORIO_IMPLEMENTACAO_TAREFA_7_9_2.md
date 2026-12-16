# Relatório — Identidade determinística e contrato do uploader (Tarefa 7.9.2)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Base:** Tarefa 7.9.1 (`docs/RELATORIO_IDENTIDADE_OPERACOES_TAREFA_7_9_1.md`), SDK `@powersync/web` 2.7.2 / `@powersync/common` 2.5.1
**Escopo cumprido:** identidade determinística + contrato tipado de processamento, isolados e testados. **Nenhum uploader foi ativado**, nenhuma chamada real ao backend foi feita e nenhum arquivo existente foi alterado.

## 1. Resumo da implementação

Foram criados dois módulos isolados em `src/sync/` (importados apenas entre si e pelos seus testes — nunca pelo aplicativo):

- `operationIdentity.ts` — valida os componentes `(userId, powersyncClientId, crudClientIds ordenados)`, produz a forma canônica versionada com separação de domínio, aplica SHA-256 e deriva um UUID v8 determinístico (função pura e síncrona).
- `uploaderContract.ts` — contrato do futuro uploader: tipos estruturais compatíveis com `CrudEntry`/`CrudTransaction` do SDK 2.7.2, resultado definitivo do backend (`accepted` × `permanent-rejection`), falha transitória, resolver de espaço injetável e `processCrudTransaction`, que só chama `complete()` após resposta definitiva validada — no máximo uma vez.

A hipótese da 7.9.1 foi implementada sem `transactionId` na identidade (ele é apenas metadado repassado ao handler).

## 2. Arquivos criados e alterados

| Arquivo | Tipo |
|---|---|
| `src/sync/operationIdentity.ts` | Novo — derivação determinística do `operation_id` |
| `src/sync/operationIdentity.test.ts` | Novo — 28 testes |
| `src/sync/uploaderContract.ts` | Novo — contrato de processamento da transação |
| `src/sync/uploaderContract.test.ts` | Novo — 37 testes |
| `docs/RELATORIO_IMPLEMENTACAO_TAREFA_7_9_2.md` | Novo — este relatório |

Nenhum arquivo existente foi modificado (incluindo os testes experimentais da 7.9.1, que seguem com 20/20). Nenhuma dependência foi instalada. Busca textual confirma que os módulos novos só são referenciados entre si e pelos seus testes.

## 3. Algoritmo de canonicalização e derivação do UUID

**Validação** (`validateOperationIdentityInput`, também em runtime): `userId`/`powersyncClientId` devem ser strings não vazias e não só-espaços (preservadas exatamente como recebidas — sem trim, sem case-folding, sem exigir formato UUID); `crudClientIds` deve ser lista não vazia de inteiros positivos seguros (`Number.isSafeInteger` e `> 0`). Ordem preservada rigorosamente, entrada nunca mutada.

**Forma canônica** (texto, linhas unidas por `\n`, codificação UTF-8):

```
mural-compartilhado/operation-identity/v1
<len:userId>:<userId>
<len:powersyncClientId>:<powersyncClientId>
<count>:[<id1>,<id2>,...]
```

` <len:x>` é o comprimento em **bytes UTF-8**; ids em decimal canônico na ordem entregue. Domínio + versão na primeira linha (`OPERATION_ID_DOMAIN`, `OPERATION_ID_ALGORITHM_VERSION = 1`). Isso torna a representação inequívoca: o prefixo de comprimento fixa fronteiras de strings que contenham delimitadores, e `[1,23] ≠ [12,3]`.

**Hash → UUID:** SHA-256 (FIPS 180-4) sobre os bytes UTF-8, primeiros 128 bits, com byte 6 `(b & 0x0f) | 0x80` (versão 8, RFC 9562) e byte 8 `(b & 0x3f) | 0x80` (variante RFC 9562), formato hex minúsculo 8-4-4-4-12.

**Por que SHA-256 puro em vez de `crypto.subtle`:** `crypto.subtle.digest` é assíncrono e exige contexto seguro; a derivação deve ser pura/síncrona e idêntica no navegador e no Node. A implementação local (~90 linhas, sem dependências) é o algoritmo padrão, conferida contra vetores FIPS e contra `hashlib` do Python (ver §4) — e serve de especificação reproduzível num futuro endpoint servidor em qualquer linguagem.

**Colisão (teórica):** 122 bits efetivos derivam do hash; colisão genérica (aniversário) só na ordem de ~2^61 operações distintas. É o limite de qualquer UUID de 128 bits, mitigado pela PK composta `(actor_id, operation_id)` de `mutation_receipts`. Evolução futura exige nova versão de domínio (v2), nunca reutilizar v1 com outro formato.

## 4. Vetores de teste utilizados

Forma canônica de referência: `mural-compartilhado/operation-identity/v1\n6:user-1\n8:client-x\n1:[1]` → SHA-256 `649bc1b9…c1b81` → UUID `649bc1b9-fa54-8ad0-aca5-56a3ab99395d`.

| Entrada | `operation_id` esperado |
|---|---|
| `user-1`, `client-x`, `[1]` | `649bc1b9-fa54-8ad0-aca5-56a3ab99395d` |
| `user-1`, `client-x`, `[1,23]` | `bae9c339-be50-8b58-9b7b-462b3f9d755b` |
| `user-1`, `client-x`, `[12,3]` | `1027dbc3-f8de-88fe-8504-984307eba159` |
| `46622739-…-b320`, `11111111-…-5555`, `[1,2,3]` | `f86db040-49cf-8ce5-8a29-67f7f2e55e57` |
| `usuário`, `cliente-✓`, `[7]` (bytes UTF-8) | `63133695-f1ac-8246-928f-d83dc4857564` |

Os valores foram calculados independentemente com Python/`hashlib` a partir da forma canônica e conferem com a implementação TypeScript; os testes também fixam os vetores FIPS 180-4 de SHA-256 (`""`, `"abc"`, bloco de 56 bytes). Qualquer mudança silenciosa de algoritmo falha nesses testes.

## 5. Contrato de processamento definido

- `CrudEntryInput` / `CrudTransactionInput`: subconjunto estrutural de `CrudEntry`/`CrudTransaction` realmente entregue pelo SDK 2.7.2 (`clientId`, `id`, `op: PUT|PATCH|DELETE`, `table`, `opData`, `previousValues`), com `complete()` e `transactionId` como metadado. `toProcessableCrudTransaction()` adapta a classe real do SDK preservando ordem e normalizando `transactionId` ausente para `null` (divergência `.d.ts` × runtime registrada na 7.9.1).
- `OperationIdentityContext` (`userId`, `powersyncClientId`): do qual se derivam `identity` e `operationId`.
- `BackendDefinitiveOutcome`: `accepted` (incl. `alreadyProcessed`) ou `permanent-rejection` (`code` estável), sempre com `operationId`; guard `isBackendDefinitiveOutcome` valida em runtime. O processador ainda exige que o `operationId` devolvido seja **exatamente** o derivado.
- `UploadTransactionRequest` / `UploadTransactionHandler`: UMA chamada atômica com a transação inteira (cópia congelada, ordem preservada), único `spaceId`, entradas e metadado.
- Falhas: `TransientUploadError` (transitória) e `TransactionNotProcessableError` (estrutural local, com `reason`: `invalid-transaction`, `empty-transaction`, `invalid-entry`, `invalid-identity`, `undetermined-space`, `multiple-spaces`).
- `EntrySpaceResolver` injetável (pode ser async) + resolver padrão `resolveSpaceIdFromCrudEntry`.

## 6. Política de confirmação e retentativa

Ordem obrigatória em `processCrudTransaction`, verificada pelos testes pela sequência de eventos:

1. Validar transação/entradas e identidade (sem handler, sem `complete()` em caso de falha);
2. Resolver o espaço de **todas** as entradas (sem handler, sem `complete()` se indeterminado ou múltiplo);
3. Chamar o handler **uma vez** com a transação inteira; exceção ⇒ `TransientUploadError`, **sem** `complete()` (a transação permanece na fila e será reentregue com os mesmos `clientId`s/`operation_id`);
4. Validar a resposta: forma desconhecida, malformada ou `operationId` divergente ⇒ transitória, **sem** `complete()`;
5. `accepted` ⇒ `complete()` uma vez. `permanent-rejection` ⇒ aguarda `onPermanentRejection(record)` e só então `complete()` uma vez (rejeição ≠ sucesso: o retorno é `status: 'permanent-rejection'`; se o registro lançar, vira transitória sem confirmar — o recorder futuro deve ser idempotente por `operationId`);
6. Guarda interna garante `complete()` no máximo uma vez por processamento, mesmo se ele lançar (nesse caso a retentativa reenvia o mesmo `operation_id` e o recibo no servidor deduplica — a provar com o uploader real).

## 7. Tratamento de transações multi-espaço

Regra explícita: uma transação pertence a **um único espaço**; todas as operações são uma unidade lógica; nada é dividido em chamadas independentes; a validação precede qualquer confirmação. Espaços distintos ou indeterminados lançam `TransactionNotProcessableError` **antes** do handler e do `complete()` — confirmar descartaria a transação inteira (7.9.1 §3.5).

**Lacuna documentada (não inventada):** o schema real atual (`src/sync/schema.ts`) não declara `trackPrevious` em `cards`, logo PATCH de título/DELETE podem não trazer `space_id` em `opData`/`previousValues` (a POC de revogação precisou de `trackPrevious` justamente por isso); tabelas do contrato v1.0 ainda não existem no schema local. O resolver padrão usa apenas o que a entrada carrega (`opData`/`previousValues.space_id`; `id` na tabela `spaces`) e declara indeterminado no resto. O fechamento dessa lacuna (requisição `trackPrevious` no schema futuro **ou** consulta local cartão→espaço) é decisão arquitetural pendente — a costura é o `EntrySpaceResolver` injetado, testado com lookup simulado. Consequência conhecida: uma transação estruturalmente não processável bloquearia a fila FIFO em retentativas até haver política de quarentena — registrar/encaminhar esse caso é pendência futura, nunca resolvida com `complete()` silencioso aqui.

## 8. Resultados de todos os testes e verificações

| Comando | Resultado |
|---|---|
| `npx vitest run src/sync/operationIdentity.test.ts` | **28/28 aprovados** |
| `npx vitest run src/sync/uploaderContract.test.ts` | **37/37 aprovados** |
| `npx vitest run src/sync/crud-transaction-identity.integration.test.ts` (7.9.1, intacto) | **20/20 aprovados** |
| `npm test` (suíte completa) | **203/203 aprovados** (20 arquivos) — baseline 7.9.1 de 138 + 65 novos, sem regressão |
| `npm run typecheck` | Aprovado |
| `npm run lint` | Aprovado |
| `npm run build` | Aprovado (artefato só em `dist/`, ignorado pelo git) |

Os testes do contrato não usam rede, Supabase nem PowerSync Cloud: usam transações fake no formato real do SDK e handler injetado, verificando também a ordem dos eventos (`handler → record-rejection → complete`), contagem de `complete()` e ausência de chamadas em todos os caminhos de falha.

## 9. Limitações e questões pendentes

1. **Quem deriva/valida no servidor (decisão arquitetural pendente):** esta tarefa define a derivação no cliente. Para o servidor recomputar o mesmo `operation_id` a partir do JWT (`actor = sub`, nunca declarado), o upload futuro precisaria enviar também `powersyncClientId` e `crudClientIds` — ou o servidor aceita o `operation_id` enviado como opaco dentro do escopo do ator. Não decidido aqui.
2. **Determinação do espaço em PATCH/DELETE** no schema real (lacuna do §7): exige decisão futura (schema/`trackPrevious` × consulta local) e a política de quarentena para transações estruturalmente não processáveis.
3. **Onde registrar rejeições permanentes localmente** e como exibir ao usuário: o contrato só oferece o gancho `onPermanentRejection`; a tabela localOnly da POC de revogação não é reutilizada silenciosamente.
4. **SHA-256 próprio:** conferido por vetores FIPS e externos, mas uma revisão/paridade formal com a implementação do servidor futuro deve acompanhar o uploader real.
5. Limitações herdadas da 7.9.1 continuam: persistência do `powersync_client_id` na reabertura do mesmo arquivo OPFS não provada em navegador real; deduplicação efetiva em `mutation_receipts` só será provada com o uploader real. Nada disso foi tratado como fato novo aqui.

## 10. Confirmação de escopo

Nenhum serviço externo, banco de dados, migration, configuração do PowerSync Cloud, Edge Function, tabela, RLS, RPC, publicação, variável de ambiente ou segredo foi criado ou alterado. O schema do SQLite e o fluxo de autenticação não foram tocados. Nenhuma dependência nova foi instalada, nenhum commit foi feito e o comportamento funcional do aplicativo não mudou (módulos novos não são importados pelo app). A tarefa termina no contrato testado, conforme instruído — o uploader funcional **não** foi implementado.
