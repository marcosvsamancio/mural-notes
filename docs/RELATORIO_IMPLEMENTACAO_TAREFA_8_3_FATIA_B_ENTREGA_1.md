# Relatório de implementação — Tarefa 8.3, Fatia B, Entrega 1 (`card_list_items`)

**Data:** 16/12/2026  
**Tarefa:** Tarefa 8.3 — Fatia B (`card_list_items`), **Entrega 1**, execução **somente local**.  
**Natureza:** implementação SQL versionada + contrato da RPC de reordenação + harness/testes PostgreSQL descartáveis locais + documentação.  
**Fora do escopo nesta entrega:** uploader/endpoint, publicação PostgreSQL, Sync Streams, schema local PowerSync, interface, Edge Functions, operação remota e commit/push.

**Confirmação de escopo:** nenhum ambiente remoto foi acessado ou alterado (`Mural-teste`, `Nós`, `Mural-Produção`, PowerSync Cloud). Nenhuma migration foi aplicada remotamente; nenhuma Edge Function foi implantada; nenhum segredo foi lido/exposto; nenhum commit ou push foi realizado. A especificação `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` v1.1.0 **não foi alterada**.

---

## 1. Resumo executivo

Entregue localmente a base SQL da Fatia B:

- migration `supabase/migrations/20261216120000_card_list_items.sql` (581 linhas, SHA-256 `d04e938cddc2f0e9ed265b6129edf6814455b92616b6b6f4ed5f53c2ee71cae5`) com a tabela `public.card_list_items`, constraints, índice, triggers de imutabilidade/`updated_at`/guarda do pai/posição inicial pelo servidor, RLS e privilégios mínimos;
- RPC `public.reorder_list_items(p_card_id uuid, p_ordered_item_ids uuid[], p_operation_id uuid) → jsonb`, atômica e idempotente, com locks na ordem global, validação de permutação exata e recibo em `mutation_receipts`;
- compatibilidade com tombstones de cartão (`cards`) e de item (`card_list_items`) sem alterar o contrato de `sync_tombstones` nem o CHECK existente;
- harness local reproduzível em `tools/validation/fatia-b/` executado em PostgreSQL 16.16 descartável (Podman, container removido ao final): **65 asserções sequenciais PASS** (contagem total do log: 66 linhas `PASSOU`, incluindo o marcador final), **C1–C6 concorrentes PASS**, **nenhum deadlock**, **82 PASS** na suíte existente de segurança da POC, cenários S1–S9 do uploader de `cards` OK e **299/299** testes TypeScript existentes;
- decisões **D2, D3 e D4 formalizadas** e aplicadas; contrato SQL de **criação de lista + itens iniciais como única unidade lógica de upload** documentado para a Entrega 2, sem criar caminho paralelo de escrita.

---

## 2. Arquivos criados/modificados

### 2.1 Criados

| Arquivo | Finalidade |
|---|---|
| `supabase/migrations/20261216120000_card_list_items.sql` | Migration da Fatia B (tabela, triggers, RLS/privilégios, RPC de reordenação, alinhamento de owner, comentários do contrato de Entrega 2). |
| `tools/validation/fatia-b/local-pg-stub.sql` | Stub descartável local de `auth.users`/`auth.uid()` e roles (`anon`, `authenticated`, `service_role`). Não é produto. |
| `tools/validation/fatia-b/tests_sequential.sql` | Suíte SQL sequencial T01–T20, T13g/T13h, T19b2/T19e/T19f e T18a/T18b (transação única com `ROLLBACK`). |
| `tools/validation/fatia-b/seed_concurrent.sql` | Fixtures dos cenários concorrentes. |
| `tools/validation/fatia-b/tests_concurrent.sh` | Cenários C1–C6 com sessões `psql` independentes e varredura de deadlock. |
| `tools/validation/fatia-b/run_all.sh` | Runner local: container PostgreSQL 16 descartável (`wal_level=logical`), aplicação das migrations, suíte sequencial, concorrência e remoção do container. |
| `tools/validation/fatia-b/run_existing_regressions.sh` | Regressão em containers descartáveis das suítes existentes de segurança da POC e do uploader `rpc-scenarios.sql`. |
| `tools/validation/fatia-b/logs/*` | Evidências locais da execução (logs do PostgreSQL descartável, removido ao final). |
| `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_B_ENTREGA_1.md` | Este relatório. |

### 2.2 Modificados

| Arquivo | Alteração |
|---|---|
| `AGENTS.md` | Entrada cronológica aditiva de 16/12/2026 registrando a Entrega 1 local da Fatia B, decisões, testes e ausência de operação remota/commit. |
| `docs/STATUS_IMPLEMENTACAO.md` | Atualização cronológica aditiva de 16/12/2026 com o estado local implementado/validado e pendências da Entrega 2. |
| `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md` | Novo registro cronológico (seção 13) sobre a Entrega 1 local da Fatia B. |

### 2.3 Não alterados (verificado)

- `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` (v1.1.0) — não editado.
- `supabase/functions/upload-crud/index.ts`, `supabase/functions/_shared/operationIdentity.ts` — não editados.
- `src/sync/uploader.ts`, `src/sync/uploaderContract.ts`, `src/sync/uploadProblems.ts`, `src/sync/schema.ts` — não editados.
- Migrations anteriores (`20261211234814_...`, `20261214210000_...`, `20261215120000_...`) — não editadas.
- Publicação `powersync`, Sync Streams e Edge Functions — não alteradas; nenhum comando remoto executado.
- `supabase/tests/revocation_poc_security.sql` — não editado.

---

## 3. Estrutura da migration `20261216120000_card_list_items.sql`

### 3.1 Tabela e constraints

`public.card_list_items` conforme §2.7 / v1.1.0:

| Coluna | Tipo | Nulidade/default | Regra |
|---|---|---|---|
| `id` | `uuid` | NOT NULL, **sem default** | PK gerada pelo cliente |
| `card_id` | `uuid` | NOT NULL | FK composta com `space_id` |
| `space_id` | `uuid` | NOT NULL | FK composta; mesmo espaço do cartão |
| `text` | `text` | NOT NULL | CHECK `btrim(text) <> '' AND char_length(text) <= 2000` |
| `is_checked` | `boolean` | NOT NULL DEFAULT `false` | Estado de marcação |
| `position` | `integer` | NOT NULL | CHECK `position >= 0`; posição autoritativa do servidor |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` | Servidor |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` | Servidor (trigger) |

Constraints nomeadas:

- `card_list_items_card_space_fk`: FK composta `(card_id, space_id) → public.cards (id, space_id) ON DELETE CASCADE` (usa `cards_id_space_unique` já existente);
- `card_list_items_card_position_unique`: `UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED`;
- `card_list_items_text_check` e `card_list_items_position_check`;
- índice explícito `card_list_items_space_idx (space_id)`; o índice único de `(card_id, position)` atende ordem/validação.

### 3.2 Funções e triggers

1. **`private.card_list_items_before_insert()`** (BEFORE INSERT, `SECURITY DEFINER`, `search_path=''`):
   - lock do espaço `FOR KEY SHARE` (ordem global §3.6);
   - lock do cartão pai `FOR UPDATE` (serializa inserção × inserção × reordenação × exclusão do cartão; e permite `MAX(position)+1` sem colisão);
   - advisory lock transacional da entidade item (`pg_advisory_xact_lock(hashtextextended('card_list_items:' || id, 0))`) **antes** de consultar tombstone próprio;
   - verifica tombstones de espaço/cartão/`card_list_items` sob os locks e rejeita `ENTITY_DELETED`;
   - exige que o cartão exista no mesmo `space_id` e tenha `type = 'list'` (`CARD_TYPE_MISMATCH` quando outro tipo);
   - ignora a `position` enviada pelo cliente e atribui `COALESCE(MAX(position), -1) + 1`;
   - fixa `created_at`/`updated_at` com `now()` do servidor.
2. **`private.card_list_items_guard_parent_update()`** (BEFORE UPDATE OF `card_id, space_id`, `SECURITY DEFINER`):
   - defesa em profundidade: se um dia a imutabilidade for revista, revalida sob lock (espaço `FOR KEY SHARE` → cartão `FOR UPDATE`) que o novo pai existe, é do mesmo espaço e é `list`;
   - na migration atual, o trigger de imutabilidade ordena antes alfabeticamente e rejeita alterações reais desses campos.
3. **`card_list_items_immutable_columns`**: reutiliza `private.enforce_immutable_columns('id', 'card_id', 'space_id', 'created_at')`.
4. **`card_list_items_set_updated_at`**: reutiliza `private.set_updated_at()` (servidor sobrescreve `updated_at` em todo UPDATE, inclusive reordenação).

Os gatilhos seguem a ordem alfabética: `card_list_items_immutable_columns` → `card_list_items_parent_update_guard` → `card_list_items_set_updated_at`.

### 3.3 RLS, privilégios e owner

- `alter table public.card_list_items enable row level security;` sem `FORCE RLS`.
- Única política: `card_list_items_select_member` para `authenticated`, `USING (private.is_space_member(space_id))`.
- Nenhuma política de INSERT/UPDATE/DELETE; escrita direta revogada:
  - `REVOKE ALL ON TABLE public.card_list_items FROM public, anon, authenticated;`
  - `GRANT SELECT ON TABLE public.card_list_items TO authenticated;`
  - `anon` fica sem qualquer privilégio de tabela.
- `EXECUTE` das funções de trigger revogado de `public, anon, authenticated`.
- Bloco `$function_owner$` alinha o owner das três funções novas ao owner de `card_list_items` (padrão da POC), concede `usage, create` no schema `private` ao owner da tabela e falha explicitamente se houver `FORCE ROW LEVEL SECURITY` nas tabelas envolvidas.
- `notify pgrst, 'reload schema'` ao final.

### 3.4 Tombstones

- O CHECK `sync_tombstones_entity_type_check` já inclui `'card_list_items'`; **não foi recriado nem alterado**.
- O trigger de inserção de item bloqueia recriação de `card_list_items` com tombstone próprio e de filhos de cartão/espaço tombstonados (card/space tombstone cobre descendentes).
- A RPC de reordenação verifica tombstones de cartão/espaço sob lock e rejeita `ENTITY_DELETED`.
- O tombstone de cartão continua sendo suficiente para itens removidos em cascata (teste T19d).
- A escrita do tombstone de item na exclusão isolada via fila PowerSync fica para a Entrega 2 (D4), sem alteração do contrato validado de `cards`.

---

## 4. Contrato e comportamento da RPC `public.reorder_list_items`

Assinatura:

```sql
public.reorder_list_items(
  p_card_id uuid,
  p_ordered_item_ids uuid[],
  p_operation_id uuid
) returns jsonb
```

- `SECURITY DEFINER`, `SET search_path = ''`, owner alinhado ao owner da tabela.
- `EXECUTE` revogado de `public`, `anon` e `authenticated`; concedido apenas a `authenticated`.
- A interface **não chama a RPC diretamente** (D2): a chamada será feita pelo backend de upload na Entrega 2; a exposição a `authenticated` segue o padrão das RPCs da POC e valida ator/autorização internamente.

### 4.1 Fluxo

1. **Identidade:** `actor = auth.uid()` (nunca parâmetro). Sem usuário → `NOT_AUTHENTICATED` (SQLSTATE `42501`).
2. **Validação estrutural:** `p_card_id`, `p_operation_id` ou `p_ordered_item_ids` nulos → `INVALID_REORDER` (`22023`). Elemento nulo no array também `INVALID_REORDER`.
3. **Resolução do espaço:** lê `cards.space_id`; se o cartão já não existe, tenta o localizar pelo tombstone de cartão. Sem espaço resolvível ou ator sem membership vigente → `NOT_MEMBER` (`42501`), rejeição genérica.
4. **Ponto de serialização idempotente:** insere o recibo em `public.mutation_receipts (actor_id, operation_id, result)` com `result='applied'` usando `ON CONFLICT (actor_id, operation_id) DO NOTHING`.
   - Se já existia recibo (reenvio ou corrida perdida): **não reaplica**; revalida membership vigente (revogada → `NOT_MEMBER`, sem detalhes) e devolve resultado mínimo:
     ```json
     {"status":"accepted","operationId":"...","alreadyProcessed":true,"result":"<result do recibo>"}
     ```
   - Rejeições lançam exceção e desfazem o recibo na mesma transação; nunca deixam recibo.
5. **Locks na ordem global:** espaço `FOR KEY SHARE` → cartão `FOR UPDATE` → advisory `pg_advisory_xact_lock(hashtextextended('cards:' || p_card_id::text, 0))`. Se o cartão desapareceu, consulta tombstones e devolve `ENTITY_DELETED` (ou `NOT_MEMBER` genérico se não houver tombstone).
6. **Revalidação sob lock:** membership atual, coerência `card.space_id`, tombstones de cartão/espaço (`ENTITY_DELETED`) e `cards.type = 'list'` (`CARD_TYPE_MISMATCH`, SQLSTATE `P0001`).
7. **Permutação exata:**
   - conta elementos, distintos e itens atuais do cartão; exige igualdade de cardinalidade e ausência de duplicados; qualquer divergência (ausente, extra, duplicado, de outro cartão/espaço) → `INVALID_REORDER`;
   - todos os IDs precisam existir em `card_list_items` com `card_id = p_card_id` e `space_id` resolvido;
   - lista vazia com array vazio é permutação válida e gera recibo/aceite.
8. **Aplicação atômica:** único `UPDATE ... FROM unnest(p_ordered_item_ids) WITH ORDINALITY` grava `position = ord - 1` para todos os itens (0..n-1). A constraint `UNIQUE (card_id, position)` é `DEFERRABLE INITIALLY DEFERRED`, permitindo colisões temporárias no UPDATE; o trigger de `updated_at` grava timestamp do servidor; confere `row_count = n`.
9. **Resposta de aceite inédito:**
   ```json
   {"status":"accepted","operationId":"...","alreadyProcessed":false,"result":"applied"}
   ```
10. **Concorrência:** duas reordenações distintas serializam no `FOR UPDATE` do cartão; a segunda valida contra o conjunto já atualizado e aplica sua ordem completa, então **a última ordem completa processada vence**. Duas chamadas da mesma operação serializam na PK de `mutation_receipts`: uma aplica, a outra devolve `alreadyProcessed: true`.

### 4.2 Códigos estáveis observados

| Situação | SQLSTATE | Mensagem/código |
|---|---|---|
| Sem `auth.uid()` | `42501` | `NOT_AUTHENTICATED` |
| Não membro, cartão desconhecido sem tombstone resolvível | `42501` | `NOT_MEMBER` (genérico) |
| Permutação inválida / parâmetros estruturais inválidos | `22023` | `INVALID_REORDER` |
| Cartão não é `list` | `P0001` | `CARD_TYPE_MISMATCH` |
| Cartão/espaço/item tombstonado | `P0001` | `ENTITY_DELETED` |
| Reenvio da mesma operação autorizada | — | aceite `alreadyProcessed: true` + `result` mínimo |

**Divergência documentada (recomendação):** a especificação §6 lista `OPERATION_ALREADY_PROCESSED` entre os erros estáveis, mas §7.1 define “já processada + ainda autorizada” como sucesso com resultado mínimo anterior (`alreadyProcessed: true`), e o uploader/`mutation_receipts` já implementados seguem esse formato. A RPC adota o contrato de §7.1 (aceite idempotente), sem lançar `OPERATION_ALREADY_PROCESSED`; recomenda-se, na Entrega 2, mapear o resultado no uploader e, em revisão futura da especificação, alinhar a lista de códigos para não sugerir erro onde o contrato é aceite idempotente.

**Contrato de advisory lock para a Entrega 2:** a chave é `hashtextextended('<entity_type>:' || id::text, 0)`. Operações futuras de exclusão de cartão/item (fila/RPCs) devem usar a mesma derivação (`cards:<id>`, `card_list_items:<id>`) e a ordem espaço → cartão → advisory para preservar a serialização anti-ressurreição. Recomenda-se centralizar essa derivação em helper `private` na Entrega 2.

---

## 5. Decisões D2, D3 e D4 formalizadas

### D2 — Reordenação por RPC dedicada

**Aprovada e implementada nesta entrega (SQL local).** A RPC `reorder_list_items` centraliza locks, validação de permutação exata, atualização atômica, `updated_at` do servidor e recibo idempotente. A interface não chama a RPC diretamente; a Entrega 2 fará o uploader traduzir a reordenação local em uma única operação lógica e chamar esta RPC dentro da transação do upload, convertendo rejeições para o contrato permanente 2xx + quarentena.

### D3 — Adiamento de `card_activity`/Entrada

**Aprovada e respeitada.** Nenhuma alteração em `card_activity`, `user_activity_state`, publicação, Sync Streams ou schema local. O comportamento atual de atividade de cartões permanece inalterado. A tabela `card_list_items` **não** foi adicionada à publicação `powersync` nem às streams locais nesta entrega.

### D4 — Exclusão de `card_list_items` via fila com tombstone próprio

**Aprovada e preparada no SQL.** A estrutura de `sync_tombstones` já aceita `card_list_items`; o trigger de inserção bloqueia recriação de item tombstonado; o tombstone de cartão continua cobrindo os filhos; a RPC de reordenação rejeita cartão/espaço tombstonado. A rota de exclusão isolada pela fila PowerSync (DELETE de item + gravação do tombstone próprio na mesma transação lógica, com validação do cartão pai) e a exposição no uploader pertencem à Entrega 2. As RPCs de exclusão definitiva de cartão/esvaziamento de Lixeira/espaço permanecem como na especificação, sem implementação nesta entrega.

---

## 6. Contrato de atomicidade — criação de cartão `list` + itens iniciais

Contrato documentado no cabeçalho da migration e **não implementado como caminho paralelo** nesta entrega:

1. A criação de um cartão `list` com itens iniciais é **uma única operação lógica de upload** (um `operation_id` e um recibo em `mutation_receipts`), não uma sequência de operações independentes nem uma RPC nova de escrita de itens.
2. Na Entrega 2, `upload_crud_transaction` (whitelist ampliada) deverá aceitar, na mesma transação, a entrada do cartão `list` e as entradas dos itens iniciais no mesmo espaço, inserindo o cartão primeiro e depois os itens (o trigger BEFORE INSERT já exige o cartão existente e `type='list'`).
3. A posição inicial de cada item é atribuída pelo servidor sob o lock do cartão: `MAX(position)+1` na ordem das entradas (0..k-1 para um cartão novo), ignorando a `position` provisória do cliente.
4. Qualquer falha em qualquer item (CHECK de texto, pai não-list, espaço divergente, tombstone, etc.) deve abortar a subtransação inteira do uploader: recibo, cartão e **todos** os itens são desfeitos. Nunca pode persistir cartão remoto sem seus itens iniciais.
5. Reenvio da mesma operação após commit encontra o recibo e devolve `alreadyProcessed` sem reaplicar nem criar cartão/item parcial; após rollback, o recibo também foi desfeito e a retentativa reaplica uma única vez.
6. O teste T18a comprova no SQL que cartão + itens na mesma transação recebem posições 0 e 1; T18b comprova que falha em item inicial desfaz cartão e itens. A implementação no endpoint/uploader fica para a Entrega 2.

---

## 7. Testes executados e resultados

### 7.1 Ambiente e reprodutibilidade

- PostgreSQL **16.16** (`postgres:16-alpine`) em container Podman descartável local, `wal_level=logical`, removido ao final.
- Scripts em `tools/validation/fatia-b/`; logs em `tools/validation/fatia-b/logs/`.
- Execuções principais:
  - `bash tools/validation/fatia-b/run_all.sh` → exit `0`;
  - `bash tools/validation/fatia-b/run_existing_regressions.sh` → exit `0`;
  - `npm test` → exit `0`.
- Ordem de aplicação no harness: stub `auth` → migration POC → migration uploader (`20261214210000`) → Fatia A (`20261215120000`) → Fatia B (`20261216120000`), todas com `ON_ERROR_STOP`.

### 7.2 Suíte sequencial própria (`tests_sequential.sql`)

Resultado: **65 asserções PASS**, 0 falhas (log `10_sequential.log`; marcador final `PASSOU: T_FIM` eleva o grep a 66 linhas).

| Requisito obrigatório | Testes | Resultado |
|---|---|---|
| Criação válida, posição ignorada, default `false`, PK sem default | T01a–T01c | PASS |
| Texto vazio, só espaços, >2000 e limite exato 2000 | T02a–T02d | PASS |
| Posição negativa rejeitada pelo CHECK | T03a | PASS |
| FK composta (espaço divergente/inexistente) e cascata | T04a–T04c | PASS |
| Pai obrigatoriamente `type='list'` | T05, T12e | PASS |
| Imutabilidade de `id`, `card_id`, `space_id`, `created_at` | T06a–T06e | PASS |
| `updated_at` do servidor (ignora valor do cliente) | T07 | PASS |
| RLS: membro lê, não membro não lê | T08a–T08d | PASS |
| Escrita direta do cliente negada (INSERT/UPDATE/DELETE) | T09a–T09c | PASS |
| Privilégios mínimos de tabela/função/RLS e owner/SECURITY DEFINER | T10a–T10j | PASS |
| Permutação cíclica com `UNIQUE DEFERRABLE INITIALLY DEFERRED` | T11a–T11b | PASS |
| IDs duplicados, ausentes, extras, de outro cartão, cartão não-list | T12a–T12e | PASS |
| Rejeições não deixam recibo e não alteram posições | T12f–T12i | PASS |
| Reenvio idempotente (`alreadyProcessed=true`, recibo único, replay após mudança do conjunto e após revogação) | T13a–T13f | PASS |
| Lista vazia: permutação vazia e replay | T13g–T13h | PASS |
| Tombstones: CHECK cobre `card_list_items`, tombstone de item, tombstone bloqueia recriação, tombstone de cartão + cascata, reordenação tombstonada sem recibo | T19a–T19f | PASS |
| Compatibilidade/regressão Fatia A (CHECK body/text e `create_space(p_name,p_timezone)`) | T20a–T20b | PASS |
| Atomicidade SQL da criação lista + itens iniciais (sucesso e rollback total em falha) | T18a–T18b | PASS |

### 7.3 Suíte concorrente (`tests_concurrent.sh`, sessões `psql` independentes)

Resultado: **C1–C6 PASS**, nenhum `40P01`/`deadlock detected` nos logs.

| Cenário | Prova | Resultado |
|---|---|---|
| C1 mesma operação concorrente | Duas sessões com mesmo `operation_id`; uma aplica (`alreadyProcessed=false`), a outra retorna `alreadyProcessed=true`; 1 recibo; ordem final correta. | PASS |
| C2 reordenações concorrentes distintas | Sessão 2 inicia durante o sleep da sessão 1 e só obtém resultado após o commit dela; as duas aplicam e a **última ordem completa vence**; 2 recibos. Evidência de timeline em `C2_s1.log`/`C2_s2.log`. | PASS |
| C3 criações concorrentes no mesmo cartão | Duas inserções simultâneas recebem posições 0 e 1 distintas, na ordem de processamento, sem colisão. | PASS |
| C4a inserção × reordenação (inserção vence) | Reordenação com conjunto antigo (3) acorda após o commit da inserção (4 itens) e é rejeitada com `INVALID_REORDER`, sem recibo. | PASS |
| C4b reordenação × inserção (reordenação vence) | Inserção espera o lock do cartão e recebe posição 2 após a reordenação aplicar 0/1. | PASS |
| C5a criação de item × exclusão do cartão | Exclusão espera o lock e apaga cartão + item em cascata, com tombstone do cartão (`0:0:1`). | PASS |
| C5b exclusão do cartão × criação de item | Exclusão vence; criação tardia acorda com `ENTITY_DELETED` e não deixa item (`0:0`). | PASS |
| C6 stress em cartões distintos do mesmo espaço | Reordenações e inserções concorrentes em quatro cartões concluem com sucesso; `KEY SHARE` no espaço compartilhado não serializa cartões distintos. | PASS |
| Ausência de deadlock | Varredura de todos os logs por `40P01`/`deadlock detected` (script + runner): nenhuma ocorrência. | PASS |

### 7.4 Regressões existentes pertinentes

| Suíte existente | Contexto | Resultado |
|---|---|---|
| `supabase/tests/revocation_poc_security.sql` | Aplicadas POC + uploader + Fatia A + Fatia B; 82 asserções de RLS/segurança/autorização/`create_space`. | **82 PASS**, log `30_revocation_security.log` |
| `tools/validation/upload-7_9_7/rpc-scenarios.sql` | Aplicadas todas as migrations; cenários S1–S9 do uploader `cards`: PUT/retry/idempotência, PATCH, rejeição de troca de espaço, não membro, DELETE+tombstone+cascata, bloqueio de ressurreição, tabela fora de escopo. | **S1–S9 OK** (S9 com 2 recibos do ator A), log `31_uploader_rpc_scenarios.log` |
| `npm test` | Suíte TypeScript existente (nenhum arquivo TS alterado). | **299/299** testes em 29 arquivos |

---

## 8. Revisão de segurança

- **Identidade:** `auth.uid()` é a única fonte do ator na RPC; não existe parâmetro de ator. Sem JWT/`sub` → `NOT_AUTHENTICATED`.
- **Autorização:** membership vigente é exigida antes e revalidada depois dos locks; cartão/espaço derivados do banco (ou do tombstone do cartão), nunca de `space_id` enviado pelo cliente. Não membro/desconhecido recebe a mesma rejeição genérica `NOT_MEMBER`; replay após revogação não devolve resultado anterior.
- **Isolamento de leitura:** RLS habilitada; única política SELECT para `authenticated` via `private.is_space_member(space_id)` (`SECURITY DEFINER`, `search_path=''`); `anon` sem privilégio algum; `FORCE RLS` ausente para preservar o padrão de funções `SECURITY DEFINER` da POC.
- **Escrita:** `authenticated` só tem `SELECT` em `card_list_items` (sem INSERT/UPDATE/DELETE/TRUNCATE); nenhuma política de escrita direta; escrita somente pelo backend/RPC e triggers. Funções de trigger sem `EXECUTE` para roles do cliente. `public.reorder_list_items` executável apenas por `authenticated`, `SECURITY DEFINER`, `search_path=''` e owner alinhado. Bloco de alinhamento falha se `FORCE RLS` estiver ligado.
- **Integridade:** FK composta impede item em cartão de outro espaço; trigger exige pai `list` sob lock; imutabilidade de identidade/cartão/espaço/criação; posição do cliente ignorada; `updated_at` sempre do servidor; `UNIQUE DEFERRABLE` permite trocas cíclicas sem aceitar estado final duplicado.
- **Rejeição sem efeito parcial:** validações/transações desfazem recibo e alterações; rejeições não geram recibo; recibo guarda apenas `'applied'` (sem payload protegido).
- **Locks/anti-ressurreição:** ordem global espaço → cartão → advisory; tombstone de espaço/cartão/item verificado sob lock; item tombstonado não é recriado; cartão tombstonado remove filhos por cascata e não aceita reordenação.
- **Segredos/remotos:** nenhuma credencial/segredo manipulado; nenhum recurso remoto acessado; nenhum `service_role` no cliente; nenhuma alteração de publicação/streams.
- **Riscos/pendências residuais:** (a) a RPC é executável por `authenticated` via Data API, embora a interface não a chame diretamente — a autorização interna foi testada; (b) a Entrega 2 deve traduzir exceções da RPC para o contrato permanente 2xx/quarentena do uploader (fallback 5xx bloquearia a fila FIFO); (c) qualquer rotina futura de exclusão de item/cartão deve reutilizar a mesma derivação de advisory lock; (d) publicação/Sync Stream e role de replicação ainda não incluem `card_list_items`.

---

## 9. Compatibilidade com a Fatia A

- A migration da Fatia B foi aplicada localmente **depois** de `20261215120000_cards_completion_timezone.sql`, sem editá-la.
- A FK composta de `card_list_items` usa `cards(id, space_id)` e a `UNIQUE (id, space_id)` pré-existente; `cards`, seus CHECKs (`cards_body_type_check`, estados, cor), índices e `spaces.timezone` permanecem intactos.
- Regressões explícitas: T20a (CHECK `type='text'` exige `body`) e T20b (`create_space(p_name, p_timezone)` gravando fuso `Europe/Lisbon`) passaram; a suíte de segurança da POC com a Fatia A aplicada passou com 82 asserções; os cenários do uploader de `cards` passaram com todas as migrations aplicadas; `npm test` permaneceu 299/299.
- Nenhuma alteração na especificação v1.1.0.

---

## 10. Pendências para a Entrega 2 (não implementadas aqui)

1. **Uploader/`upload_crud_transaction`:** ampliar whitelist para `card_list_items` (INSERT/UPDATE/DELETE), com validação de colunas, `card_id`/`space_id`/`id`/`created_at` imutáveis, pai `list` no mesmo espaço, membership, ignorar `position` do cliente, `updated_at` do servidor e recibo por operação lógica.
2. **Criação atômica lista + itens iniciais:** implementar o contrato da seção 6 dentro da mesma transação/subtransação do upload, sem caminho paralelo; falha em item desfaz cartão+itens+recibo.
3. **Reordenação no uploader:** mapear a operação local de ordem completa para a chamada única de `reorder_list_items`, tratando `alreadyProcessed` e convertendo `INVALID_REORDER`/`CARD_TYPE_MISMATCH`/`ENTITY_DELETED`/`NOT_MEMBER` em rejeição permanente 2xx + quarentena/descarte conforme T1–T4.
4. **Exclusão de item isolado (D4):** DELETE físico + tombstone próprio `card_list_items` na mesma transação da fila, sob locks espaço → cartão → advisory; rejeitar operações de item sobre cartão tombstonado; manter tombstone de cartão cobrindo filhos.
5. **Centralizar derivação do advisory lock** (helper `private`) para reutilização por uploader/RPCs de exclusão.
6. **Publicação e Sync Streams:** adicionar `card_list_items` explicitamente à publicação `powersync` e criar stream própria por `space_id IN (authorized_spaces)`, somente após autorização; conceder SELECT ao role de replicação; verificar que nenhuma tabela fora do escopo seja exposta.
7. **Schema local PowerSync (`src/sync/schema.ts`):** nova tabela com as oito colunas, índices locais `(card_id, position)`, `trackPrevious` para `space_id` e estratégia de migração local sem perda; validar sync/revogação/offline.
8. **Interface e E2E:** CRUD/marcação/reordenação de itens apenas em cartões `list`, feedback de fila/rejeição, acessibilidade, testes de duas contas/revogação/offline.
9. **Uploader/Edge Function:** verificar se o endpoint atual só delega a RPC e se precisa de ajustes mínimos de contrato; não alterar até documentar dependência.
10. **Alinhamento documental futuro:** revisar a menção a `OPERATION_ALREADY_PROCESSED` na spec §6 frente ao aceite idempotente de §7.1; planejar aplicação remota da migration da Fatia B **somente com autorização explícita**.

---

## 11. Confirmações finais

- **Nenhum recurso remoto foi acessado ou alterado:** Supabase `Mural-teste`, projeto `Nós`, `Mural-Produção`, PowerSync Cloud, Edge Functions, publicação PostgreSQL e Sync Streams permanecem intocados.
- **Nenhuma migration foi aplicada remotamente**; a migration `20261216120000_card_list_items.sql` existe apenas localmente.
- **Nenhum commit ou push foi realizado**; nenhuma branch/remoto Git foi alterado.
- **Nenhum segredo foi exposto**; containers locais descartáveis foram removidos ao final (logs locais preservados em `tools/validation/fatia-b/logs/`).
- **A especificação técnica v1.1.0 não foi alterada.**
- **D2, D3 e D4** estão formalizadas neste relatório e aplicadas apenas no escopo SQL local desta entrega; uploader, streams, publicação, schema local e interface permanecem pendentes para a Entrega 2.
