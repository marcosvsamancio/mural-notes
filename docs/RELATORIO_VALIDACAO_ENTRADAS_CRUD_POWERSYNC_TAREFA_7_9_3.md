# Relatório — Validação empírica das entradas CRUD do PowerSync (Tarefa 7.9.3)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Conclusão objetiva: COMPATÍVEL COM RESSALVAS** — o snapshot profundo e o contrato da 7.9.2 aceitam todas as entradas reais produzidas (13/13 cenários), com ressalvas sobre disponibilidade de `space_id` sem `trackPrevious`, mudança do próprio `space_id` e metadados de entrada (§7).

## 1. Ambiente e versões efetivamente verificadas

Verificado por `npm ls` e pelos `package.json` instalados (não presumido dos relatórios anteriores):

| Componente | Versão |
|---|---|
| `@powersync/web` | 2.7.2 |
| `@powersync/common` | 2.5.1 |
| `@powersync/shared-internals` | 1.6.1 |
| Vitest | 5.1.2 |
| jsdom | 31.1.0 |
| Node | v22.23.4 |

Tipos de coluna suportados pela versão instalada (`Column.d.ts`): apenas `TEXT`, `INTEGER`, `REAL` — não existe tipo booleano; "booleano" foi modelado como `INTEGER` 0/1.

## 2. Método de execução e infraestrutura usada

- **Reaproveitamento:** o padrão experimental da 7.9.1 (`src/sync/crud-transaction-identity.integration.test.ts`), que executa o SDK **real** (`new PowerSyncDatabase`, WASM SQLite via `WASQLiteVFS.InMemoryVfs`, `useWebWorker: false`, `enableMultiTabs: false`, shim de `fetch(file://)` para carregar o WASM no Node). Não foram duplicados os experimentos de identidade/agrupamento já cobertos lá.
- A infraestrutura OPFS da POC de revogação (`src/powersync-revocation-poc/database.ts`) **não** foi usada: ela exige navegador, contexto seguro e OPFS — incompatível com o ambiente automatizado jsdom (limitação já registrada na 7.9.1). Nada foi simulado com objetos manuais: toda entrada observada veio da fila CRUD real (`ps_crud`) de um `PowerSyncDatabase` real, apenas com VFS em memória em vez de arquivo OPFS (mesmo código de fila do SDK; ver limitações).
- Tabela descartável exclusiva do experimento (`probe_items`): `id` (implícito), `space_id` TEXT, `title` TEXT, `notes` TEXT anulável, `quantity` INTEGER, `is_pinned` INTEGER (0/1), `score` REAL. Duas configurações comparadas: sem `trackPrevious` e com `trackPrevious: { columns: ['space_id', 'title'] }` (forma suportada pela 2.7.2).
- Nenhum `uploadData` registrado, nenhuma sessão, rede, Supabase ou PowerSync Cloud. `complete()` só ocorreu dentro de `processCrudTransaction` (handler de teste), após as observações de cada transação; cada cenário usou um banco novo, fechado ao fim (`afterEach`).

### Código mínimo (reproduzível; completo no arquivo de teste)

```ts
const database = new PowerSyncDatabase({
  schema: new Schema({ probe_items: new Table(
    { space_id: column.text, title: column.text, notes: column.text,
      quantity: column.integer, is_pinned: column.integer, score: column.real },
    { trackPrevious: { columns: ['space_id', 'title'] } }, // ou {} sem rastreamento
  )}),
  database: { dbFilename: 'v793-x.db', vfs: WASQLiteVFS.InMemoryVfs,
              useWebWorker: false, enableMultiTabs: false },
})
await database.init()
await database.execute("INSERT INTO probe_items (id, space_id, title, notes) VALUES ('i1', 'espaco-793', 'T', NULL)")
const tx = await database.getNextCrudTransaction() // reler sem complete(): idêntico
const processable = toProcessableCrudTransaction(tx)
// snapshot exercitado pelo caminho público processCrudTransaction()
// (snapshotCrudEntries não é exportada; resolver/handler de teste capturam-na)
```

Arquivo do experimento: `src/sync/crud-entries-validation.integration.test.ts` (13 testes). Uma sondagem preliminar com logs (`crudProbe793.test.ts`) foi usada só para descobrir o formato sem afirmar expectativas e **foi removida**; o arquivo final contém as asserções sobre o comportamento observado.

## 3. Matriz de casos e resultados

| # | Caso | `op` | `opData` observado | `previousValues` | `space_id` p/ resolver padrão |
|---|---|---|---|---|---|
| 1 | Inserção (notes=NULL) | `PUT` | `{space_id, title, quantity:42, is_pinned:1, score:1.5}` — **NULL omitido** | `undefined` (com e sem track) | ✅ em `opData` |
| 2 | PATCH 1 campo (`notes`) | `PATCH` | `{notes:'nota nova'}` (só o alterado) | `undefined` sem track | ❌ `missing` |
| 3 | PATCH vários campos | `PATCH` | `{title, quantity:7, is_pinned:0}` | `undefined` sem track | ❌ `missing` |
| 4 | DELETE | `DELETE` | **`undefined`** (propriedade existe, valor `undefined`) | `undefined` sem track | ❌ `missing` |
| 5 | PATCH coluna rastreada (`title`) | `PATCH` | `{title:'Titulo novo'}` | `{space_id, title:'<anterior>'}` | ✅ em `previousValues` |
| 6 | PATCH coluna **não** rastreada (`notes`) | `PATCH` | `{notes:'mudou'}` | `{space_id, title:'<atual anterior>'}` — rastreadas vêm sempre | ✅ em `previousValues` |
| 7 | DELETE com track | `DELETE` | `undefined` | `{space_id, title}` | ✅ em `previousValues` |
| 8a | Agrupada (`writeTransaction`, 3 ops) | `PUT,PUT,PATCH` | na ordem executada; PUT parcial só com colunas informadas | `undefined` | misto por entrada |
| 8b | Avulsas (2 inserts) | `PUT` ×2 | completo (não nulos) | `undefined` | ✅ em `opData` |
| 9 | PATCH grava `NULL` | `PATCH` | `{notes:null, quantity:null}` — `null` explícito | `undefined` sem track | ❌ `missing` |
| 10 | PATCH do `space_id` **sem** track | `PATCH` | `{space_id:'espaco-novo'}` | `undefined` | ⚠️ identifica só o espaço **novo** |
| 11 | PATCH do `space_id` **com** track | `PATCH` | `{space_id:'espaco-novo'}` | `{space_id:'espaco-793', title}` | ⚠️ `undetermined/conflicting-values` (novo × antigo) |

Observações estruturais comuns a todas as entradas: ordem = ordem de execução; `clientId`s crescentes e contíguos nas agrupadas; `transactionId` numérico igual em todas as entradas da transação e distinto entre avulsas; releitura sem `complete()` devolve dados idênticos (mesmos `clientId`/`transactionId`/valores), confirmando a 7.9.1 também para estes formatos.

## 4. Exemplos representativos (runtime real)

```json
// PUT (notes era NULL -> omitido; is_pinned INTEGER vira number)
{ "clientId": 1, "id": "item-1", "op": "PUT", "table": "probe_items",
  "opData": { "is_pinned": 1, "quantity": 42, "score": 1.5, "space_id": "espaco-793", "title": "Titulo item-1" },
  "previousValues": "undefined", "transactionId": 1, "metadata": "undefined" }

// PATCH com trackPrevious=[space_id,title], mudando só notes
{ "op": "PATCH", "opData": { "notes": "mudou nota" },
  "previousValues": { "space_id": "espaco-793", "title": "Titulo novo" } }

// DELETE com track
{ "op": "DELETE", "opData": "undefined",
  "previousValues": { "space_id": "espaco-793", "title": "Titulo novo" } }
```

## 5. Tipos declarados (.d.ts) × runtime observado

| Declaração | Runtime observado | Divergência |
|---|---|---|
| `CrudTransaction.transactionId?: number \| undefined` ("if null…") | `number` em 100% dos caminhos públicos exercitados | Nenhuma nestes casos; o `null` da 7.9.1 só apareceu por manipulação interna de `ps_crud` (não reproduzido aqui) |
| `opData?` (PUT: "all non-null columns"; PATCH: "each changed column") | Confirmado literalmente: PUT omite `NULL` (inclusive `0` ser **incluído**), PATCH só alterados; PATCH→`NULL` inclui `null` explícito | Nenhuma |
| `previousValues?` só com track | Presente (`object`) só em PATCH/DELETE com a opção; `undefined` em PUT e sem track. Sem `onlyWhenChanged`, traz **todas** as colunas rastreadas em todo PATCH/DELETE, mudando ou não | Nenhuma; comportamento além do mínimo documentado |
| `metadata?` só com `trackMetadata` | Propriedade própria presente em toda entrada, valor `undefined` (trackMetadata desligado) | Snapshot do contrato **descarta** `metadata` e o `transactionId` de cada entrada — irrelevante hoje, mas seria perda se `trackMetadata` for usado no futuro |
| Valores de colunas | Só `string \| number \| null` observados; `INTEGER`/`REAL` → `number`; sem booleano nativo | Nenhuma — nenhum valor aninhado é produzível por colunas escalares |

Forma estrutural verificada em todas as entradas: `opData`/`previousValues`, quando objetos, têm protótipo `Object.prototype`, nenhuma chave symbol, todas as propriedades enumeráveis de dados (sem getters), e nenhum valor `undefined` aninhado — subconjunto estrito do que a cópia conservadora aceita. As entradas em si são instâncias de `CrudEntryImpl` (classe do SDK) com as 8 propriedades próprias (`clientId,id,op,opData,previousValues,table,transactionId,metadata`), sempre presentes mesmo quando `undefined`.

## 6. Validação do snapshot (caminho público)

Para **cada uma das 13 transações reais**: releitura estável conferida → `toProcessableCrudTransaction()` → `processCrudTransaction()` com resolver/handler de teste capturando o snapshot (a única chamada a `complete()` do experimento, após as observações). Em todos os casos:

- snapshot **aceito** (nenhum `unsnapshotable-entry`); o contentor produzido pelo SDK é sempre copiável pela cópia conservadora;
- valores e ordem profundamente iguais aos originais (incl. `null` explícito do PATCH→`NULL` e `opData=undefined` do DELETE);
- nenhuma referência compartilhada mutável (entrada, `opData`, `previousValues` são objetos novos);
- todos os níveis congelados; mutação pelo handler lança `TypeError` (modo estrito) sem afetar snapshot nem originais;
- resolver e handler recebem o mesmo snapshot congelado;
- `operation_id` confere com `deriveOperationId` usando o `getClientId()` real do banco.

## 7. Conclusão e ressalvas

**Compatível com ressalvas.** O formato real é compatível com `CrudEntryInput`/`CrudTransactionInput`, com `toProcessableCrudTransaction()` e com o snapshot profundo — nenhuma correção de contrato é necessária para aceitar entradas do SDK nos cenários exercitados. Ressalvas:

1. **Sem `trackPrevious`, `space_id` some em PATCH/DELETE** (casos 2–4, 9): o resolver padrão declara indeterminado e o processador recusa — comportamento de desenho, já documentado; fechar exige decisão arquitetural (schema futuro com rastreamento × lookup local), não correção deste contrato.
2. **Mudança do próprio `space_id`** (casos 10–11): sem track, o resolver identifica só o espaço novo (operação que também tocou o antigo); com track, opData×previousValues divergem e o resolver padrão recusa por conflito. O futuro uploader/servidor deve tratar troca de espaço explicitamente — não confiar no `space_id` derivado pelo cliente.
3. **Metadados de entrada** (`metadata`, `transactionId` por entrada) são descartados pelo snapshot; hoje `metadata` é sempre `undefined`, mas ligar `trackMetadata` exigiria estender o contrato antes.

## 8. Recomendações para a próxima tarefa

1. Decidir a fonte de `space_id` para PATCH/DELETE no schema futuro (ex.: `trackPrevious` nas tabelas sincronizadas que precisam dele, sabendo que rastreia sempre — custo de payload conhecido do caso 6 — ou lookup local por âncora), antes de ativar qualquer uploader.
2. Definir a regra para operações que mudam `space_id` (proibir no cliente? tratar no servidor como saída+entrada?) e a validação equivalente no servidor a partir do JWT/âncoras.
3. Se `trackMetadata` um dia for ligado, incluir `metadata` em `CrudEntryInput` e no snapshot na mesma tarefa.
4. Validar em navegador real/OPFS a reabertura do mesmo arquivo (limitação herdada da 7.9.1) antes de tratar `powersync_client_id` como persistente entre sessões.

## 9. Limitações do experimento

VFS em memória (não OPFS), `useWebWorker:false`, `enableMultiTabs:false` — semântica de fila é a do SDK real, mas persistência/reabertura/multi-abas não foram exercitadas. Tabela sintética com colunas escalares (os tipos que o schema do app usa); colunas JSON/anexos e opções `onlyWhenChanged`/`trackMetadata`/`ignoreEmptyUpdates` não foram exercitadas. Sem serviço de sincronização: upload/download não fizeram parte (por escopo).

## 10. Arquivos e comandos

**Criados:** `src/sync/crud-entries-validation.integration.test.ts` (13 testes), `docs/RELATORIO_VALIDACAO_ENTRADAS_CRUD_POWERSYNC_TAREFA_7_9_3.md` (este). **Temporário removido:** `src/sync/crudProbe793.test.ts` (sondagem inicial, substituído pelo arquivo final). **Alterados:** nenhum arquivo existente — em particular `operationIdentity.ts`, `uploaderContract.ts` e `src/sync/schema.ts` intactos (nenhum defeito impediu a observação).

| Comando | Resultado |
|---|---|
| `npx vitest run src/sync/crud-entries-validation.integration.test.ts` | **13/13 aprovados** |
| `npm test` | **238/238 aprovados** (21 arquivos) — 225 anteriores + 13 novos, sem regressão |
| `npm run typecheck` | Aprovado (após corrigir 1 parâmetro não usado no próprio arquivo de teste) |
| `npm run lint` | Aprovado |
| `npm run build` | Aprovado (`dist/` ignorado pelo git) |

**Confirmação expressa:** nenhum dado do aplicativo, banco OPFS do usuário, sessão autenticada, Supabase, PowerSync Cloud ou qualquer backend/ambiente remoto foi acessado ou alterado. Todos os experimentos rodaram em bancos em memória descartáveis com dados sintéticos (`espaco-793`, títulos fictícios). Nenhum `uploadData` foi registrado e o uploader não foi implementado nem conectado. Nenhum commit foi feito.
