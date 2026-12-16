# Relatório — Auditoria e prova de identidade das operações PowerSync (Tarefa 7.9.1)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**SDK auditado:** `@powersync/web` 2.7.2 (com `@powersync/common` 2.5.1 e `@powersync/shared-internals` 1.6.1, conforme `peerDependencies` do pacote instalado)
**Escopo:** investigação somente-leitura + testes experimentais isolados. Nenhum uploader foi ativado, nenhuma migration, Supabase, configuração do PowerSync, `.env`, certificado ou segredo foi alterado, e nenhum comportamento funcional do aplicativo mudou.

## 1. Pergunta

Como identificar de maneira estável uma transação CRUD local (`getNextCrudTransaction()`) para que o futuro uploader possa deduplicá-la (idempotência, `mutation_receipts` do contrato v1.0, §2.15/§7.1), considerando que:

- o aplicativo hoje é **download-only** (não há `uploadData` real);
- a POC de revogação usa um **backend simulado em memória**, que não representa um uploader real;

Hipótese a validar: identidade candidata = `(user_id, powersync_client_id, lista ordenada de CrudEntry.clientId)`, com `transactionId` apenas como metadado.

## 2. Fontes inspecionadas

| Fonte | O que foi verificado |
|---|---|
| `src/sync/powerSyncDatabase.ts` | Um banco OPFS por usuário (`mural-user-<uuid>.db`), `enableMultiTabs: true`; nenhum uso de fila CRUD. |
| `src/sync/powerSyncService.ts` | Conexão download-only; troca de usuário/logout faz `disconnectAndClear({soft:false})` + `close()` do banco anterior antes de abrir o próximo. |
| `src/powersync-revocation-poc/` (`runner.ts`, `database.ts`, `schema.ts`, `mock-backend.ts`) | Único uso atual de `getNextCrudTransaction()`/`complete()`; trata `transactionId` como `number \| null` com `?? null`; backend simulado (idempotência/tombstone **simulados**, não reais). |
| `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` §2.15, §7.1 | `mutation_receipts` aprovada com PK `(actor_id, operation_id uuid)` — **a derivação de `operation_id` a partir da identidade composta ainda não está definida** (ver §7 do relatório). |
| Tipos instalados (`node_modules/@powersync/common/lib/...CrudEntry.d.ts`, `CrudTransaction.d.ts`, `CommonPowerSyncDatabase.d.ts`) | Declarações públicas da 2.7.2 (via common 2.5.1). |
| Implementação instalada (`node_modules/@powersync/shared-internals/lib/client/BasePowerSyncDatabase.js`, `.../sync/bucket/SqliteBucketStorage.js`, `CrudEntry.js`) | SQL de agrupamento, `complete()`, leitura de `powersync_client_id()`. |
| Experimentos com o SDK real | Sondeios descartáveis iniciais + suíte final `src/sync/crud-transaction-identity.integration.test.ts` (20 testes). |

## 3. Semântica determinada

### 3.1 `CrudTransaction.transactionId`

- **Tipo público:** `transactionId?: number | undefined`, documentado como *"If null, this contains a list of changes recorded without an explicit transaction associated"* (`CrudTransaction.d.ts`, common 2.5.1). Nota: o texto diz "null", mas o tipo expressa ausência com `undefined`.
- **Runtime observado:** para linhas com `tx_id` NULL, o valor entregue é **`null`** (não `undefined`) — divergência entre `.d.ts` e runtime, já tolerada no código da POC via `?? null`.
- **Pode ser nulo?** Sim, por contrato, quando as mudanças foram registradas **sem transação explícita associada**. Na prática da 2.7.2, **todos os caminhos públicos de escrita exercitados produziram `tx_id` numérico**: `execute()` avulso, `executeBatch()`, `writeTransaction()` e `executeRaw()` (sondagem). Ou seja: na versão instalada, cada escrita pública recebe um `tx_id` próprio e crescente (tabela interna `ps_tx.next_tx`); escritas avulsas viram transações de 1 entrada com `tx_id` distinto. Não foi encontrado caminho público que produza `tx_id` NULL na 2.7.2; ele permanece possível pela representação interna (coluna `ps_crud.tx_id` anulável) e por eventual fila gravada por versão anterior do SDK — este último cenário **não foi testado**.
- **Estabilidade:** dentro de um mesmo banco, `transactionId` é monotônico, nunca reutilizado após `complete()` drenar a fila nem após `disconnectAndClear()` (testado). Num banco novo, reinicia em 1 — sozinho, colide entre bancos/usuários/dispositivos (testado).
- **Conclusão parcial:** `transactionId` **não serve como chave única global** (nulo é possível por contrato; reinicia por banco). Como **metadado** dentro do escopo `(user_id, powersync_client_id)`, ele é um identificador monotônico útil para correlação forense.

### 3.2 `CrudEntry.clientId`

- **Tipo público:** `clientId: number`, *"Auto-incrementing client-side id"*.
- **Origem interna observada:** é o `id` de `ps_crud`, declarado `INTEGER PRIMARY KEY AUTOINCREMENT`. Consequências provadas em teste:
  - **estável entre tentativas**: enquanto a linha não é removida por `complete()`, reentregas da mesma transação devolvem exatamente os mesmos `clientId`s, na mesma ordem (testado: duas chamadas a `getNextCrudTransaction()` sem `complete()` são idênticas);
  - **nunca reutilizado no mesmo banco**: nem após `complete()` esvaziar a fila, nem após `disconnectAndClear()` (testado);
  - **reinicia em 1 num banco novo** — sozinho, colide entre bancos (testado);
  - dentro de uma transação entregue pelos caminhos públicos, os `clientId`s são **estritamente crescentes e contíguos** (provado pelo lock global de escrita serializar as transações; testado).
- **Conclusão parcial:** a lista ordenada de `clientId`s é estável para reentrega e particiona a fila sem sobreposição entre transações do mesmo banco. É o componente confiável da hipótese.

### 3.3 `PowerSyncDatabase.getClientId()`

- **Tipo público:** `Promise<string>`; documentação instalada: *"Get an unique client id for this database. The id is not reset when the database is cleared, only when the database is deleted."*
- **Implementação:** `SELECT powersync_client_id()` lido da tabela interna `ps_kv` (chave `client_id`), com cache por instância no `SqliteBucketStorage`.
- **Observado em teste:** formato UUID; estável entre chamadas na mesma instância; **preservado após `disconnectAndClear()`** (que também preserva as sequências de §3.1/§3.2); **novo a cada banco novo** (arquivo perdido/recriado), caso em que separa sequências reiniciadas que colidiriam.
- **Escopo:** é o identificador **do arquivo/instância de banco local**, não do usuário nem formalmente do dispositivo. No aplicativo, como o nome do arquivo é derivado do UUID do usuário (`databaseFilenameForUser`) e o serviço fecha/limpa o banco anterior na troca de conta, na prática cada `(usuário, perfil de navegador)` tem seu próprio `powersync_client_id` persistente enquanto o arquivo OPFS existir.
- **Limitação:** a reabertura do **mesmo** arquivo OPFS (fechar/reabrir a aba ou o navegador) **não pôde ser testada** em jsdom/InMemory (ver §6). A evidência disponível é a documentação do tipo + o armazenamento em `ps_kv` dentro do arquivo + as POCs anteriores em navegador real que validaram persistência de dados no mesmo arquivo.

### 3.4 `getNextCrudTransaction()` — agrupamento

Implementação instalada (`BasePowerSyncDatabase.js`, shared-internals 1.6.1): usa a SQL recursiva sobre `ps_crud` que parte do menor `id` pendente e segue apenas para `id + 1` **enquanto `tx_id` for igual**; o `transactionId` da transação entregue é o do **último** item (`txId = last.transactionId`). Propriedades resultantes, todas exercitadas em teste com o SDK real:

- retorna **a transação mais antiga não concluída**, uma por vez, com **todas** as suas entradas em memória (contraste com `getCrudBatch`, que mistura/parte transações e não deve ser usado para o uploader);
- escritas de um mesmo `writeTransaction()` chegam agrupadas, com o mesmo `transactionId` em todas as entradas;
- escritas avulsas são transações separadas (1 entrada cada), em ordem FIFO;
- sem `complete()`, chamadas repetidas devolvem **a mesma** transação (base da reentrega reconhecível);
- com `tx_id` NULL, cada entrada é entregue **sozinha** (a igualdade `tx_id = tx_id` com NULL não é verdadeira em SQL) e duas entregas distintas têm `transactionId === null` nas duas;
- o agrupamento segue apenas sequências **contíguas** de `id` com o mesmo `tx_id`: um `tx_id` repetido após interrupção seria entregue como segunda transação com o **mesmo** `transactionId` (provado apenas por manipulação da tabela interna `ps_crud` — não ocorre pelos caminhos públicos testados, pois o lock de escrita impede intercalação).

### 3.5 `complete()`

Implementação instalada (`SqliteBucketStorage.handleCrudCheckpoint`): executa `DELETE FROM ps_crud WHERE id <= <último clientId da transação>` (e trata o write-checkpoint de sincronização, irrelevante aqui). Propriedades provadas:

- remove **somente** a transação entregue (e tudo que a precede já dela concluído); a fila anda para a próxima;
- é **idempotente na prática**: repetir `complete()` sobre transação já concluída não apaga entradas mais novas (o corte é `<= último clientId` daquela transação);
- **não apaga as linhas de dados locais** — só limpa a fila de upload (a reconciliação local depende de checkpoint sincronizado; já demonstrado na POC de revogação);
- no iterador `getCrudTransactions()`, completar uma transação marca ela e **todas as anteriores já emitidas**, nunca as seguintes (testado);
- se o uploader **não** chamar `complete()` (erro transitório lançado), a transação permanece e será reentregue idêntica (§3.2); se chamar `complete()` depois de um commit no servidor cuja resposta se perdeu, a operação não é reentregue — é exatamente aí que o recibo de idempotência (§7) protege a retentativa anterior ao `complete()`.

## 4. Avaliação da hipótese, componente a componente

| Propriedade necessária | Evidência | Atende? |
|---|---|---|
| Estável entre retentativas da mesma entrega | Mesma lista de `clientId`s enquanto não houver `complete()` (testado) | Sim |
| Não reutilizada por outra transação do mesmo banco | `AUTOINCREMENT` sem reinício após drenar/`disconnectAndClear()` (testado) | Sim |
| Distingue bancos/dispositivos diferentes com sequências reiniciadas | `powersync_client_id` novo por banco novo separa listas/`tx_id` iguais (testado) | Sim |
| Distingue usuários no mesmo dispositivo | `user_id` na chave + um arquivo de banco por usuário no aplicativo (testado no modelo do app) | Sim |
| Sobrevive a `transactionId` ausente | Identidade não usa `transactionId`; entregas NULL consecutivas têm listas distintas (testado) | Sim |
| Sobrevive a fracionamento de um mesmo `tx_id` | Listas diferentes geram identidades diferentes onde `transactionId` sozinho colidiria (testado, manipulação interna) | Sim |
| Ordenação canônica | Entrega é crescente/contígua pelos caminhos públicos (testado); a chave deve preservar a ordem entregue | Sim, com a regra de codificação abaixo |
| Codificação inequívoca | Concatenação ingênua colidiria (`[1,23]` × `[12,3]`); JSON da lista resolve (testado, função pura) | Sim, se codificada como lista |

**Achado lateral:** dentro de `(user_id, powersync_client_id)`, a lista de `clientId`s já é única — o `transactionId` é redundante como chave e fica corretamente relegado a metadado.

## 5. Cenários exigidos × cobertura

Suíte: `src/sync/crud-transaction-identity.integration.test.ts` (SDK real 2.7.2, VFS em memória; a função `candidateOperationIdentity` existe **somente** nesse arquivo de teste, como objeto da hipótese — nada foi ligado ao aplicativo).

| Cenário da tarefa | Teste(s) | Resultado |
|---|---|---|
| Transação com várias entradas | Agrupamento de `writeTransaction` com 3 entradas (PUT, PUT, PATCH): 1 transação, mesmo `transactionId`, ids crescentes/contíguos | Passou |
| Transação sem `transactionId` | (a) Caminhos públicos produzem `tx_id` numérico; (b) linhas NULL internas: entregas separadas, `transactionId` runtime `null`, identidades distintas; (c) função pura ignora `txId` ausente/`undefined` | Passou (com a ressalva de escopo de (b)) |
| Reentrega da mesma transação | Duas leituras sem `complete()` idênticas (entradas, `txId`, identidade) | Passou |
| Duas transações diferentes | Identidades distintas, `txId`s distintos, listas disjuntas; FIFO; sem reutilização após drenar | Passou |
| Recriação do banco local | Banco novo: `powersync_client_id` novo, sequências reiniciadas, identidade composta distinta; reabertura do mesmo arquivo OPFS **não testável** (§6) | Passou no modelo "arquivo novo" |
| Mudança de usuário no mesmo dispositivo | Dois bancos com os nomes por usuário do app: `txId` e `clientId`s iguais, identidades diferentes | Passou |
| Ordenação e estabilidade | Ordem de entrega crescente/contígua; estabilidade na reentrega; `[1,23]` ≠ `[12,3]`; vazio rejeitado; `complete()` parcial/iterador | Passou |
| Extras | `localOnly` fora da fila; `disconnectAndClear()` preserva id/sequências; agrupamento contíguo da SQL | Passou |

## 6. Limitações — o que NÃO foi provado

1. **Reabertura do mesmo arquivo OPFS** (fechar/reabrir navegador): jsdom não implementa OPFS e o `InMemoryVfs` não compartilha estado entre instâncias. Não se afirma garantia testada; a expectativa de persistência de `powersync_client_id` e das sequências nesse caso apoia-se na documentação do SDK e no armazenamento em `ps_kv` dentro do arquivo. Validação em navegador real fica pendente se o gate exigir essa prova.
2. **Multi-abas** (`enableMultiTabs: true` no app): os testes usaram `false`. A semântica de fila é compartilhada via worker no uso real; não foi exercitada aqui.
3. **Timeout após commit no servidor / recibo real:** esta tarefa prova a *identidade* no cliente. A deduplicação efetiva (`mutation_receipts` no PostgreSQL, já prototipada na Tarefa 7.2) só será provada com o uploader real — fora de escopo aqui por regra expressa.
4. **`tx_id` NULL por caminho público:** não reproduzido na 2.7.2 apesar das tentativas registradas (inclusive SQL bruto com BEGIN/COMMIT via camada wa-sqlite, que gerencia as próprias transações). Os testes de NULL manipulam a tabela interna `ps_crud` **apenas** para exercitar a SQL de agrupamento e a semântica documentada; isso não é uma garantia de API pública.
5. **Dois dispositivos do mesmo usuário / navegadores reais (Zen, Chrome Android):** modelados por dois bancos locais distintos; não houve teste em dispositivo.
6. **Perda do arquivo local após commit no servidor e antes de `complete()`:** a fila some com o arquivo e as operações não ressurgem — nenhuma identidade resolve perda de durabilidade local; o contrato padrão (completar logo após o commit) minimiza a janela.

## 7. Conclusão sobre a hipótese

**Hipótese VÁLIDA (condicional): a identidade composta `(user_id, powersync_client_id, lista ordenada de CrudEntry.clientId)` identifica de forma estável e única uma transação entregue por `getNextCrudTransaction()` na versão 2.7.2**, nas condições abaixo. O `transactionId` deve ser mantido apenas como metadado (correlação/diagnóstico dentro do mesmo banco), nunca como chave única.

Condições e pendências para a tarefa do uploader (não decididas aqui):

1. **Codificação canônica inequívoca** da lista (ex.: JSON dos três componentes, na ordem entregue) — nunca concatenação de dígitos; ordem deve ser a de entrega (observada crescente). Transações vazias devem ser rejeitadas.
2. **`user_id` deve vir do JWT validado no servidor** (`actor = sub`, §7.1 do contrato), não de valor declarado pelo cliente; o `powersync_client_id` é um discriminador fornecido pelo cliente dentro do escopo do ator — aceitável porque o recibo é chaveado por `(actor_id, operation_id)`, de modo que falsificá-lo só afetaria as próprias operações do ator.
3. **Derivação para `mutation_receipts.operation_id (uuid)` ainda pendente:** a hipótese entrega uma chave composta textual; ligá-la ao `uuid` atual do contrato exige uma derivação definida (ex.: hash dos componentes canônicos) ou uma mudança de tipo — decisão da tarefa de implementação do uploader, sem alteração de schema nesta etapa.
4. **Tamanho da lista:** um `writeTransaction` arbitrariamente grande geraria chave longa; um hash canônico resolve também esse ponto.
5. **Regra de um espaço por transação** (já demonstrada na POC de revogação): `complete()` descarta a transação inteira; a identidade não muda isso — os repositórios futuros devem proibir lotes multi-espaço.
6. **Janela de perda:** a identidade só protege reentregas enquanto a linha da fila existir no banco local (§6.6).

Fora essas condições — em especial a prova de persistência na reabertura do arquivo OPFS (§6.1) e a integração real com `mutation_receipts` (§6.3) — a hipótese está comprovada experimentalmente para a versão instalada.

## 8. Arquivos alterados

Apenas arquivos novos; nenhum arquivo existente foi modificado (migrations, Supabase, configuração do PowerSync, `.env`, código funcional e testes existentes intactos; nenhuma dependência nova; nenhum commit).

| Arquivo | Tipo |
|---|---|
| `docs/RELATORIO_IDENTIDADE_OPERACOES_TAREFA_7_9_1.md` | Novo — este relatório |
| `src/sync/crud-transaction-identity.integration.test.ts` | Novo — 20 testes experimentais isolados (função de identidade candidata apenas no arquivo de teste) |

## 9. Resultados das verificações

| Comando | Resultado |
|---|---|
| `npx vitest run src/sync/crud-transaction-identity.integration.test.ts` | **20/20 testes aprovados** (1 arquivo) |
| `npm test` (suíte completa) | **138/138 testes aprovados** (18 arquivos), sem regressão |
| `npm run typecheck` | Aprovado |
| `npm run lint` | Aprovado |

## 10. Estado final

Não se avançou para a implementação do uploader, conforme instruído. Aguardando revisão.

Pendências que esta tarefa deixa explicitamente para a etapa do uploader: derivação `identidade composta → mutation_receipts.operation_id`, política de codificação/hash, e a validação em navegador real da persistência do `powersync_client_id` na reabertura do arquivo OPFS, se exigida como gate.
