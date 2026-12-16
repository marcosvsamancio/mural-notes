# Relatório — Revisão corretiva da Tarefa 7.9.2

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Escopo:** correção pontual de `src/sync/operationIdentity.ts` e `src/sync/uploaderContract.ts` (+ seus testes). Nenhum uploader foi implementado ou conectado ao aplicativo; o relatório original da 7.9.2 não foi alterado — os pontos corrigidos aqui o supersedem onde divergem (notadamente: rejeição permanente sem recorder e o snapshot raso).

## 1. Correções aplicadas

### 1.1 Strings UTF-16 malformadas rejeitadas (`operationIdentity.ts`)

`TextEncoder` converte surrogate isolado em U+FFFD, o que faria duas strings JS distintas (ex.: `"a\uD800"` e `"a\uDC00"`) derivarem o mesmo `operation_id`. Adotada a política de **rejeitar**: `validateOperationIdentityInput` agora detecta, em `userId` e `powersyncClientId`, surrogate alto sem baixo seguinte ou baixo sem alto anterior, e lança `OperationIdentityValidationError` com o novo código `malformed_string`. Pares válidos (astral/emoji) passam intactos. **O algoritmo, a forma canônica e todos os vetores existentes para entradas válidas não mudaram** — os testes de vetor seguem verdes sem alteração de valores esperados.

### 1.2 Rejeição permanente exige registro explícito (`uploaderContract.ts`)

Antes, `onPermanentRejection` era opcional e o processador confirmava mesmo sem callback. Agora, no caminho `permanent-rejection`: sem `onPermanentRejection`, ou se ele lançar, o processador lança `TransientUploadError` ("…sem mecanismo de registro disponível…; a transação é preservada na fila") **sem chamar `complete()`**. Só após o callback concluir com sucesso a transação é confirmada. O callback continua desnecessário em fluxos que só aceitam operações. O teste anterior que afirmava o comportamento antigo foi substituído pelo que exige a preservação da fila, e a documentação do contrato (cabeçalho e `ProcessCrudTransactionOptions`) foi atualizada.

### 1.3 Snapshot profundo e imutável das entradas (`uploaderContract.ts`)

`Object.freeze([...entries])` (raso) foi substituído por `snapshotCrudEntries`, executado **antes** do resolver de espaço e do handler — logo, nem resolver nem handler recebem os objetos originais:

- Cópia estrutural recursiva de `opData`/`previousValues` **sem serialização**: primitivos são preservados exatamente (inclusive `bigint` e `NaN`/`Infinity`, que uma ida-e-volta JSON alteraria); só arrays densos sem propriedades extras e objetos simples (protótipo `Object.prototype`/`null`, apenas propriedades de dados enumeráveis, sem chaves symbol) são clonados; cada nível é congelado com `Object.freeze`.
- Qualquer valor não copiável com segurança — `undefined` aninhado, função, symbol, `Date`/Map/instância de classe, acessores (getters), chaves symbol/não enumeráveis, arrays esparsos ou com extras, ciclos — rejeita a transação com `TransactionNotProcessableError` (`reason: 'unsnapshotable-entry'`, novo código) **antes** do handler, sem `complete()`.
- Compatibilidade com o SDK: as entradas reais vêm de JSON persistido em `ps_crud` (objetos simples/valores JSON), portanto passam pela cópia; nenhuma conversão de tipo é introduzida.

### 1.4 Validação explícita de `op` (`uploaderContract.ts`)

O antigo `nonBlank(entry.op)` foi substituído por pertencimento ao conjunto `PUT|PATCH|DELETE` (valores de `UpdateType` no SDK 2.7.2). `op` inválido, ausente, não-string ou em outra capitalização rejeita a entrada (`invalid-entry`) na validação inicial — antes da derivação da identidade, do snapshot, do resolver de espaço e do handler.

## 2. Arquivos alterados nesta revisão

| Arquivo | Alteração |
|---|---|
| `src/sync/operationIdentity.ts` | Código `malformed_string` + `hasLoneSurrogate` + uso na validação |
| `src/sync/operationIdentity.test.ts` | +7 testes (malformadas, colisão via U+FFFD, par válido aceito) |
| `src/sync/uploaderContract.ts` | `op` estrito, snapshot profundo (`unsnapshotable-entry`), rejeição permanente exige recorder |
| `src/sync/uploaderContract.test.ts` | Teste de rejeição sem recorder corrigido; +5 testes de `op`; +10 de snapshot (mutação de objeto/aninhados, mutação do original durante o handler, resolver sobre snapshot, não copiáveis, ciclo, preservação de primitivos) |
| `docs/RELATORIO_REVISAO_CORRETIVA_TAREFA_7_9_2.md` | Novo — este relatório |

Nenhum outro arquivo foi alterado (schema SQLite, autenticação, migrations, Supabase, PowerSync Cloud intactos; nenhuma dependência nova; nenhum commit).

## 3. Testes e verificações executados

| Comando | Resultado |
|---|---|
| `npx vitest run src/sync/operationIdentity.test.ts` | **35/35 aprovados** (28 anteriores, vetores intactos, +7 novos) |
| `npx vitest run src/sync/uploaderContract.test.ts` | **52/52 aprovados** (37 anteriores com 1 corrigido, +15 novos líquidos de `op`/snapshot) |
| `npm test` (suíte completa) | **225/225 aprovados** (20 arquivos) — 203 da 7.9.2 + 22 novos, sem regressão |
| `npm run typecheck` | Aprovado |
| `npm run lint` | Aprovado |
| `npm run build` | Aprovado (artefato somente em `dist/`, ignorado pelo git) |

Cobertura nova explícita: rejeição permanente sem recorder não confirma e lança `TransientUploadError`; tentativa de mutação pelo handler sobre entrada, `opData`, objeto aninhado, array aninhado e `previousValues` (snapshot e originais inalterados, congelamento em todos os níveis); mutação dos objetos originais durante o handler não afeta o conteúdo entregue; `Date`/função/`undefined` aninhado/Map/symbol/ciclo rejeitados antes do handler; `op` inválido rejeitado antes do resolver (verificado com espiões).

## 4. Limitações e observações

1. **Snapshot conservador por desenho:** valores que o SDK não produz (getters, `Date`, instâncias) são rejeitados em vez de convertidos. Se uma captura real do SDK entregar algum desses tipos em `opData`, a transação será rejeitada antes do handler — comportamento visível e seguro, a revisitar com evidência real.
2. **Codificação futura dos dados:** preservar `NaN`/`Infinity`/`bigint` no snapshot é fiel à memória JS; a serialização para envio ao servidor (JSON) é decisão do uploader futuro e converteria esses valores — fora deste contrato.
3. Permanecem as pendências da 7.9.2: recomputação do `operation_id` no servidor, fonte do `space_id` em PATCH/DELETE sem `trackPrevious`, política de quarentena para transações não processáveis e onde registrar rejeições permanentes localmente. O recorder agora é obrigatório no caminho permanente, mas **qual** mecanismo concreto o fornecerá continua decisão arquitetural futura.

## 5. Confirmação de escopo

O algoritmo de identidade não foi alterado além da rejeição de strings malformadas; nenhum uploader funcional foi implementado e os módulos continuam não importados pelo aplicativo. Nenhum serviço externo, banco, migration, schema, autenticação, configuração do PowerSync Cloud, variável de ambiente ou segredo foi alterado; nenhuma dependência foi instalada; nenhum commit foi feito; nenhum teste existente foi apagado (um teste foi corrigido quanto ao comportamento esperado, conforme §1.2).
