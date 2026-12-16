# Relatório — Encerramento documental da Fatia A e preparação/auditoria da Fatia B (`card_list_items`)

**Data:** 16/12/2026  
**Tarefa:** Tarefa 8.3 — encerramento documental da Fatia A e preparação técnica detalhada da Fatia B.  
**Natureza:** registro documental e auditoria técnica. **Nenhuma implementação da Fatia B foi feita**; nenhuma migration nova foi criada; nenhum SQL remoto foi executado nesta etapa; nenhuma alteração foi feita em Supabase, PowerSync, Sync Streams, uploader, UI, `Nós` ou `Mural-Produção`; nenhum commit/push foi realizado. A especificação `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` v1.1.0 **não foi alterada**.

**Classificações usadas:**

- `[CONFIRMADO]` — estado remoto confirmado após a aplicação autorizada da Fatia A (registrado a partir da conferência pós-aplicação informada; esta etapa documental não acessou remotos).
- `[IMPLEMENTADO]` / `[LOCAL]` — existente no repositório local.
- `[PROPOSTA]` — desenho recomendado para a Fatia B, sujeito à aprovação explícita.
- `[PENDENTE]` — decisão, implementação ou validação ainda não realizada.
- `[BLOQUEIA]` — impede a implementação/aceite da parte correspondente da Fatia B até decisão ou execução explícita.

---

## 1. Resumo executivo

1. **Fatia A encerrada documentalmente.** A migration `20261215120000_cards_completion_timezone.sql` foi aplicada no ambiente autorizado `Mural-teste` (ref `pkqhhrguvmvuszwkyakh`). O estado remoto confirmado mostra as três migrations locais/remotas alinhadas, a RPC `create_space(p_name text, p_timezone text) → uuid`, as oito colunas novas em `cards`, os quatro espaços com `timezone = 'America/Sao_Paulo'` e os oito cartões preservados. `Nós` e `Mural-Produção` não foram tocados. Não há commit/push.
2. **Registros históricos que diziam “migration não aplicada remotamente” estão superados** pelo estado registrado neste relatório e nas atualizações cronológicas de `AGENTS.md`, `docs/STATUS_IMPLEMENTACAO.md` e `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`; o histórico anterior foi preservado sem apagamento. A spec v1.1.0 não foi alterada.
3. **Fatia B (`card_list_items`) auditada tecnicamente e não implementada.** O contrato da spec é suficiente para orientar a implementação, mas há decisões de produto/arquitetura **(D2, D3 e D4)** e itens operacionais que precisam de aprovação explícita antes de qualquer migration/stream/uploader/UI.
4. **Bloqueios identificados:**
   - **D2 (reordenação: RPC dedicada × PATCHes na mesma transação)** — bloqueia o contrato do endpoint/uploader e da interface de reordenação.
   - **D3 (`card_activity` nas streams nesta fatia)** — não bloqueia estritamente `card_list_items` se for mantido o adiamento para a fatia da Entrada, mas precisa de confirmação formal para não gerar retrabalho de stream/publicação.
   - **D4 (exclusão definitiva: DELETE via fila com tombstone × RPCs online)** — bloqueia o desenho do fluxo de exclusão definitiva de itens/cartões e a interface correspondente, pois o uploader atual de `cards` usa fila + tombstone e a spec prevê RPCs `delete_card_permanently`/`empty_trash`.
   - **Decisões operacionais menores** (ver §6) — publicação explícita da tabela, whitelist do endpoint, identidade de recibo por transação e quarentena T1–T4 precisam constar do plano de implementação, mas seguem padrões já adotados para `cards`.
5. **Escopo preservado:** a Fatia B permanece somente como auditoria/plano; nenhuma alteração de código, SQL, infraestrutura ou commit foi realizada.

---

## 2. Encerramento da Fatia A

### 2.1 O que foi aplicado

- Migration versionada: `supabase/migrations/20261215120000_cards_completion_timezone.sql`.
- Conteúdo conforme relatório de implementação: completar `cards` ao contrato §2.6, adicionar `spaces.timezone` (§2.2) e substituir a assinatura de `create_space` por `create_space(p_name text, p_timezone text) → uuid`.
- Evidências locais do artefato:
  - SHA-256: `69979168a6bff63f9331dc73149e7446abf6f1460716da8b245238abd12a8d7e`;
  - tamanho: 9293 bytes;
  - sem `-- pg-delta: transaction=false`;
  - sem `CONCURRENTLY`, `VACUUM`, `ALTER SYSTEM` ou `CLUSTER`.
- Atomicidade: o `supabase db push` (CLI 3.6.0) executa cada arquivo de migration dentro de transação, sem opt-out pelo arquivo; a garantia observada é por arquivo de migration, não necessariamente da fila inteira. Antes da aplicação, `supabase db push --dry-run --remote=pkqhhrguvmvuszwkyakh` listou exclusivamente a migration `20261215120000_cards_completion_timezone.sql`.
- Aplicação: autorizada explicitamente pelo usuário e executada no Supabase `Mural-teste`; nenhum outro ambiente foi acessado.

### 2.2 Evidências pós-aplicação `[CONFIRMADO]`

| Verificação | Resultado confirmado |
|---|---|
| `migration list` local × remoto | Alinhado nas três migrations: `20261211234814_20261211190000_revocation_poc_schema.sql`, `20261214210000_uploader_receipts.sql`, `20261215120000_cards_completion_timezone.sql` |
| RPC `create_space` | Assinatura `create_space(p_name text, p_timezone text) → uuid` ativa |
| Colunas de `cards` | Oito novas colunas conforme §2.6 |
| Espaços existentes | Quatro espaços com `timezone = 'America/Sao_Paulo'` |
| Cartões existentes | Oito cartões preservados |
| Ambientes fora do escopo | `Nós` e `Mural-Produção` não acessados/alterados |
| Git | Nenhum commit/push realizado |

### 2.3 Relação com registros históricos

- `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_A.md` e registros de 15/12/2026 em `AGENTS.md`, `docs/STATUS_IMPLEMENTACAO.md` e `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md` afirmam que a migration **não** havia sido aplicada remotamente. Essas afirmações descreviam o estado **anterior** à autorização/aplicação e foram preservadas como histórico.
- Este relatório e as seções cronológicas adicionadas em 16/12/2026 registram o novo estado. Nenhuma afirmação histórica foi apagada ou reescrita.
- `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` v1.1.0 permanece intocada.

### 2.4 Estado atual do banco/migrations

- Remoto: três migrations aplicadas e alinhadas; Fatia A ativa; demais tabelas do modelo ampliado (incluindo `card_list_items`) **não** existem no remoto.
- Uploader remoto: continua cobrindo apenas a fatia `cards` (mais auxiliares `mutation_receipts`, `sync_tombstones`, `card_activity` mínima) conforme `20261214210000`.
- PowerSync/Sync Streams: continuam restritos às três tabelas da POC (`spaces`, `space_members`, `cards`); publicação explícita restrita a essas três tabelas.
- Nenhuma alteração de schema local foi feita nesta etapa documental.

---

## 3. Auditoria técnica da Fatia B — contrato SQL de `card_list_items`

> **Nota de escopo:** esta seção descreve o contrato-alvo e as decisões de implementação recomendadas. Ela **não** cria migration nem altera o banco; os pontos marcados `[PROPOSTA]` precisam de aprovação antes da implementação.

### 3.1 Tabela, campos, tipos e defaults

Contrato v1.1.0 (§2.7) para `public.card_list_items`:

| Campo | Tipo PG | Nulo | Default | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | — (gerado no cliente) | PK; identidade informada pelo cliente conforme protocolo de operação |
| `card_id` | `uuid` | NÃO | — | FK composta com `space_id` |
| `space_id` | `uuid` | NÃO | — | FK composta; imutável após criação |
| `text` | `text` | NÃO | — | CHECK `btrim(text) <> '' AND char_length(text) <= 2000` (limite textual aprovado) |
| `is_checked` | `boolean` | NÃO | `false` | Estado de marcação |
| `position` | `integer` | NÃO | — (atribuída pelo servidor) | CHECK `position >= 0`; ordem do item no cartão |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |
| `updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

- **PK:** `id uuid PRIMARY KEY` (sem default; cliente gera UUID v4/v7 conforme contrato de identidade já fechado). Recomenda-se manter o padrão de identidade determinística já adotado para `cards`.
- **FK composta:** `(card_id, space_id) REFERENCES cards(id, space_id) ON DELETE CASCADE`, apoiada na `UNIQUE (id, space_id)` de `cards` (`cards_id_space_unique`, já existente na POC). Isso garante que o item pertence ao mesmo espaço do cartão, sem confiar no cliente.
- **Constraint de unicidade de posição:** `UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED` — necessária para permitir permutações completas na mesma transação sem colisões temporárias; a checagem ocorre no commit.
- **Índices:** PK em `id`; índice explícito em `(card_id, position)` para leitura ordenada e validação da permutação; índice em `space_id` recomendado se as queries/streams filtrarem predominantemente por espaço (avaliar custo/benefício e alinhar com o índice de stream).
- **CHECKs:**
  - `text`: `btrim(text) <> ''` e `char_length(text) <= 2000`;
  - `position >= 0`;
  - `is_checked` booleano não nulo.
- **`updated_at`:** deve ser atualizado pelo servidor/trigger a cada alteração aceita (texto, marcação, posição), não confiando no relógio do cliente.

### 3.2 Regras de integridade e tipo do pai

- O pai `cards` precisa ter `type = 'list'`. A integridade declarativa pura via FK não verifica `type`; o contrato prevê validação por trigger/constraint de guarda (ou validação transacional no servidor/uploader). Recomendação:
  - **Trigger de guarda no servidor** (BEFORE INSERT/UPDATE em `card_list_items`) que verifica `cards.type = 'list'` para o `card_id/space_id` informado, ou
  - validação no endpoint transacional combinada com trigger para defesa em profundidade.
  - O uploader deve rejeitar item cujo pai não seja lista, com erro permanente e registro em quarentena/rejeição conforme matriz T1–T4.
- **Imutabilidade de `card_id` e `space_id`:** triggers `enforce_immutable_columns('id','card_id','space_id','created_at')` (padrão já usado em `spaces`/`cards`) para impedir movimentação de item entre cartões/espaços via update malicioso. `space_id` é derivado do cartão no servidor; se o cliente enviar divergente, a operação deve ser rejeitada como inválida.
- **Coerência de `space_id`:** o uploader deve validar que o `space_id` do item é igual ao `space_id` do cartão pai (e que o ator é membro do espaço), rejeitando antes de qualquer escrita.

### 3.3 RLS, privilégios e caminho de escrita

- **Leitura:** RLS habilitada; SELECT permitido apenas a membros do espaço via `private.is_space_member(space_id)` (função `security definer` com `search_path` fixo já usada na POC), expondo somente itens de espaços autorizados.
- **Escrita direta do cliente:** revogada. Sem políticas de INSERT/UPDATE/DELETE para roles do cliente; nenhum privilégio direto de mutação. Toda escrita ocorre via endpoint `upload-crud` (função `SECURITY DEFINER` ou serviço transacional) autenticado por JWT, com validação de espaço, associação e autoria.
- **Privilégios:** conceder apenas SELECT aos roles do cliente (e ao `powersync_role` conforme publicação/stream), revogando `TRUNCATE` e demais privilégios amplos; funções de trigger sem `EXECUTE` para roles do cliente, seguindo padrão da POC.
- **Streams/publicação:** leitura pelo PowerSync deve usar role dedicado com SELECT apenas nas tabelas publicadas explicitamente; a tabela `card_list_items` precisa constar na publicação `powersync` **nominalmente** (nunca `FOR ALL TABLES`).

### 3.4 Locks e concorrência (spec §3.6)

Ordem global anti-deadlock: **(1) espaço → (2) cartão → (3) advisory lock da entidade**.

- Operações em filho de cartão (criar/editar/marcar/desmarcar/excluir item):
  - `SELECT ... FROM spaces WHERE id = :space_id FOR KEY SHARE`;
  - `SELECT ... FROM cards WHERE id = :card_id FOR KEY SHARE`;
  - para exclusão/edição de item com tombstone próprio ou proteção específica, advisory lock `entity_type:<id>` conforme matriz;
  - a linha do item é atualizada/deletada sob a transação após os locks anteriores.
- Operações que alteram o próprio cartão (inclusive reordenação da lista e exclusão definitiva):
  - espaço `FOR KEY SHARE`;
  - cartão `FOR UPDATE` (serializa criação de item, reordenação e exclusão do cartão);
  - advisory lock por entidade quando aplicável.
- **Posição inicial via servidor:** ao criar item, o servidor adquire `FOR UPDATE` (ou `FOR KEY SHARE` compatível com a criação serializada — a spec exige serialização pela linha do cartão) e calcula `COALESCE(MAX(position), -1) + 1` para o cartão. A posição provisória enviada pelo cliente é ignorada; a resposta/recibo deve refletir a posição atribuída para que o cliente reconcilie a réplica local.
- **Reordenação:** sob lock do cartão, o servidor valida que o conjunto de IDs enviado é uma **permutação exata** dos itens existentes do cartão (mesma cardinalidade, sem duplicados, sem IDs ausentes/extras/de outro cartão) e grava a ordem completa. A constraint `UNIQUE DEFERRABLE INITIALLY DEFERRED` permite atualizar posições em uma única transação; colisões temporárias são resolvidas pelo adiamento da checagem. Em concorrência, a última ordem completa processada vence (política aprovada de reordenação).
- **Risco de deadlock:** a ordem global de aquisição deve ser respeitada em todos os caminhos (inclusive cascatas e exclusão de espaço/cartão); reordenação não deve iterar linhas em ordem arbitrária sem o lock do cartão.

### 3.5 Triggers previstos

- `enforce_immutable_columns` em `card_list_items`: `id`, `card_id`, `space_id`, `created_at`.
- Trigger de atualização de `updated_at` (servidor) ou atribuição explícita no servidor; nunca confiar no valor do cliente.
- Trigger de coerência de tipo do pai (`cards.type = 'list'`) ou validação equivalente no servidor, conforme §3.2.
- Triggers de tombstone/fila/recibo permanecem no endpoint de upload (`upload_crud_transaction`), não como triggers de tabela, seguindo a arquitetura atual.
- Nenhum trigger deve depender de `now()` do cliente; `created_at`/`updated_at` do servidor.

### 3.6 Migração e rollback

- Migration versionada única para a Fatia B (nome/data a definir após aprovação), preferencialmente com criação da tabela, constraints, índices, RLS, privilégios, publicação se aplicável em migration separada ou na mesma conforme padrão do projeto.
- Reversibilidade: prever script de reversão lógico (DROP TABLE cascata controlada) e registrar que dados de itens seriam perdidos; não executar em remoto sem aprovação.
- Antes de aplicar: teste em PostgreSQL descartável local com harness existente, incluindo colisões temporárias de `UNIQUE DEFERRABLE`, triggers de imutabilidade, RLS e locks concorrentes.

---

## 4. Auditoria técnica da Fatia B — PowerSync, uploader, reordenação, interface e testes

### 4.1 PowerSync: stream, publicação, schema local e compatibilidade

- **Sync Stream [PROPOSTA]:** stream própria para `card_list_items` (edition 3, sintaxe validada pelo parser oficial), filtrando `space_id IN (SELECT space_id FROM authorized_spaces)` conforme padrão das streams atuais. Não incluir `card_list_items` em stream de `cards` por join implícito; manter stream explícita por tabela.
- **Publicação PostgreSQL:** adicionar `card_list_items` **explicitamente** à publicação `powersync` (nunca `FOR ALL TABLES`/`FOR TABLES IN SCHEMA`), mantendo a verificação de que não há tabelas extras, row filters ou opções de DML indevidas. A publicação atual cobre apenas as três tabelas da POC; a ampliação exige migration/reconfiguração aprovada e teste de não exposição de tabelas fora do escopo.
- **Schema local (`src/sync/schema.ts`):**
  - nova `Table` de `card_list_items` com as oito colunas, tipos TEXT/INTEGER coerentes com SQLite (`id`, `card_id`, `space_id`, `text` TEXT; `is_checked` INTEGER booleano; `position` INTEGER; `created_at`, `updated_at` TEXT);
  - `trackPrevious: ['space_id']` para detectar tentativa de movimentação de item entre espaços e tratar como inválida/rejeitada, sem corromper a réplica;
  - índices locais para consulta por `card_id` + ordenação por `position` (`(card_id, position)`);
  - schema versionado com estratégia de migração local (bump de versão e teste de atualização sem perda de dados locais), verificando compatibilidade com `@powersync/web` 2.7.2 já em uso.
- **Compatibilidade:** a adição da tabela não deve quebrar o schema local atual nem a fila de upload existente; itens só existem após criação de cartão do tipo lista, mas a tabela pode ser sincronizada desde já (vazia até existir item). Validar que a réplica local de usuário sem acesso ao espaço não recebe itens (mesmo filtro por `authorized_spaces`).
- **Revogação:** ao remover participação, os itens do espaço devem ser removidos localmente pela stream/regra de revogação como as demais tabelas; operações pendentes desse espaço seguem a regra de descarte não autorizável já definida para a POC.

### 4.2 Uploader: whitelist, identidade/recibo, validação e tombstone

- **Whitelist específica:** o endpoint atual (`supabase/functions/upload-crud/index.ts` → RPC `upload_crud_transaction`) cobre a fatia `cards` e rejeita genericamente tabelas fora do escopo. Para a Fatia B é necessário ampliar a whitelist de tabelas/operações com `card_list_items`, mantendo rejeição permanente para tabelas não suportadas. Cada operação deve declarar tipo de tabela e operação permitida (`insert`, `update`, `delete`), com validação de colunas permitidas (não aceitar alteração de `id`, `card_id`, `space_id`, `created_at` pelo cliente).
- **Identidade e recibo por transação:** preservar o contrato atual de `mutation_receipts` (identidade determinística por operação/transação), garantindo idempotência: reenvio da mesma transação retorna o recibo já existente sem duplicar efeitos. Para reordenação, o recibo deve registrar a operação de reordenação completa (ou conjunto de PATCHes cobertos pela mesma transação, conforme D2).
- **Validação de espaço:** toda operação de item valida que o ator é membro do espaço derivado do cartão, que `card_id` existe no espaço e tem `type = 'list'`, e que `space_id` enviado coincide com o do cartão/pai; divergências são rejeição permanente (sem retry) e quarentena/registro de diagnóstico.
- **Operações suportadas:**
  - INSERT de item pelo cliente: `id` gerado no cliente; `position` do cliente é provisória e ignorada; servidor atribui `COALESCE(MAX(position), -1) + 1` sob lock do cartão; `is_checked` default `false`; `text` validado.
  - UPDATE/PATCH de `text` e/ou `is_checked`: LWW por campo, preservando alterações de campos diferentes; `updated_at` do servidor; `space_id`/`card_id`/`id` imutáveis.
  - DELETE isolado de item: coberto por tombstone próprio de `card_list_items` (tipo já previsto no CHECK de `sync_tombstones`: `'spaces','cards','card_list_items','labels','comments'`), impedindo ressurreição por operações offline antigas.
  - DELETE de cartão: cascata remove itens; o tombstone do cartão cobre a exclusão dos filhos, conforme análise de tombstones existente (links/eventos cobertos pelo cartão).
- **Tombstones próprios:** inserir tombstone de `card_list_items` em exclusão isolada de item; em exclusão de cartão, o tombstone do cartão é suficiente para impedir recriação dos filhos por operações antigas — o uploader deve rejeitar operações de item cujo cartão tenha tombstone ou não exista mais.
- **Transações multi-tabela em um único espaço:** aceitar transações que contenham várias operações (ex.: marcar item + editar texto, ou reordenar vários itens) desde que todas pertençam ao mesmo espaço e respeitem a ordem de locks; rejeitar transações com operações de espaços diferentes (política já adotada para `cards`/quarentena multi-espaço). Todos os efeitos e recibos devem ser atômicos na mesma transação.
- **Rejeição e quarentena T1–T4:** manter o mecanismo atual `uploadProblems.ts`/uploader:
  - **T1** — rejeição permanente de operação inválida registrada sem bloquear a fila;
  - **T2** — operação inválida isolada em quarentena com diagnóstico, preservando as demais operações válidas;
  - **T3** — transação não preservável para quarentena (conteúdo não serializável) impede descarte silencioso e bloqueia a fila com diagnóstico;
  - **T4** — falha ao persistir quarentena não completa a transação; a fila permanece para nova tentativa.
  - Para `card_list_items`, erros esperados: pai inexistente/não-lista, espaço divergente, posição inválida, permutação inválida, tentativa de alterar campo imutável, item duplicado/tombstone.
- **Dashboard/Edge Function:** o endpoint continua validando JWT internamente (`auth.getUser()`) e chamando a RPC transacional `SECURITY DEFINER`; nenhuma escrita direta do cliente.

### 4.3 Reordenação e observação O1

- **O1 (spec/validação):** criação concorrente de itens deve ser serializada pela linha do cartão; `UNIQUE(card_id, position) DEFERRABLE INITIALLY DEFERRED` cobre colisões temporárias na reordenação, mas a atribuição de `MAX(position)+1` em inserções concorrentes exige lock do cartão (ou serialização equivalente). A entrega de posições iniciais pelo servidor deve ocorrer sob esse lock.
- **Protocolo de reordenação [PROPOSTA, condicionado a D2]:** o cliente envia a ordem completa desejada (lista de IDs); o servidor:
  1. adquire locks na ordem global (espaço `FOR KEY SHARE`, cartão `FOR UPDATE`);
  2. valida que o cartão existe, é `type='list'`, pertence ao espaço autorizado, e que os IDs formam permutação exata dos itens atuais do cartão;
  3. atualiza `position` de todos os itens para a ordem recebida (0..n-1) na mesma transação, com `updated_at` do servidor;
  4. registra recibo/idempotência da operação;
  5. no commit, a constraint deferida valida a unicidade.
- **Concorrência:** se duas reordenações chegam em paralelo, o lock do cartão serializa; a última processada vence e substitui a ordem completa, conforme política aprovada. Edições concorrentes de itens diferentes são preservadas; edições no mesmo item/campo seguem LWW.
- **Colisões temporárias:** durante o UPDATE em lote, a ordem de atualização pode gerar colisões imediatas se a constraint não estivesse deferida; com `DEFERRABLE INITIALLY DEFERRED` a checagem ocorre no commit. Alternativa estável (sem depender só da deferida) é atualizar via tabela temporária/valores negativos em duas fases, mas a spec já exige a constraint deferida; teste obrigatório de permutação cíclica (ex.: posições 0↔1 trocadas) no PostgreSQL descartável.
- **Posição do cliente:** em criação, `position` local é otimista/provisória; após sincronização do recibo/stream, o servidor reconcilia a posição real. Interface não deve assumir que a posição local enviada foi persistida.

### 4.4 Interface

- **CRUD de itens:** criar, editar texto, marcar/desmarcar, excluir item de cartões do tipo lista; tudo pela API pública de escrita do PowerSync, com estados de carregamento/erro e indicador honesto de fila/sync (mesmo padrão da interface de cartões).
- **Marcar/desmarcar:** alternância de `is_checked` refletida localmente de forma otimista e reconciliada pelo upload; preservar LWW por campo.
- **Reordenação:** interface acessível (drag-and-drop ou controles de mover) enviando ordem completa; em falha permanente, feedback claro e restauração da ordem confirmada; em offline, a ordem local entra na fila e é reconciliada.
- **Tempo real:** atualização reativa pela query/watch local do PowerSync quando outro membro cria/edita/reordena/marca item.
- **Offline/sync:** operações disponíveis offline, persistidas localmente e enviadas na reconexão; indicador de pendências e tratamento de rejeição com feedback ao usuário (item rejeitado não deve permanecer silenciosamente como confirmado).
- **Feedback:** distinguir salvo localmente, pendente de sincronização e rejeitado; acessibilidade básica (teclado/foco) na reordenação e marcação.
- **Escopo de tipos:** somente cartões `type='list'` exibem editor de itens; cartões de texto mantêm o comportamento atual. A Fatia B não obriga implementar outras tabelas (links/eventos/comentários/etiquetas).

### 4.5 Estratégia de testes

1. **PostgreSQL descartável local:** migration da tabela, CHECKs de texto/posição, FK composta, restrição de tipo do pai, triggers de imutabilidade/updated_at, RLS (membro lê, não-membro não lê, escrita direta negada), privilégios, `UNIQUE DEFERRABLE` em permutação cíclica, locks concorrentes (criação×criação, criação×reordenação, reordenação×reordenação, exclusão de cartão×criação de item) sem deadlock e com resultado esperado.
2. **Uploader (unidade/integração de lógica):** whitelist de tabelas/colunas, validação de espaço e tipo do pai, identidade/recibo idempotente, tombstone de item e de cartão, transações multi-tabela no mesmo espaço, rejeição de multi-espaço, quarentena T1–T4 (incluindo T3/T4) e reconciliação de posição.
3. **HTTP real (Edge Function):** autenticação JWT obrigatória (401 sem token), rejeição de ator não-membro, criação/edição/marcação/reordenação/exclusão de itens em cartão lista, reenvio idempotente, verificação de recibo/atividade/tombstone no PostgreSQL, rejeição de tabela/cartão inválido.
4. **SDK PowerSync:** schema local com `trackPrevious: ['space_id']`, sync de itens filtrada por espaço, migração de schema local sem perda, detecção de alteração de `space_id`, operação offline enfileirada e reconciliada após reconexão.
5. **E2E com duas contas:** A cria cartão lista e itens; B (membro do espaço compartilhado) vê em tempo real, edita/marca/reordena; espaço privado de A não replica itens a B; revogação remove itens locais do espaço de B; conta não-membro não recebe dados.
6. **Regressão:** suíte existente de cartões/espaços, testes de upload e sincronização da POC, verificação de que a Fatia A (timezone/RPC/colunas) permanece íntegra e que a spec v1.1.0 não foi alterada.

---

## 5. Análise explícita das decisões abertas (D2, D3 e D4 da §10 do plano)

> Nenhuma dessas decisões foi tomada por este relatório. Cada seção apresenta problema, alternativas, consequências, recomendação e se bloqueia a Fatia B.

### D2 — Reordenação: RPC dedicada × PATCHes de posição na mesma transação

**Problema.** A reordenação de itens exige gravar a ordem completa de um cartão lista sob lock do cartão, validando permutação exata e mantendo unicidade de `(card_id, position)` sem colisões temporárias. O plano §10 registra duas formas de contrato no servidor/endpoint:
- **(A)** RPC dedicada `reorder_list_items(p_card_id, p_ordered_item_ids, p_operation_id)` chamada pelo endpoint/uploader; a RPC valida a permutação, adquire os locks e reescreve as posições em uma transação, com recibo idempotente por `p_operation_id`.
- **(B)** PATCHes de `position` para vários itens enviados na mesma transação do endpoint (`upload_crud_transaction`), com validação de permutação completa feita pelo uploader/servidor antes de aplicar.

**Alternativas e consequências.**

| Aspecto | (A) RPC `reorder_list_items` | (B) PATCHes na mesma transação |
|---|---|---|
| Atomicidade | Explícita na RPC; uma chamada = uma unidade | Depende de o endpoint agrupar todos os PATCHes na mesma transação e tratar a operação como conjunto |
| Idempotência | Recibo por `p_operation_id` natural | Precisa de identidade de transação/lote e garantir que o recibo cubra todo o lote; reenvios parciais são risco |
| Validação de permutação | Centralizada na RPC, sob lock do cartão | Precisa de lógica específica no endpoint antes de aplicar; risco de validação parcial se o protocolo permitir PATCHes isolados |
| Contrato da spec | Alinhado ao padrão de RPCs transacionais (`SECURITY DEFINER`) e ao estilo das RPCs aprovadas de exclusão | Usa o caminho genérico de upload já existente para `cards`; exige mudança de contrato do endpoint/lote |
| Fila offline do PowerSync | Exige mapear a operação local para uma chamada RPC no uploader (não é um CRUD de linha trivial); pode gerar operação sintética/lote | Encaixa no modelo de operações CRUD por tabela do uploader; mais natural para a fila offline |
| Locks e colisões | RPC pode adquirir espaço/cartão e usar a constraint deferida | Endpoint precisa garantir os mesmos locks antes dos PATCHes; ordem de locks deve ser idêntica |
| Complexidade | RPC adicional (migration), testes SQL dedicados | Menos objetos SQL, mais lógica no endpoint/uploader e risco de furos de validação |
| Riscos | Divergência entre réplica otimista e resposta da RPC; reconciliação de posições | Aplicação parcial se a transação/lote não for atômica; difícil validar permutação exata sem lock |

**Recomendação.** **(A) RPC dedicada `reorder_list_items(p_card_id, p_ordered_item_ids, p_operation_id)`**, com o uploader traduzindo a reordenação local em uma única operação lógica idempotente. Justificativa: a validação de permutação exata e a reescrita atômica sob lock do cartão são invariantes de servidor; centralizá-las reduz superfície de erro e alinha com o padrão `SECURITY DEFINER`/recibo já aprovado. Se a arquitetura do uploader tornar custoso o mapeamento para RPC, a alternativa (B) só é aceitável com validação de lote atômica, locks idênticos e recibo de lote — não com PATCHes isolados.

**Bloqueia a Fatia B?** **Sim**, para o contrato do endpoint/uploader e da interface de reordenação (e para a migration, se a opção A for escolhida). Pode-se adiar a reordenação e entregar CRUD/marcação primeiro, mas a Fatia B completa só fecha após a decisão.

### D3 — `card_activity` nas streams nesta expansão

**Problema.** A spec prevê `card_activity` como acontecimentos compartilhados e a Entrada depende também de `user_activity_state`. O banco atual tem `card_activity` mínima (sem `comment_id`/`commented` e sem stream), gerada pelo endpoint nas operações de `cards`. A proposta do plano é adiar `card_activity` (e a Entrada) para uma fatia futura dedicada. A decisão é se a Fatia B deve incluir `card_activity` nas streams/publicação/schema local ou manter o adiamento.

**Alternativas e consequências.**

| Aspecto | (A) Adiar `card_activity` (proposta do plano) | (B) Incluir `card_activity` agora |
|---|---|---|
| Escopo da Fatia B | Foco em `card_list_items`; menor superfície de migration/stream/testes | Aumenta escopo com tabela de eventos, RLS por espaço, stream e schema local; exige decidir também `user_activity_state` |
| Retrabalho | A stream/publicação/schema de `card_activity` serão feitos na fatia da Entrada; `card_list_items` não depende deles | Antecipa trabalho de Entrada e pode exigir revisão quando `comment_id`/`commented` e dispensa forem implementados |
| Integridade | Nada muda para itens; atividade continua sendo registrada no servidor apenas para `cards` conforme código atual | Eventos de itens (`created/updated`) precisariam ser gerados e sincronizados; mais testes de dois usuários e paginação/retenção |
| Risco | Menor risco de acoplamento e de decisões prematuras sobre retenção/dispensa | Maior risco de retrabalho e de expor atividade antes de a Entrada estar definida |
| Dependências | Nenhuma para Fatia B | Depende de detalhamento de `user_activity_state`, filtros por usuário e retenção (ainda não implementados) |

**Recomendação.** **(A) Adiar `card_activity` e a Entrada** para a fatia própria, mantendo na Fatia B apenas a geração de atividade já existente para `cards` (sem stream de `card_activity`). Confirmar formalmente que nenhum requisito de aceite da Fatia B depende de leitura de atividade no cliente.

**Bloqueia a Fatia B?** **Não bloqueia estritamente** `card_list_items` se a decisão for manter o adiamento (recomendado). **Bloqueia** apenas se o produto exigir que a Fatia B já exponha a Entrada/atividade sincronizada — nesse caso a decisão precisa ser tomada antes da implementação e amplia o escopo.

### D4 — Exclusão definitiva: DELETE via fila com tombstone × RPCs somente online

**Problema.** O modelo aprovado prevê tombstone para impedir ressurreição por operações offline antigas e também RPCs de exclusão definitiva (`delete_card_permanently`, `empty_trash`, `delete_space`). A fatia `cards` atual usa DELETE pela fila do PowerSync com registro em `sync_tombstones` no endpoint. Para `card_list_items`, é preciso decidir se a exclusão definitiva de item/cartão continua via fila + tombstone (comportamento atual de `cards`, estendido a itens) ou migra para RPCs somente online (sem fila offline).

**Alternativas e consequências.**

| Aspecto | (A) Manter DELETE via fila + tombstone | (B) Migrar exclusão definitiva para RPCs somente online |
|---|---|---|
| Consistência com o existente | Alinha-se ao uploader/`cards` atual e ao mecanismo T1–T4 já validado; item isolado ganha tombstone próprio (`card_list_items` já consta no CHECK de `sync_tombstones`) | Introduz novo caminho de escrita fora da fila; exige interface bloquear exclusão offline e tratar falhas de rede de outra forma |
| Offline | Exclusão funciona offline e é reconciliada na reconexão; tombstone impede ressurreição | Exclusão definitiva exige conexão; offline precisa estado pendente/bloqueio ou fila específica (volta ao problema de tombstone) |
| Idempotência | Recibo por transação já existente | Precisa de `operation_id`/idempotência nas RPCs e novos testes |
| RPCs aprovadas | As RPCs continuam necessárias para `empty_trash`/`delete_space`/regras de servidor; DELETE de item isolado poderia seguir a fila | Centraliza toda exclusão definitiva nas RPCs aprovadas, reduzindo caminhos de exclusão |
| Segurança/validação | Endpoint precisa validar autoria/permissão/espaço/tombstone como já faz para `cards` | RPC `SECURITY DEFINER` valida no banco; menos lógica no endpoint |
| Complexidade/risco | Menor mudança para a Fatia B; risco de divergência futura entre DELETE de cartão e RPCs de lixeira | Maior mudança de contrato/uploader/UI; risco de conflito com operações offline já enfileiradas |

**Recomendação.** Para **itens (`card_list_items`)**, **(A) manter DELETE via fila com tombstone próprio** nesta fatia, coerente com `cards` e com o mecanismo de quarentena já validado; registrar explicitamente que a exclusão definitiva de cartão/espaço continua sujeita às RPCs aprovadas (`delete_card_permanently`, `empty_trash`, `delete_space`) e que uma futura unificação para RPCs somente online deve tratar a fila offline antes de mudar o caminho. Se o produto decidir que nenhuma exclusão definitiva pode ocorrer offline, **(B)** passa a ser obrigatória e deve ser decidida antes da Fatia B, com plano de migração das operações pendentes.

**Bloqueia a Fatia B?** **Sim**, para o desenho do fluxo de exclusão e do uploader/interface: a escolha define se o DELETE de item entra na whitelist da fila (A) ou se a UI/uploader chamam RPC online (B). Sem decisão, a Fatia B pode avançar em CRUD/marcação/reordenação, mas não fechar o critério de exclusão final.

---

## 6. Matriz de implementação da Fatia B

> Cada linha é uma unidade de entrega proposta, com dependências e critérios de aceite. Nada foi implementado nesta tarefa.

| # | Item | Dependências | Critérios de aceite | Estado |
|---|---|---|---|---|
| B1 | Migration `card_list_items` (tabela, tipos/defaults, CHECKs, PK, FK composta, `UNIQUE DEFERRABLE`, índices, triggers de imutabilidade/tipo do pai/`updated_at`) | Aprovação D2/D4 para eventuais objetos de reordenação/exclusão; PostgreSQL descartável | Migration aplica em dupla execução controlada/idempotente conforme padrão; testes SQL locais passam (CHECKs, FK, tipo do pai, deferida em permutação cíclica, triggers) | `[PENDENTE]` |
| B2 | RLS, privilégios e função de leitura/membro | B1 | Membro lê; não-membro não lê; escrita direta negada; privilégios mínimos e `TRUNCATE` revogado; testes de segurança locais + revisão de roles | `[PENDENTE]` |
| B3 | Publicação `powersync` + stream de `card_list_items` | B1/B2; aprovação de alteração de infraestrutura | Tabela publicada explicitamente (sem `FOR ALL TABLES`, sem tabelas extras); stream edition 3 com filtro `authorized_spaces` validada pelo parser oficial; B só recebe itens do espaço compartilhado; revogação remove itens locais | `[PENDENTE]` |
| B4 | Schema local PowerSync (`card_list_items`, `trackPrevious: ['space_id']`, índices, migração de versão) | B3 | Schema local compatível com `@powersync/web` 2.7.2; migração sem perda; alteração de `space_id` detectada; consulta por cartão ordenada por posição | `[PENDENTE]` |
| B5 | Uploader/endpoint: whitelist, validação de espaço/pai `list`, identidade/recibo idempotente, tombstone de item, transações multi-tabela em um espaço, quarentena T1–T4 | B1–B3; aprovação D4 (e D2 se reordenação) | Testes HTTP/SDK: 401 sem JWT; rejeição de não-membro/pai inválido/espaço divergente/campo imutável; reenvio idempotente; tombstone impede ressurreição; T1–T4 preservam fila; multi-espaço rejeitado | `[PENDENTE]` |
| B6 | Reordenação de itens (servidor/endpoint/UI) | B1–B5; aprovação D2 | Permutação exata validada; posição inicial via `MAX(position)+1` sob lock do cartão; `UNIQUE DEFERRABLE` testada em colisões temporárias; concorrência resolve pela última ordem completa; testes de locks sem deadlock | `[PENDENTE]` |
| B7 | Interface de lista (CRUD, marcar/desmarcar, reordenação, tempo real, offline/sync, feedback) | B4–B6 | Operações funcionam pela API pública do PowerSync; item de cartão texto não aparece; tempo real entre duas contas; offline→reconexão sem duplicação; feedback de pendência/rejeição; acessibilidade mínima | `[PENDENTE]` |
| B8 | Estratégia de testes e regressão | B1–B7 | PG descartável, uploader, HTTP, SDK PowerSync, E2E duas contas e regressão da suíte existente/Fatia A aprovados; evidências registradas | `[PENDENTE]` |
| B9 | Validação/aceite final e documentação | B1–B8; decisões D2/D3/D4 formalizadas | Relatório de implementação com evidências; `STATUS`/`CONTEXTO`/`AGENTS` atualizados cronologicamente; nenhum sweep em `Nós`/`Mural-Produção`; sem commit/push sem autorização | `[PENDENTE]` |

**Dependências externas:** qualquer alteração remota (migration, publicação, stream, deploy da Edge Function, schema de produção do PowerSync) exige autorização explícita por etapa, seguindo a regra do projeto; a Fatia B não deve reproduzir o padrão de “aplicação” sem aprovação prévia.

---

## 7. Decisões pendentes de aprovação

1. **D2 — Reordenação:** aprovar RPC `reorder_list_items(p_card_id, p_ordered_item_ids, p_operation_id)` (recomendado) ou PATCHes de posição na mesma transação. **Bloqueia** o contrato de reordenação/uploader/UI.
2. **D3 — `card_activity` nas streams:** confirmar adiamento para a fatia da Entrada (recomendado) ou incluir nesta expansão. **Não bloqueia** `card_list_items` no cenário recomendado; bloqueia se o produto exigir Entrada já na Fatia B.
3. **D4 — Exclusão definitiva:** manter DELETE de item via fila com tombstone próprio (recomendado, coerente com `cards`) ou migrar para RPCs somente online. **Bloqueia** o critério de exclusão/uploader/UI.
4. **Aprovação de alteração remota futura:** autorização específica para aplicar migration da Fatia B, ampliar a publicação `powersync`, implantar stream e atualizar a Edge Function `upload-crud` no `Mural-teste` (e não tocar `Nós`/`Mural-Produção`). Necessária antes de qualquer execução, não antes do planejamento.
5. **Detalhes menores a confirmar no planejamento:** limite de 2000 caracteres já decorre da spec v1.1.0; índice adicional em `space_id`; estratégia de reconciliação da posição provisória do cliente na UI; se o recibo da reordenação (D2-A) será exposto no schema local/recibo de operação. Recomendação: seguir a spec e o padrão de `cards` sem criar novos conceitos.

---

## 8. Conclusão

- **Fatia A:** encerrada documentalmente; migration aplicada e estado remoto confirmado; registros históricos preservados e superados por entradas cronológicas de 16/12/2026; spec v1.1.0 intocada; `Nós`/`Mural-Produção` intocados; sem commit/push.
- **Fatia B:** auditada tecnicamente com contrato SQL, PowerSync, uploader, reordenação/O1, interface, testes, matriz de dependências/critérios de aceite e análise de D2/D3/D4. **Nada foi implementado.** A implementação depende da aprovação formal das decisões da §7 — em especial D2 e D4, que bloqueiam o fechamento da Fatia B, e da autorização explícita para qualquer alteração remota.

**Arquivos documentais atualizados nesta tarefa:** `AGENTS.md`, `docs/STATUS_IMPLEMENTACAO.md`, `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md` (apenas acréscimos cronológicos) e este relatório. Nenhum código, migration, stream, configuração de Supabase/PowerSync ou especificação técnica foi alterado.

