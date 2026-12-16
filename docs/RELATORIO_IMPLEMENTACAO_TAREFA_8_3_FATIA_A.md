# Relatório — Tarefa 8.3, Fatia A: Base de cartões (implementação local)

**Data:** 15/12/2026 · **Escopo:** somente local. Migration preparada e revisável; **não aplicada remotamente**.

## 1. Resumo do que foi implementado

- Migration versionada `20261215120000_cards_completion_timezone.sql` completando `cards` ao contrato v1.1.0 (§2.6) e adicionando `spaces.timezone` (§2.2), com backfill explícito e preservação dos dados.
- Schema local PowerSync atualizado com as colunas novas de `cards` e `spaces.timezone` (sem tabelas novas, sem mudar `localOnly` ou `trackPrevious`).
- Código cliente ajustado apenas para continuar funcionando com o schema ampliado; nenhum comportamento funcional novo (sem prioridade/fixação/arquivo/lixeira na UI).
- Decisão de compatibilidade registrada no código: a mutação local de criação **não envia** as colunas novas, porque o RPC atual do uploader rejeita chaves fora da whitelist da fatia `cards` (rejeição permanente). Após a migration ser aplicada, os defaults do servidor preenchem os campos novos. Expandir a whitelist do RPC é trabalho de fatia posterior, fora deste escopo.

## 2. Arquivos criados e modificados

**Criados:**
- `supabase/migrations/20261215120000_cards_completion_timezone.sql`
- `tools/validation/fatia-a/seed-pre.sql` e `tools/validation/fatia-a/assertions.sql` (validação descartável local)
- este relatório

**Modificados:**
- `src/sync/schema.ts` (colunas novas; tipos transitórios anuláveis — ver §5)
- `src/sync/schema.test.ts` (presença/tipos das colunas novas)
- `src/cards/cardsQuery.ts` (SELECT inclui as colunas novas)
- `src/cards/cardMutations.ts` (comentário da decisão de compatibilidade; SQL de INSERT inalterado)
- `src/test/fakePowerSyncDatabase.ts` (fake aceita o INSERT atual e devolve linhas com os campos novos)
- `src/test/spacesTestHarness.tsx`, `src/pages/MuralPage.test.tsx` (fixtures com os campos novos)
- `AGENTS.md` e `docs/STATUS_IMPLEMENTACAO.md` (registro factual da Fatia A preparada, não aplicada)

## 3. Migration e estratégia de backfill

- **`cards`:** adiciona `state` (NOT NULL, default `'active'`), `previous_state`, `is_priority`/`is_pinned` (NOT NULL, default `false`), `color`, `archived_at`, `trashed_at` e `last_activity_at`. Backfill explícito: `last_activity_at := COALESCE(updated_at, created_at)` nas linhas existentes; depois NOT NULL + DEFAULT `now()`. Demais campos nascem dos defaults (estado ativo, sem datas, sem cor).
- **`cards.body`:** passa a anulável com DEFAULT NULL (spec §2.6). Linhas existentes mantêm `''`, que já satisfaz o CHECK para `type='text'`.
- **`spaces.timezone`:** NOT NULL com default `'America/Cuiaba'` aplicado às linhas existentes. **Escolha revisável antes da aplicação:** é o fuso-exemplo do projeto (AGENTS §7) e o fuso do criador dos espaços atuais; nenhum evento existe nesses espaços, logo nenhum instante é reinterpretado. A formalização do default de implantação segue pendente na spec (§6, `create_space`) e deve ser confirmada na revisão desta migration.
- **`create_space`:** assinatura atualizada para o contrato `create_space(p_name, p_timezone DEFAULT NULL)` — nome validado, fuso informado validado contra `pg_timezone_names` (IANA) ou resolvido pelo default acima; cria espaço + `owner` na mesma transação, exatamente como a POC. A definição formal do default permanece pendente na spec.
- **Idempotência:** a migration foi aplicada duas vezes seguidas em PostgreSQL descartável sem erro (guardas `IF NOT EXISTS` em colunas/constraints/índices e `CREATE OR REPLACE` na função). Constraints/índices já válidos da POC foram preservados.

## 4. Constraints e índices adicionados

- `cards_state_check`: `state IN ('active','archived','trash')`.
- `cards_state_coherence_check`: matriz exaustiva da spec §2.6 em formulação null-safe (`IS NOT DISTINCT FROM`, decisão D-205) — qualquer combinação fora das quatro linhas é `FALSE`, nunca `NULL`.
- `cards_body_type_check`: `body IS NOT NULL` somente quando `type = 'text'`.
- `cards_color_check`: cor nula ou hex `#RRGGBB`.
- `spaces_timezone_nonempty`: `btrim(timezone) <> ''`.
- Índices: `(space_id, state, is_pinned DESC, last_activity_at DESC)` (Mural/Prioridades), `(space_id, state, archived_at DESC)` (Arquivo), `(space_id, state, trashed_at)` (limpeza da Lixeira).

## 5. Schema local e impacto no cliente

- `cards` locais ganham: `state`, `previous_state`, `is_priority`, `is_pinned`, `color`, `archived_at`, `trashed_at`, `last_activity_at` (TEXT/INTEGER). `spaces` ganha `timezone` (TEXT). `trackPrevious: ['space_id']` preservado; nenhuma tabela nova.
- **Tipos transitórios anuláveis** (`string | null` etc. em `SpaceRow`/`CardRow`): enquanto a migration não for aplicada no remoto, linhas sincronizadas dessas colunas são `NULL` no SQLite local. Quando a migration for aplicada, os valores do servidor passam a fluir normalmente. Este é um estado de transição documentado, não um erro.
- A query de listagem seleciona as colunas novas (ainda não usadas pela UI). Criação/edição/exclusão de cartões de texto mantêm o mesmo comportamento; nenhuma escrita nova vai ao Supabase além do caminho PowerSync existente.

## 6. Testes executados e resultados

| Verificação | Resultado |
|---|---|
| `npm test` | **299/299 testes** (29 arquivos) aprovados |
| `npm run typecheck` | aprovado |
| `npm run lint` | aprovado |
| `npm run build` | aprovado; build de produção sem artefato `T7.10 DEV` |
| PostgreSQL descartável local (POC + uploader + seed pré-existente → migration aplicada 2× → asserções) | backfill `state='active'`, `last_activity_at=updated_at`, `timezone='America/Cuiaba'`; CHECKs rejeitaram archived sem data, trash sem `previous_state`, active com `archived_at`, text sem `body` (explícito e via default NULL), cor inválida; aceitaram trash válido e `list` com `body` nulo; `create_space` com fuso informado válido OK, fuso inválido rejeitado, caminho do default executado sem erro; segunda aplicação idempotente OK. Container removido ao final. |

Os testes automatizados do cliente são locais/mockados (jsdom não implementa OPFS), como nas tarefas anteriores; o comportamento em navegador real com a migration aplicada só poderá ser validado após autorização de aplicação remota.

## 7. Comandos de validação

Comandos executados: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Validação SQL descartável: container PostgreSQL 16 local com stub (`tools/validation/upload-7_9_7/local-pg-stub.sql`), migrations POC e do uploader, `tools/validation/fatia-a/seed-pre.sql`, migration da Fatia A aplicada duas vezes e `tools/validation/fatia-a/assertions.sql`.

## 8. Limitações e pontos que dependem de decisão

1. ~~**Default de `spaces.timezone` (`'America/Cuiaba'`)**~~ — **superado pela revisão técnica** (ver §10): valor padrão aprovado `America/Sao_Paulo`, coluna sem DEFAULT, timezone obrigatório e explícito na RPC.
2. **Whitelist do RPC do uploader** continua aceitando só as colunas da fatia `cards` atual; por isso o cliente não envia as colunas novas. Quando a Fatia A for aplicada remotamente, os defaults do servidor preencherão os campos; enviar as chaves novas exigirá expandir o RPC em fatia própria (decisões D1–D4 do plano seguem não implementadas e não aprovadas por silêncio).
3. **Tipos anuláveis transitórios** no cliente até a aplicação remota (ver §5).
4. Fora de escopo e não tocados: `card_list_items`, `card_links`, `card_events`, `comments`, complementação de `card_activity`, labels, novas RPCs/tabelas/streams, expansão do `upload-crud`, UI de prioridade/fixação/arquivo/lixeira, `profiles`, `space_settings`.

## 9. Confirmações

- **A migration NÃO foi aplicada remotamente.** Nenhum SQL remoto foi executado; nenhum acesso a Supabase/PowerSync foi feito nesta tarefa (somente PostgreSQL descartável local).
- **Não houve acesso a `Nós` nem a produção**, nem criação/alteração de serviços, credenciais ou arquivos `.env`.
- **Não houve commit nem push.**
## 10. Correções pós-revisão técnica (15/12/2026)

Decisões aprovadas e aplicadas localmente sobre esta mesma Fatia A:

- **Fuso padrão `America/Sao_Paulo`; `spaces.timezone` TEXT NOT NULL sem DEFAULT na coluna.** Backfill das linhas existentes via `UPDATE` para `America/Sao_Paulo`, depois `SET NOT NULL` (nenhum DEFAULT persiste).
- **`create_space(p_name, p_timezone)` com timezone obrigatório** (sem default de parâmetro): a RPC rejeita fuso nulo, vazio ou só com espaços (22023) e valida o identificador contra `pg_timezone_names`. Autenticação, SECURITY DEFINER, `search_path`, validação de nome e criação de espaço + membership `owner` na mesma transação foram preservados. `space_settings` NÃO foi implementado (fora do escopo).
- **Dependências da assinatura antiga verificadas** em PostgreSQL descartável antes do DROP: `pg_depend` retornou **0** dependências de `create_space(text)`; o DROP continua sem CASCADE (falharia se dependência existisse).
- **CHECK `body`/`type` autossuficiente:** `CHECK ((type = 'text') IS NOT DISTINCT FROM (body IS NOT NULL))`. Nota de forma: a forma literal com `IS` sugerida na revisão (`(type='text') IS (body is not null)`) é **sintaxe inválida no PostgreSQL** (erro de sintaxe comprovado em execução); `IS NOT DISTINCT FROM` é a formulação válida equivalente, null-safe e com resultado booleano nunca nulo — `type NULL` é rejeitado pelo próprio CHECK (`FALSE`), além do NOT NULL.
- **Testes SQL da POC atualizados** (`supabase/tests/revocation_poc_security.sql`): todas as chamadas passam `'America/Sao_Paulo'` explicitamente; T11g/T11h passam a exigir 2 parâmetros `text`; T11i/T11j usam `create_space(text, text)`; novos T11f2 (fuso nulo) e T11f3 (fuso vazio/só espaços); sementes de `spaces` incluem `timezone` explícito.
- **Comentário de cabeçalho de `src/sync/schema.ts` corrigido** (não afirma mais corresponder exatamente à POC; registra a ampliação da Fatia A e o estado transitório até a aplicação remota). Fixtures (`spacesTestHarness`) atualizadas para `America/Sao_Paulo`.
- Índices da Fatia A preservados; CHECK de timezone com `btrim` mantido; tipos anuláveis do cliente mantidos enquanto a migration não for aplicada; uploader, Sync Streams e publicação PowerSync intocados.

**Requisito registrado para a etapa própria de criação de espaços (não implementado aqui):** a interface deverá apresentar o campo de fuso horário explicitamente, iniciando com `America/Sao_Paulo` selecionado, e enviar o valor escolhido explicitamente ao servidor em toda criação.

**Validação das correções (local, descartável):**

- PostgreSQL 16 descartável: POC + uploader + seed pré-Fatia → dependências de `create_space(text)` = 0 → migration aplicada 2× (idempotente) → coluna `timezone` conferida como `NOT NULL` e **sem DEFAULT** → asserções com backfill `America/Sao_Paulo`, rejeições de fuso nulo/vazio/inválido, aceitação de fuso informado, casos de `body`/`type` incl. `type NULL` rejeitado → assinatura/grants conferidos (`pronargs=2`, SECURITY DEFINER, anon sem EXECUTE, authenticated com EXECUTE).
- Suíte SQL da POC (`revocation_poc_security.sql`, executada na forma transacional original do arquivo, com stub local reforçado apenas dentro do container): **61 verificações PASSOU**, incluindo **toda a seção T11** (criação via RPC, rejeições, T11f2/T11f3 novos, assinatura e grants). A verificação seguinte, T12g, falhou por artefato do harness local — `now()` é constante dentro da transação única do arquivo e iguala o `joined_at` semeado, de modo que o trigger de imutabilidade corretamente não dispara; a seção T12 não foi tocada por esta correção e a falha não está relacionada à Fatia A. As verificações posteriores a T12g não foram executadas nessa corrida.
- `npm test` **299/299**, `npm run typecheck`, `npm run lint` e `npm run build` aprovados após as correções.

**Confirmações desta etapa de correções:** nenhuma migration aplicada remotamente; nenhum SQL remoto executado; nenhum acesso a `Nós`/produção; nenhuma alteração de infraestrutura/credenciais; Fatias B–E não implementadas; **sem commit nem push**.
## 11. Investigação e correção do harness T12g — suíte SQL da POC completa (15/12/2026)

Pendência única deixada pela revisão das correções: a verificação **T12g** ('O trigger bloqueia alteração de `joined_at` mesmo para o owner') falhava na execução local sem disparar erro algum.

**Causa raiz (harness, não produção):** `private.enforce_immutable_columns` compara OLD×NEW com `IS DISTINCT FROM` e só levanta `P0001` quando um valor realmente muda. O arquivo de testes roda numa **única transação** (`BEGIN`…`ROLLBACK`), na qual `now()` é constante (timestamp da transação). A semente de `space_members` não informava `joined_at`, que nascia do DEFAULT `now()` — ou seja, exatamente o mesmo valor que o `UPDATE` de T12g atribuía (`set joined_at = pg_catalog.now()`). Atribuir o mesmo valor não é uma alteração: o trigger corretamente não disparou. As verificações irmãs T12e/T12f não eram afetadas porque trocam UUIDs por valores distintos. O trigger e qualquer regra de produto estão corretos; **nenhuma alteração de produção foi feita**.

**Correção aplicada (somente a semente do harness, em `supabase/tests/revocation_poc_security.sql`):** as três linhas semeadas de `space_members` passaram a informar explicitamente `joined_at = now() - interval '1 day'`, com comentário explicando o motivo. T12g, suas asserções e o trigger ficaram **intocados** — o teste continua tentando alterar `joined_at` para `now()` como owner e esperando `P0001`, agora com um valor inicial de fato distinto.

**Execução completa (PostgreSQL 16 descartável local; stub mínimo + colunas de `auth.users` do Supabase adicionadas apenas dentro do container descartável; POC + migration do uploader + migration da Fatia A aplicadas antes da suíte):**

- **Resultado: suíte completa aprovada — 82 verificações PASSOU, 0 FALHOU, 0 não executadas**, encerrando com `OK: todos os testes de segurança passaram.`
- Aprovadas, por bloco: T11a–T11l (incl. T11f2/T11f3 da Fatia A), T01a–T01c, T02a–T02c, T03, T04a–T04e, T08a–T08h, T09a–T09c, T12a–T12g (**T12g incluído**), T10a–T10h, T05a–T05f, T13a–T13l, T11m–T11o, T07a–T07g.
- Nenhuma verificação falhou; nenhuma ficou não executada (a última, T07g, precede a linha final de OK do arquivo).

**Confirmações desta etapa:** somente o arquivo de testes da POC foi alterado (semente de `space_members`); migration, RPC, schema local, uploader e regras de produto intocados; nenhuma operação remota; nenhum acesso a `Nós`/produção; **sem commit nem push**.
