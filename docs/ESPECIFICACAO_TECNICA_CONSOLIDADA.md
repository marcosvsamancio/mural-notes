# Especificação técnica consolidada --- Mural Compartilhado

> **Aviso (26/12/2026):** este é o contrato-alvo e não foi atualizado após 15/12/2026. O código atual se afasta dele em pontos listados em `ESTADO_E_ROTEIRO.md` §4 (link em colunas de `cards`, convites sem token, Lixeira com limpeza automática, entre outros). Em caso de dúvida sobre o que existe, vale o banco e o código.


-   **Status:** contrato-alvo; **parcialmente implementado** (cartões, itens de lista,
    estados, convites; ver `ESTADO_E_ROTEIRO.md` §2–§4)
-   **Versão:** 1.1.0
-   **Data:** 13/12/2026
-   **Escopo:** 14 tabelas conceituais funcionais + 2 tabelas auxiliares
    aprovadas de backend (`mutation_receipts`, `sync_tombstones`),
    integridade, autorização/RLS,
    RPCs, escrita offline/upload, PowerSync Sync Streams e critérios de validação
-   **Implementação:** não aplicada; este documento não autoriza migrações
    nem mudanças de infraestrutura. O banco real contém somente a POC
    (`spaces`, `space_members`, `cards`); o restante é contrato para a
    futura implementação.

> Complementa `ESTADO_E_ROTEIRO.md` (estado e divergências) e
> `REGISTRO_TECNICO.md` (decisões e validações). Em divergência, prevalecem as decisões mais
> recentes aprovadas.

## 1. Princípios e leitura deste contrato

1.  `space_members` é a fonte de autorização por espaço.
2.  PostgreSQL é a autoridade final sobre dados, integridade e permissões.
3.  A identidade vem do JWT validado (`auth.uid()`); nunca confiar em
    `user_id`/`actor_id`/autoria declarados pelo cliente.
4.  RLS + privilégios mínimos protegem o acesso autenticado; Sync Streams
    são fronteira de segurança **independente** para a réplica local.
5.  O endpoint de escrita (upload) valida cada mutação da fila com o JWT
    do usuário; o servidor define timestamps e a ordem efetiva.
6.  Nenhuma referência pode cruzar espaços (FKs compostas com `space_id`).
7.  Revogação no servidor é imediata após commit; a remoção da réplica
    local ocorre após nova sincronização.
8.  Armazenamento local não substitui backup.

**Rótulos usados neste contrato**

-   **[APROVADO]** — decisão de produto/conceitual já registrada.
-   **[REC-V1]** — mecanismo recomendado por este contrato v1.0 para
    implementar o comportamento aprovado; ainda exige implementação e
    teste. Não é decisão de produto nova.
-   **[PENDENTE]** — lacuna que não deve ser preenchida silenciosamente;
    exige decisão/teste antes da migration correspondente.
-   **[POC]** — comportamento já implementado e validado somente no escopo
    mínimo da POC de três tabelas.

**Estado real × contrato.** Implementado hoje: schema/RLS/RPC
`create_space(text)`/publicação/streams da POC (3 tabelas), Auth Supabase
no cliente e leitura download-only com seletor de espaços. Não
implementados: as demais 11 tabelas do contrato, upload/escrita, convites,
RPCs além de `create_space`, streams completas e a Entrada. Nada neste
documento altera essas contagens reais. A análise da Tarefa 7.4
(`docs/REGISTRO_TECNICO.md` (análise de tombstones)) refinou e aprovou nesta
versão o desenho de `sync_tombstones` (Seções 2.16, 3.6, 4 e 5.2), ainda
sem implementação nem validação no upload real do PowerSync.

**Validação experimental (Tarefa 7.2) — resumo referenciado.** Os mecanismos
`[REC-V1]` da v1.0.1 foram exercitados em PostgreSQL **16.16** descartável
local (scripts em `tools/validation/postgres-v1.0.1/`, relatório completo em
`docs/REGISTRO_TECNICO.md`, seção 7.2): **50 casos PASS**, um
FAIL deliberado da ordenação ingênua de etiquetas (O1, demonstrando a
necessidade de serialização), O3 com 5/5 PASS e O2 originalmente
inconclusivo — resolvida por decisão de produto nesta v1.0.2 (Seção 2.12).
Não houve Supabase real, `auth.uid()` real nem PowerSync, e nenhuma
implementação definitiva decorre desse experimento por si só.

### 1.1 Divergências identificadas e reconciliação

| # | Divergência | Reconciliação v1.0 |
|---|---|---|
| D1 | POC: `create_space(place_name text)` gera o `id` no servidor. Proposta anterior: `create_space(p_space_id, p_name, p_timezone)` com id do cliente. | Criação de espaço é **online** [APROVADO]; prevalece o desenho da POC: RPC gera o id. Contrato: `create_space(p_name, p_timezone)` (ver Seção 6). |
| D2 | POC: `spaces` sem `timezone`/`updated_at`; `cards` mínimo sem estado/complementos. | POC é escopo mínimo descartável; v1.0 segue o modelo aprovado (com `timezone`, `updated_at`, estado completo). |
| D3 | Especificação anterior de `cards` sem `archived_at`; `AGENTS.md` exige data de arquivamento. | Prevalece o `AGENTS.md`: `archived_at` incluído. |
| D4 | `space_invites.status`: `AGENTS.md` lista pendente/aceito/expirado; a especificação detalhava também `revoked` (RPC `revoke_space_invite`). | Mantidos os 4 estados da especificação detalhada. |
| D5 | `card_labels` com `id` surrogate (especificação) × chave natural composta. | Mantido o desenho anterior: `id` PK + `UNIQUE(card_id,label_id)` (justificativa na Seção 2.11). |
| D6 | Detalhes da Entrada estavam “pendentes” na Tarefa 6. | A Tarefa 7 mandou detalhar; dispensa/retenções permanecem **[PENDENTE]**; a idempotência foi aprovada na 1.0.2 como `mutation_receipts` (§2.15) e a anti-ressurreição na 1.0.3 como `sync_tombstones` (§2.16) — pendentes apenas a integração/validação reais no upload. |
| D7 | (1.0.1) Proteção do proprietário × exclusão do espaço; FK de `user_activity_state`; `seen_at` anulável; coerência de `archived_at`. | Corrigidos na revisão 1.0.1 (Seções 2.6, 2.13, 2.14, 3.1, 8 e 15). |
| D8 | (1.0.2, pós-7.2) CHECK de estados ingênuo aceitava `previous_state` nulo na Lixeira (lógica trivalente); edição de comentários tratada como possível. | CHECK null-safe adotado (§2.6, achado D-205); comentários imutáveis por decisão de produto (§2.12), sem `updated_at` e sem edição. |
| D9 | (1.0.3, pós-7.4) Ordem recibo×membership do upload vazaria resultado a quem perdeu acesso; lock do espaço em `FOR UPDATE` para toda op serializaria o espaço inteiro; `deleted_at` descrito como instante do commit. | Fluxo com resposta mínima pós-revogação (§7.1); matriz de locks por nível com `FOR KEY SHARE` (§3.6); `deleted_at` = timestamp da transação, visível só no commit (§2.16). |

## 2. Contrato das 14 tabelas

Convenções: `timestamptz` para instantes (servidor, `now()`); `date` só
para eventos de dia inteiro; `text` com `CHECK` para domínios fechados
(equivalente prático a enum, mais simples de evoluir); FKs compostas
`(filho_id, space_id) → pai(id, space_id)` sempre que a tabela filha
repete `space_id`.

### 2.1 `profiles` — dados de exibição dos usuários

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | — | PK; igual a `auth.users.id` |
| `display_name` | `text` | NÃO | — | CHECK `btrim(display_name) <> '' AND char_length(display_name) <= 120` [APROVADO 1.1.0] |
| `avatar_url` | `text` | SIM | `NULL` | URL externa opaca (sem Storage no MVP) |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |
| `updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **FK:** `id → auth.users(id) ON DELETE CASCADE` **[REC-V1]** (perfil é
    extensão da conta; o procedimento de exclusão de conta é **[PENDENTE]**).
-   **Índices:** PK.
-   **Sync:** sim, filtro especial — próprio perfil **ou** perfis que
    compartilham ao menos um espaço autorizado (Seção 8).
-   **Leitura/escrita:** ver matriz na Seção 5. Nenhum campo além dos
    listados; nenhum dado de credencial/sessão.

### 2.2 `spaces` — espaços compartilhados

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | `gen_random_uuid()` | PK; gerado pela RPC de criação **[POC/D1]** |
| `name` | `text` | NÃO | — | CHECK `char_length(btrim(name)) BETWEEN 1 AND 120` **[POC]** |
| `created_by` | `uuid` | NÃO | — | FK `profiles(id)` `ON DELETE RESTRICT`; imutável fora da transferência |
| `timezone` | `text` | NÃO | — | Identificador IANA; CHECK `<> ''`; validação IANA na RPC **[REC-V1]** |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |
| `updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **Invariante do proprietário:** exatamente um `owner` em
    `space_members`, igual a `created_by` (Seção 3.1).
-   **Índices:** PK; `(created_by)`.
-   **Exclusão:** sem DELETE físico direto pelo cliente (privilégio de
    DELETE sobre `spaces` revogado de `authenticated`); exclusão
    definitiva do espaço somente pelo criador via operação backend/RPC
    `SECURITY DEFINER` dedicada **[APROVADO caso de uso; nome/assinatura
    PENDENTE]**, que bloqueia a linha do espaço, verifica
    `created_by = auth.uid()` e apaga a linha de `spaces` — as FKs
    `ON DELETE CASCADE` removem membros (inclusive o proprietário),
    settings, convites, cartões e dependentes na mesma transação.
    A distinção é estrutural, não por variável de sessão: a proteção em
    `space_members` (Seção 3.1) nega a remoção **isolada** da associação
    do proprietário enquanto a linha do espaço existir; na cascata da
    exclusão do espaço o pai já não existe quando a linha do proprietário
    é removida pelo mecanismo de RI, e é só esse caso que o gatilho permite.
-   **Sync:** sim — `id IN (espaços autorizados)`.
-   **Timezone:** mudar o fuso altera só a exibição; instantes
    `timestamptz` já gravados não mudam **[APROVADO]**.

### 2.3 `space_members` — participantes (fonte de autorização)

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `space_id` | `uuid` | NÃO | — | PK (1/2); FK `spaces(id)` `ON DELETE CASCADE` |
| `user_id` | `uuid` | NÃO | — | PK (2/2); FK `profiles(id)` `ON DELETE CASCADE` **[POC]** |
| `role` | `text` | NÃO | `'member'` | CHECK `IN ('owner','member')` |
| `joined_at` | `timestamptz` | NÃO | `now()` | Servidor; imutável |

-   **UNIQUE parcial:** um índice único `(space_id) WHERE role='owner'`
    garante no máximo um proprietário **[REC-V1]**; “pelo menos um” é
    garantido pelas RPCs (criação/transferência) + gatilho de proteção
    contra remoção da linha do criador (Seção 3.1).
-   **Índices:** PK `(space_id,user_id)`; `(user_id)` **[POC]** (listar
    espaços do usuário); único parcial acima.
-   **Atualização:** sem UPDATE direto do cliente — `role` só muda na
    transferência atômica; `space_id`/`user_id`/`joined_at` imutáveis.
-   **Exclusão:** somente via RPC — criador remove outros; membro sai
    voluntariamente; criador não pode sair nem ser removido (Seção 3.1).
-   **Sync:** sim — `space_id IN (autorizados)` (inclui a linha do próprio
    usuário). PK composta exige `id` sintético na stream **[POC]**.

### 2.4 `space_settings` — configurações compartilhadas (1 linha/espaço)

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `space_id` | `uuid` | NÃO | — | PK e FK `spaces(id)` `ON DELETE CASCADE` |
| `trash_retention_days` | `smallint` | NÃO | `30` | CHECK `BETWEEN 1 AND 365` **[APROVADO 1.1.0]** |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |
| `updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   Criada na mesma transação de `create_space` **[APROVADO]**.
-   Qualquer membro pode atualizar configurações compartilhadas
    **[APROVADO]** (Seção 5); reduzir a retenção pode antecipar exclusões
    definitivas — a operação deve avisar/contar afetados antes **[APROVADO
    comportamento; mecanismo de UI PENDENTE]**.
-   **Retenção:** rege a limpeza da Lixeira (Seção 4). **Sync:** sim, por
    espaço.

### 2.5 `space_invites` — convites por e-mail (backend only)

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | `gen_random_uuid()` | PK, gerado no servidor |
| `space_id` | `uuid` | NÃO | — | FK `spaces(id)` `ON DELETE CASCADE` |
| `email` | `text` | NÃO | — | Endereço como informado |
| `normalized_email` | `text` | NÃO | — | Normalizado **no servidor** (ver nota) |
| `token_hash` | `text` | NÃO | — | HMAC-SHA-256 com segredo só no servidor sobre token aleatório de 256 bits **[APROVADO 1.1.0]** (substitui a redação anterior “hash com salt”) |
| `status` | `text` | NÃO | `'pending'` | CHECK `IN ('pending','accepted','revoked','expired')` |
| `created_by` | `uuid` | NÃO | — | FK `profiles(id)` `ON DELETE RESTRICT`; derivado do JWT |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |
| `expires_at` | `timestamptz` | NÃO | — | `created_at + 7 dias`, no servidor **[APROVADO]** |
| `accepted_by` | `uuid` | SIM | `NULL` | FK `profiles(id)`; preenchido só no aceite |
| `accepted_at` | `timestamptz` | SIM | `NULL` | Servidor, só no aceite |

-   **CHECK de coerência [REC-V1]:** `status='accepted'` ⇔
    `accepted_by` e `accepted_at` não nulos; demais status ⇒ ambos nulos.
-   **UNIQUE:** `token_hash`; **no máximo um pendente por
    `(space_id, normalized_email)`** — índice único parcial
    `WHERE status='pending'` **[REC-V1]**. Linha `pending` já vencida pelo
    tempo continua ocupando o índice (predicado não pode usar `now()`);
    o reenvio a reutiliza/renova em vez de inserir outra (Seção 3.2).
-   **Índices:** PK; `(space_id, normalized_email)` parcial acima;
    `(expires_at)` para rotinas de expiração/limpeza.
-   **Protegido no backend:** `token_hash`, segredo do HMAC, e-mail
    normalizado para correspondência, transições de estado e a
    correspondência com a conta autenticada. Token: 32 bytes aleatórios,
    base64url só no fluxo de entrega (serviço de e-mail no servidor),
    nunca persistido nem devolvido como dado comum **[APROVADO]**.
    **Visibilidade [APROVADO 1.1.0]:** membros do espaço enxergam e-mail,
    status, validade e criador dos convites do seu espaço — nunca
    `token_hash` nem token em claro.
-   **Sync/publicação:** **não sincronizar e não publicar** (Seção 8).
-   **Retenção [APROVADO 1.1.0]:** convites em estado terminal (aceito,
    expirado ou revogado) são purgados **30 dias após** o estado terminal,
    por job de backend; a membership criada pelo aceite subsiste sozinha.

> **Manter `email` + `normalized_email` [APROVADO 1.1.0]:** o original
> serve à entrega/auditoria e o normalizado à unicidade/correspondência.

### 2.6 `cards` — dados comuns dos cartões

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | — | PK; gerado pelo cliente (criação offline) |
| `space_id` | `uuid` | NÃO | — | FK `spaces(id)` `ON DELETE CASCADE`; imutável |
| `type` | `text` | NÃO | `'text'` | CHECK `IN ('text','list','link','event')` |
| `title` | `text` | NÃO | `''` | CHECK `char_length(title) <= 200` **[POC]**; fonte única de título |
| `body` | `text` | SIM | `NULL` | Só `type='text'`; `char_length <= 20000` **[APROVADO 1.1.0]** |
| `state` | `text` | NÃO | `'active'` | CHECK `IN ('active','archived','trash')` |
| `previous_state` | `text` | SIM | `NULL` | `'active'`/`'archived'` somente na Lixeira |
| `is_priority` | `boolean` | NÃO | `false` | Prioridade booleana, sem níveis |
| `is_pinned` | `boolean` | NÃO | `false` | Fixação |
| `color` | `text` | SIM | `NULL` | Hex `#RRGGBB` **[APROVADO 1.1.0]**; CHECK de formato no servidor |
| `created_by` | `uuid` | NÃO | — | FK `profiles(id)` `ON DELETE RESTRICT`; imutável, do JWT |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |
| `updated_at` | `timestamptz` | NÃO | `now()` | Servidor; conteúdo/propriedades |
| `last_activity_at` | `timestamptz` | NÃO | `now()` | Servidor; inclui comentários |
| `archived_at` | `timestamptz` | SIM | `NULL` | Preenchido ao arquivar (D3) |
| `trashed_at` | `timestamptz` | SIM | `NULL` | Preenchido ao ir à Lixeira |

-   **UNIQUE `(id, space_id)`:** habilita as FKs compostas das filhas.
-   **CHECKs de coerência estado×datas [REC-V1]** — matriz exaustiva,
    compatível com todas as transições da Seção 4:

    | `state` | `previous_state` | `trashed_at` | `archived_at` |
    |---|---|---|---|
    | `active` | `NULL` | `NULL` | `NULL` |
    | `archived` | `NULL` | `NULL` | `NOT NULL` |
    | `trash` (veio de `active`) | `'active'` | `NOT NULL` | `NULL` |
    | `trash` (veio de `archived`) | `'archived'` | `NOT NULL` | `NOT NULL` |

    Um único CHECK enumera as quatro linhas acima (qualquer outra
    combinação é rejeitada pelo banco, inclusive `previous_state` fora de
    `active`/`archived` ou estado válido com data inconsistente).
    **Formulação null-safe obrigatória (1.0.2, achado D-205 da Tarefa 7.2):**
    em PostgreSQL, um `CHECK` que avalia `NULL` é **aceito** — a tradução
    ingênua com `previous_state = 'active'` aceitava `trash` com
    `previous_state` nulo (comparação com nulo ⇒ `NULL` ⇒ disjunção `NULL`).
    Por isso as comparações sobre colunas anuláveis neste CHECK usam
    `IS NOT DISTINCT FROM` (ou formulação equivalente comprovadamente
    null-safe), de modo que toda combinação fora da matriz resulte
    `FALSE`, nunca `NULL`. A matriz semântica não muda; só a codificação.
    `archived_at` significa “quando foi arquivado”: ao ir de `archived`
    para a Lixeira ele é **conservado**; ao restaurar para `archived`,
    volta a valer como está; só `→ active` o limpa. Separadamente,
    `body IS NOT NULL` ⇔ `type='text'`.
-   **Índices:** `(space_id, state, is_pinned DESC, last_activity_at DESC)`
    (Mural/Prioridades); `(space_id, state, archived_at DESC)` (Arquivo);
    `(space_id, state, trashed_at)` (limpeza da Lixeira).
-   **Exclusão física:** nunca direta pelo cliente (Seção 4). **Sync:** sim,
    por `space_id`. **Ret:** cartões arquivados não expiram; na Lixeira,
    expiram pela retenção do espaço.

### 2.7 `card_list_items` — itens dos cartões Lista

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | — | PK; gerado pelo cliente |
| `card_id` | `uuid` | NÃO | — | FK composta `(card_id,space_id)` |
| `space_id` | `uuid` | NÃO | — | FK composta; mesmo espaço do cartão |
| `text` | `text` | NÃO | — | CHECK `btrim(text) <> '' AND char_length(text) <= 2000` **[APROVADO 1.1.0]** |
| `is_checked` | `boolean` | NÃO | `false` | Marcado continua visível |
| `position` | `integer` | NÃO | — | Ordem persistida; CHECK `>= 0` |
| `created_at`/`updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **FK composta** `(card_id, space_id) → cards(id, space_id)`
    `ON DELETE CASCADE` (exclusão definitiva do cartão remove os itens).
-   **UNIQUE `(card_id, position)` DEFERRABLE INITIALLY DEFERRED**
    **[REC-V1]**: permite reordenar (trocar posições) dentro de uma
    transação sem colisão intermediária. A posição de item novo é
    atribuída **pelo servidor na aplicação da operação**, nunca pela
    posição provisória do cliente (Seção 3.3).
-   **Índices:** PK; `(card_id, position)`.
-   Zero ou mais itens por cartão `list`; pai deve ser `type='list'`
    (Seção 3.2). **Sync:** sim, por `space_id`.

### 2.8 `card_links` — dados dos cartões Link

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `card_id` | `uuid` | NÃO | — | PK; FK composta `(card_id,space_id)` `ON DELETE CASCADE` |
| `space_id` | `uuid` | NÃO | — | Idem; mesmo espaço do cartão |
| `url` | `text` | NÃO | — | CHECK `btrim(url) <> ''`; formato validado na aplicação/servidor |
| `provider` | `text` | SIM | `NULL` | Identificado pela URL; fallback permitido |
| `description` | `text` | SIM | `NULL` | Opcional; `char_length <= 2000` **[APROVADO 1.1.0]** |
| `created_at`/`updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **Sem `title`** (fica só em `cards.title`) **[APROVADO]**. Um registro
    por cartão `link` (PK = `card_id`); exatamente um para todo `link`
    (Seção 3.2). Links de mapas/Drive/PDF continuam `link`. **Sync:** sim,
    por `space_id`.

### 2.9 `card_events` — dados dos cartões Evento

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `card_id` | `uuid` | NÃO | — | PK; FK composta `ON DELETE CASCADE` |
| `space_id` | `uuid` | NÃO | — | Mesmo espaço do cartão |
| `starts_at` | `timestamptz` | SIM | `NULL` | Evento com horário |
| `ends_at` | `timestamptz` | SIM | `NULL` | Término opcional do temporizado |
| `start_date` | `date` | SIM | `NULL` | Dia inteiro (início) |
| `end_date` | `date` | SIM | `NULL` | Dia inteiro (**inclusivo**) |
| `location` | `text` | SIM | `NULL` | Opcional; `char_length <= 2000` **[APROVADO 1.1.0]** |
| `notes` | `text` | SIM | `NULL` | Opcional; `char_length <= 2000` **[APROVADO 1.1.0]** |
| `created_at`/`updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **CHECK exclusivo [APROVADO]:** ou temporizado
    (`starts_at` não nulo, datas nulas, `ends_at IS NULL OR ends_at >= starts_at`),
    ou dia inteiro (`starts_at`/`ends_at` nulos, `start_date`/`end_date`
    não nulos, `end_date >= start_date`). Nunca misturar formatos.
-   Um registro por cartão `event` (Seção 3.2). **Sync:** sim, por
    `space_id`. Integração com Google Calendar é etapa posterior e não
    altera esta estrutura local **[APROVADO]**.

### 2.10 `labels` — etiquetas do espaço

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | — | PK; gerado pelo cliente (offline) **[REC-V1]** |
| `space_id` | `uuid` | NÃO | — | FK `spaces(id)` `ON DELETE CASCADE` |
| `name` | `text` | NÃO | — | CHECK `btrim(name) <> ''` |
| `normalized_name` | `text` | NÃO | — | Calculado **só no servidor** |
| `color` | `text` | SIM | `NULL` | Hex `#RRGGBB` **[APROVADO 1.1.0]** (independente da cor do cartão) |
| `position` | `integer` | NÃO | — | Ordem entre etiquetas do espaço |
| `created_at`/`updated_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **UNIQUE `(space_id, normalized_name)`** e **UNIQUE `(id, space_id)`**
    (para a FK composta de `card_labels`). Normalização ignora caixa e
    acentos, centralizada no servidor; algoritmo exato e equivalência
    cliente×Postgres×SQLite estão **[PENDENTES]** de escolha/teste.
-   **Excluir etiqueta:** remove só as associações (`card_labels` em
    cascata); cartões intactos **[APROVADO]**. **Sync:** sim, por espaço.
-   **Ordenação concorrente [APROVADO 1.0.2/O1]:** toda operação que
    altere `labels.position` no mesmo espaço — inserção, reordenação ou
    qualquer outra — adquire antes o bloqueio da linha do espaço
    (`SELECT … FOR UPDATE` em `spaces`), atribui/valida posições sob
    esse bloqueio e só então escreve. Espaços diferentes não se
    serializam entre si. Base experimental: sem bloqueio, duas inserções
    concorrentes gravaram a mesma posição (FAIL deliberado da Tarefa 7.2);
    com o bloqueio da linha do espaço, posições distintas (PASS).

### 2.11 `card_labels` — vínculo cartão×etiqueta

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | `gen_random_uuid()` | PK surrogate (D5) |
| `card_id` | `uuid` | NÃO | — | FK composta → `cards(id,space_id)` CASCADE |
| `label_id` | `uuid` | NÃO | — | FK composta → `labels(id,space_id)` CASCADE |
| `space_id` | `uuid` | NÃO | — | Mesmo espaço de cartão e etiqueta |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **UNIQUE `(card_id, label_id)`** (idempotência natural do vínculo:
    reinserir é no-op/erro tratável, nunca duplicar). Sem UPDATE: mudar
    associação é remover + criar. Associações atravessam arquivar/Lixeira/
    restaurar intactas **[APROVADO]**. **Sync:** sim, por `space_id`.

### 2.12 `comments` — comentários dos cartões

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | — | PK; gerado pelo cliente (offline) |
| `card_id` | `uuid` | NÃO | — | FK composta → `cards` CASCADE |
| `space_id` | `uuid` | NÃO | — | FK composta; mesmo espaço |
| `author_id` | `uuid` | NÃO | — | FK `profiles(id)` `ON DELETE RESTRICT`; derivado do JWT, imutável |
| `body` | `text` | NÃO | — | CHECK `btrim(body) <> '' AND char_length(body) <= 10000` **[APROVADO 1.1.0]** |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor; ordenação cronológica; imutável |

> **Sem `updated_at` (1.0.2):** removido da definição conceitual — o
> comentário é imutável após a publicação e nunca é editado.

-   **UNIQUE `(id, space_id)`** e **UNIQUE `(id, space_id, card_id,
    author_id)`** — esta última é a chave referenciada pela FK composta
    de `card_activity` (Seção 2.13), que garante de uma só vez mesmo
    cartão, mesmo espaço e autor = ator.
    Sem campos de thread/resposta **[APROVADO]**. Novo comentário atualiza
    `cards.last_activity_at` **sem** alterar `cards.updated_at`
    **[APROVADO]** — efeito colateral na mesma transação do servidor.
-   **Imutabilidade e exclusão [APROVADO 1.0.2 — decisão de produto que
    resolve a observação O2]:** não existe edição de comentários (nenhum
    UPDATE de conteúdo/autoria/cartão/espaço pelo cliente; sem coluna de
    atualização). Somente o autor pode **excluir** o próprio comentário;
    outros participantes não podem, e não há permissão administrativa de
    exclusão de terceiros nesta versão. A exclusão é física e autorizada
    no servidor; **não** atualiza `cards.last_activity_at`, **não** gera
    atividade na Entrada e **não** há recuperação/restauração pela
    interface. Pela FK composta de `card_activity`, a exclusão remove em
    cascata a atividade `commented` correspondente.
-   **Índices:** `(card_id, created_at, id)`; `(space_id, card_id)`.
-   **Sync:** sim, por `space_id` (a exclusão replica como remoção).
    Somente criação por membro e exclusão pelo autor (Seção 5).

### 2.13 `card_activity` — Entrada: acontecimentos compartilhados

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `id` | `uuid` | NÃO | `gen_random_uuid()` | PK; gerado **no servidor** |
| `space_id` | `uuid` | NÃO | — | FK composta com `card_id` |
| `card_id` | `uuid` | NÃO | — | FK composta `(card_id,space_id) → cards` |
| `actor_id` | `uuid` | NÃO | — | FK `profiles(id)` `ON DELETE RESTRICT` **[REC-V1]**; autor da ação |
| `activity_type` | `text` | NÃO | — | CHECK `IN ('created','updated','commented')` |
| `comment_id` | `uuid` | SIM | `NULL` | FK composta `(comment_id, space_id, card_id, actor_id) → comments(id, space_id, card_id, author_id)`; ver CHECK |
| `created_at` | `timestamptz` | NÃO | `now()` | Servidor; ordem do histórico |

-   **CHECK tipo×comentário [REC-V1]:**
    `activity_type='commented'` ⇔ `comment_id IS NOT NULL`;
    `created`/`updated` ⇒ `comment_id IS NULL`.
-   **Integridade do comentário referenciado [REC-V1, declarativa]:**
    a FK composta `(comment_id, space_id, card_id, actor_id) →
    comments(id, space_id, card_id, author_id) ON DELETE CASCADE`
    garante no banco — sem depender do cliente — que um `commented` só
    referencia comentário do **mesmo cartão** (`card_id`), do **mesmo
    espaço** (`space_id`, já reforçado pela FK para `cards`) e **cujo
    autor é o `actor_id`** da atividade. Como `comment_id` é anulável,
    vale o `MATCH SIMPLE` padrão: com `comment_id` nulo (`created`/
    `updated`, imposto pelo CHECK) a FK é vacuamente satisfeita; com
    `comment_id` não nulo, todos os componentes da tupla são não-nulos
    (`space_id`/`card_id`/`actor_id` são `NOT NULL`) e a FK é checada
    integralmente. Nenhum gatilho é necessário para esta garantia; a
    criação continua exclusiva do servidor na mesma transação.
-   **UNIQUE `(id, space_id)`** — referenciada pela FK composta de
    `user_activity_state` (Seção 2.14); a PK `id` já é única, a forma
    composta reforça o isolamento entre espaços.
-   **Índices:** `(space_id, created_at DESC, id DESC)` — paginação da
    Entrada por keyset; `(card_id, created_at)`; `(space_id, actor_id,
    created_at)` (filtro “outros participantes”).
-   **Criação:** somente no servidor, na **mesma transação** da operação
    que originou o acontecimento (criar/editar cartão; comentar) —
    cliente sem INSERT/UPDATE/DELETE **[APROVADO]**. Comentários não
    podem ser editados; somente a **criação** gera atividade `commented`.
-   **Exclusão [APROVADO 1.0.2]:** `ON DELETE CASCADE` a partir de
    `cards` (exclusão definitiva do cartão) e de `comments`: excluir um
    comentário (só o autor, Seção 2.12) remove a atividade `commented`
    correspondente, sem gerar atividade nova e sem alterar
    `cards.last_activity_at`. Sair do espaço não apaga atividades
    (conserva o histórico para quem permanece). **Retenção [APROVADO
    1.1.0]:** atividades são retidas enquanto o cartão/espaço existir, sem
    purga temporal; saem apenas pelas cascatas definitivas já aprovadas.
-   **Unicidade operacional [APROVADO]:** uma operação lógica aceita de
    edição de cartão gera **no máximo uma** atividade `updated`,
    independentemente de quantos campos mudar (título, etiquetas, itens
    etc. na mesma operação processada); criar gera uma `created`;
    comentar gera uma `commented` (e nunca um `updated` extra pela
    atualização de `last_activity_at`).
-   **Duplicidade:** reprocessamento não pode duplicar **[APROVADO]**;
    sem campo de correlação nos campos conceituais aprovados, a garantia
    depende da idempotência da operação no upload (Seção 7): a verificação
    “operação já processada?” e a criação da atividade ocorrem na **mesma
    transação** — se o commit ocorreu e a resposta se perdeu (timeout), a
    retentativa encontra a operação processada, devolve o resultado
    anterior e **não** reinsere atividade; se houve rollback, nada foi
    gravado e a retentativa cria a atividade uma única vez. O mecanismo
    está **aprovado** como `mutation_receipts` (Seção 2.15), validado no
    protótipo descartável da Tarefa 7.2 e ainda não integrado ao upload.
-   **Sync:** sim **[REC-V1]**, por `space_id IN (autorizados)` — histórico
    compartilhado entregue a todos os membros; a Entrada filtra
    `actor_id <> auth.uid()` na leitura. **Paginação:** keyset
    `(created_at DESC, id DESC)` com `LIMIT`, nunca `OFFSET` profundo
    nem marcação em lote ao abrir a tela.

### 2.14 `user_activity_state` — Entrada: acompanhamento individual

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `user_id` | `uuid` | NÃO | — | PK (1/2); FK `profiles(id)` `ON DELETE CASCADE` |
| `activity_id` | `uuid` | NÃO | — | PK (2/2); FK composta com `space_id` (abaixo) |
| `space_id` | `uuid` | NÃO | — | FK composta `(activity_id, space_id) → card_activity(id, space_id)` `ON DELETE CASCADE`; igual ao espaço da atividade |
| `seen_at` | `timestamptz` | NÃO | `now()` | Servidor; momento da (primeira) visualização |
| `dismissed_at` | `timestamptz` | SIM | `NULL` | **[OPCIONAL RESERVADO]** — ver abaixo |

-   **PK `(user_id, activity_id)`** — no máximo um estado por
    usuário×atividade; inserção repetida é idempotente (upsert/conflito
    tratado) e **não** sobrescreve o primeiro `seen_at` **[REC-V1]**.
-   **Ausência de registro = não visualizado.** Linha é criada **somente**
    ao visualizar (individual, por atividade) **[APROVADO]**; abrir a
    Entrada não marca nada em lote.
-   **`seen_at NOT NULL` (1.0.1):** como a linha só nasce da visualização,
    todo registro existente corresponde a uma visualização com instante —
    não há caso concreto para nulo; o valor vem do servidor (`now()`),
    nunca do relógio do dispositivo. Se a dispensa vier a ser aprovada e
    permitir dispensar sem visualizar, esta nulabilidade deve ser revista
    nessa decisão.
-   **FK e `space_id` — alternativa recomendada (1.0.1) [REC-V1]:**
    incluído `space_id` com FK composta
    `(activity_id, space_id) → card_activity(id, space_id)`
    (exige `UNIQUE(id, space_id)` em `card_activity`, Seção 2.13).
    Comparação com a alternativa de FK simples `activity_id →
    card_activity(id)` sem `space_id`: (i) *integridade* — a composta
    garante declarativamente que o estado pertence ao mesmo espaço da
    atividade (um `space_id` divergente é rejeitado pela FK); a simples
    depende de junção/validação em RLS/upload para a mesma garantia;
    (ii) *RLS* — com `space_id`, o predicado é direto
    (`user_id = auth.uid() AND is_space_member(space_id)`, sem JOIN em
    `card_activity`); sem ele, toda política precisa juntar a atividade;
    (iii) *Sync Streams* — com `space_id`, o filtro é o mesmo padrão das
    demais filhas (`user_id = auth.user_id() AND space_id IN
    (autorizados)`); sem ele, a stream precisa de JOIN/subconsulta sobre
    `card_activity`. Custo da alternativa escolhida: coluna denormalizada
    adicional — funcionalmente determinada pela atividade e travada pela
    FK composta — seguindo o padrão das demais tabelas filhas do modelo.
    `space_id` é imutável e preenchido a partir da atividade pelo
    servidor/upload validado, nunca como afirmação livre do cliente.
-   **`dismissed_at` — comportamento adiado [APROVADO 1.1.0]:** não
    haverá dispensa de atividades no MVP. A coluna permanece reservada e
    anulável, sem UI/regra vigente; incluí-la na primeira migration é a
    opção de evolução sem nova migração, mas nenhum comportamento está
    aprovado. Se a dispensa for aprovada no futuro, continuará conceito
    distinto de visualização — e a nulabilidade de `seen_at` será revista
    nessa decisão se dispensar sem visualizar for permitido.
-   **Índices:** PK `(user_id, activity_id)`; `(activity_id)` (limpeza em
    cascata).
-   **Sync:** sim **[REC-V1]**, filtro **por usuário e espaço**:
    `user_id = auth.user_id() AND space_id IN (autorizados)` — nenhum
    estado de outro usuário é entregue (Seção 8). É isso que mantém
    “lido” consistente entre os dispositivos do mesmo usuário.
-   **Escrita:** só o próprio usuário (`user_id = auth.uid()`), só para
    atividades de espaços dos quais participa
    (`is_space_member(space_id)`, com o `space_id` travado pela FK
    composta); atividades do próprio ator não geram novidade nem exigem
    visualização (a Entrada as exclui; endurecer com
    `actor_id <> auth.uid()` via JOIN/gatilho é **[REC-V1]**).
-   **Proteção de `seen_at` [APROVADO 1.0.2/O3]:** o cliente não pode
    atualizar `seen_at` livremente. A combinação aprovada é: (i) clientes
    sem privilégio de coluna sobre `seen_at` no INSERT (a omissão usa o
    `DEFAULT now()` do servidor; fornecer valor é negado); (ii) nenhum
    UPDATE direto do cliente sobre a tabela/`seen_at`; (iii) RLS
    (`user_id = auth.uid()` e membership no `space_id`); (iv) marcação
    somente pela operação server-side validada (upsert insert-only,
    primeira visualização vence). Validado no protótipo O3 (5/5); nenhum
    mecanismo isolado basta.

### 2.15 `mutation_receipts` — auxiliar aprovada de idempotência (backend only)

Tabela auxiliar **aprovada** (1.0.2) a partir do protótipo validado na
Tarefa 7.2 (grupo F), **fora das 14 tabelas funcionais/conceituais** e das
13 sincronizadas. Exclusiva do backend: sem acesso do cliente, **não
publicada e não sincronizada** pelo PowerSync.

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `actor_id` | `uuid` | NÃO | — | PK (1/2); ator da operação (do JWT) |
| `operation_id` | `uuid` | NÃO | — | PK (2/2); identificador da operação lógica |
| `result` | `text` | NÃO | — | Resultado devolvível à retentativa |
| `processed_at` | `timestamptz` | NÃO | `now()` | Servidor |

-   **PK `(actor_id, operation_id)`** — uma operação lógica por ator é
    processada no máximo uma vez; a inserção concorrente da mesma
    operação serializa na PK e a segunda sessão lê o resultado anterior
    (observado no protótipo F5).
-   **Atomicidade obrigatória:** recibo + mutação de domínio + atividade
    correspondente (`card_activity`, quando aplicável) na **mesma
    transação**. Retentativa após timeout pós-commit encontra o recibo e
    devolve o resultado anterior sem reaplicar efeitos nem duplicar
    atividade; rollback anterior ao commit apaga o recibo junto e a
    retentativa reaplica uma única vez — os dois casos são distinguíveis
    exatamente pela presença do recibo commitado.
-   **Semântica separada por problema:** `mutation_receipts` deduplica
    **operações**; ela **não** impede ressurreição de entidades excluídas
    — papel da auxiliar **aprovada** `sync_tombstones` (§2.16, Seção 4).
    Um mecanismo não dispensa o outro; suas retenções são independentes.
-   **Estado:** mecanismo aprovado e validado em PostgreSQL descartável;
    **não** integrado ao upload do PowerSync nem criado em banco real.
-   **`result` e retenção [APROVADO 1.1.0]:** `result` guarda apenas o
    código mínimo de desfecho devolvível à retentativa (sem payload
    protegido — §7.1); retenção **indefinida inicial**, independente da
    dos tombstones (mesma lógica: sem prova de quitação de dispositivos,
    purgar reabre duplicidade). Permanecem **[PENDENTES]** até o
    experimento de integração: eventual `operation_type` (ausente no
    protótipo — não inventar sem decisão) e FK de `actor_id` para
    `profiles` (o protótipo não a tinha).

### 2.16 `sync_tombstones` — auxiliar aprovada anti-ressurreição (backend only)

Tabela auxiliar **aprovada** (1.0.3), desenhada na análise da Tarefa 7.4
(`docs/REGISTRO_TECNICO.md` (análise de tombstones)) e refinada nesta versão.
Fora das 14 tabelas funcionais e das 13 sincronizadas; **não publicada e
não sincronizada**. Marca, por entidade definitivamente excluída, a
proibição de recriação por operações distintas (§4) — problema distinto
da deduplicação de operações resolvida por `mutation_receipts` (§2.15).

| Campo | Tipo PG | Nulo | Padrão | Regra |
|---|---|---|---|---|
| `entity_type` | `text` | NÃO | — | PK (1/2); CHECK `IN ('spaces','cards','card_list_items','labels','comments')` |
| `entity_id` | `uuid` | NÃO | — | PK (2/2); id excluído (cliente ou servidor) |
| `space_id` | `uuid` | NÃO | — | Escopo; para `entity_type='spaces'`, igual a `entity_id`. Sem FK |
| `deleted_at` | `timestamptz` | NÃO | `now()` | Timestamp **da transação** de exclusão no servidor (ver nota) |
| `operation_id` | `uuid` | SIM | `NULL` | Correlação/auditoria com a operação de exclusão; **não** participa da proteção |

-   **PK `(entity_type, entity_id)`**; índice secundário `(space_id,
    entity_type)` — necessário às rotinas por espaço (auditoria da
    exclusão de um espaço e futuras revisões de retenção) sem varredura;
    o caminho quente (checagem no upload) usa a PK. Índice por
    `deleted_at` **não** se justifica agora: não há purga por idade.
-   **Nenhuma FK** (nem para `spaces`/pais): uma FK apagaria ou bloquearia
    a marca justamente na exclusão que ela registra. A integridade vem da
    escrita transacional do endpoint (§§3.6/7.1), não de FK.
-   **Sem `deleted_by`** (minimização de dados pessoais): quem excluiu não
    é necessário à proteção. `operation_id` é opcional e apenas correlaciona
    a marca à operação/recibo de exclusão para diagnóstico; nulo em
    limpeza automática. A proteção depende só de
    `(entity_type, entity_id, space_id)`.
-   **`deleted_at` com precisão (ren refinamento 7.5):** `now()` é o
    timestamp **do início da transação**, constante dentro dela — não o
    instante do commit. Formulação contratual: *"timestamp gerado pelo
    servidor durante a transação de exclusão, associado a uma exclusão que
    só se torna visível com o commit"*. `clock_timestamp()` daria a hora
    real de cada chamada, mas nenhum benefício para a proteção (que
    depende da existência atômica da marca após o commit, não de precisão
    subtransacional ou de ordenação por esse relógio) — padrão `now()`
    mantido sem alteração.
-   **Escopo de tipos:** só os cinco acima têm marca própria; os demais
    são cobertos por ancestralidade/FKs/autorização (Seções 3.6/4).
    Exclusão de espaço grava **somente** a marca do espaço.
-   **Retenção indefinida [APROVADO]:** proibido purgar por idade
    (inclusive 30/90 dias) até existir mecanismo comprovado de que nenhum
    dispositivo pode enviar operações anteriores à exclusão (confirmação
    confiável por dispositivo ou bound de offline imposto/validado).
    Política **independente** da retenção de `mutation_receipts`.
-   **Acesso:** nenhum grant a cliente/`anon`/`authenticated`; só o papel
    do endpoint/servidor lê e escreve. Fora da publicação `powersync`.

## 3. Integridade entre tabelas

### 3.1 Espaços: criador × proprietário × membros

-   `create_space` cria, numa só transação, `spaces` + linha `owner` em
    `space_members` + `space_settings` **[POC/APROVADO]**.
-   `UNIQUE (space_id) WHERE role='owner'` impede dois proprietários;
    as RPCs de criação/transferência garantem “exatamente um”, sempre sob
    bloqueio da linha do espaço (`SELECT … FOR UPDATE`) para serializar
    transferências/remoções concorrentes **[REC-V1]**.
-   Coerência `created_by = owner`: nenhum UPDATE direto em
    `spaces.created_by`, `space_members.role` (privilégios revogados);
    transferência (`transfer_space_ownership`) atualiza os dois na mesma
    transação, de forma atômica **[APROVADO]**.
-   O criador/proprietário não pode ser removido nem sair: política de
    DELETE nega + gatilho de proteção (modelo já usado na POC, inclusive
    na cascata de exclusão do espaço) **[POC/REC-V1]**. Qualquer outro
    membro pode sair; só o criador remove outros **[APROVADO]**.
-   **Mecanismo recomendado (1.0.1) para distinguir remoção isolada de
    exclusão do espaço, sem variável de sessão manipulável pelo cliente:**
    o gatilho `BEFORE DELETE` em `space_members` concede a remoção da
    linha do criador **somente** quando a linha pai em `spaces` já não
    existe na mesma transação (`NOT EXISTS` na tabela pai) — exatamente o
    estado em que a cascata de FK a remove após o DELETE da linha do
    espaço; enquanto o espaço existir, qualquer DELETE isolado (inclusive
    tentado pelo próprio criador ou por papel privilegiado da aplicação)
    é negado. A exclusão legítima exige ainda a operação dedicada acima
    (bloqueio + `created_by = auth.uid()` + DELETE da linha pai; nome
    **[PENDENTE]**). Fica expressamente **rejeitado** como mecanismo
    qualquer flag de sessão/GUC que o cliente possa ligar para simular a
    cascata (a POC usava marcação em transação disparada pelo próprio
    DELETE do pai; v1.0.1 a substitui pela existência do pai).
    **Testes necessários:** (1) DELETE isolado da associação do criador
    negado para criador, membros e papéis da aplicação; (2) exclusão do
    espaço pelo criador apaga tudo em cascata; (3) não-criador não exclui
    o espaço; (4) transferência × exclusão concorrentes serializam pelo
    bloqueio da linha do espaço, sem ficar sem proprietário; (5) saída/
    remoção concorrente com a exclusão não deixa órfãos; (6) rollback da
    exclusão restaura integralmente o espaço.

### 3.2 Cartões × tabelas filhas (coerência de tipo)

FKs comuns não garantem “existe exatamente um complemento do tipo certo”
(CHECKs só veem a própria linha). Estratégia do contrato **[REC-V1]**:

1.  **FKs compostas** `(card_id, space_id)` garantem mesmo espaço.
2.  **Gatilhos BEFORE INSERT/UPDATE nas filhas** validam, sob bloqueio da
    linha do cartão, que `cards.type` é o esperado (`list`/`link`/`event`).
3.  **Gatilhos de restrição DEFERRABLE INITIALLY DEFERRED** (após a
    transação) verificam que todo cartão `link` tem exatamente um
    `card_links`, todo `event` exatamente um `card_events` (a PK `card_id`
    já impede duplicar), e que nenhum complemento existe para tipo diverso.
    `list` admite zero itens — nada a exigir além do guarda do item 2.
4.  **Mudança de tipo** é operação transacional única (RPC/validação no
    upload): bloqueia o cartão, remove o complemento antigo, cria o novo
    e atualiza `cards.type` — nunca três escritas independentes do cliente.
5.  Criação offline insere cartão + complemento na **mesma transação da
    fila**, validada no servidor; o deferimento permite a ordem dentro
    da transação sem aceitar estado final incoerente.

### 3.3 Listas: posição e reordenação

-   **Atribuição de posição em inserções concorrentes [REC-V1]:** toda
    escrita de itens serializa-se **pela linha do cartão** — o endpoint/
    RPC faz `SELECT … FOR UPDATE` no `cards` do cartão antes de inserir
    itens ou reordenar (o mesmo bloqueio usado nas guardas de tipo).
    Sob esse bloqueio, item novo recebe `position =
    COALESCE(MAX(position), -1) + 1` dos itens atuais do cartão; a
    posição enviada pelo cliente é apenas provisória (exibição otimista
    offline) e é **ignorada/recalculada** pelo servidor. Consequências
    explícitas: duas inserções concorrentes recebem posições distintas
    na ordem em que o servidor as processar (a ordem relativa final de
    itens criados offline simultaneamente é a ordem de processamento,
    não a do relógio/dispositivo); e uma reordenação posterior enxerga o
    conjunto já com os itens aceitos antes dela — o conjunto validado é
    sempre o do instante da aplicação, sob o mesmo bloqueio, o que torna
    inserção e reordenação mutuamente serializáveis sem colisão no
    UNIQUE deferido.
-   Reordenação é operação atômica da lista completa
    (`reorder_list_items`): o servidor, sob bloqueio do cartão, exige que
    o conjunto recebido seja exatamente o conjunto de itens existentes —
    sem duplicados, ausentes ou ids de outro cartão/espaço — e grava a
    nova ordem inteira **[APROVADO]**. Concorrente: vale a última ordem
    completa aceita/processada **[APROVADO]**.

### 3.4 Relógios e timestamps

Todos os timestamps de negócio são do servidor (`now()`); o relógio do
dispositivo serve só para exibição otimista local **[APROVADO]**.
`updated_at` ≠ `last_activity_at` (Seção 2.6/2.12).

### 3.5 Etiquetas: serialização de posições (O1)

Toda escrita que altere `labels.position` num espaço — inserção,
reordenação ou qualquer operação de ordem — adquire primeiro o bloqueio
da linha do **espaço** (`SELECT … FOR UPDATE` em `spaces`) e só então
lê/atribui/valida posições, em analogia à serialização pelo cartão nas
listas (Seção 3.3) **[APROVADO 1.0.2]**. Espaços diferentes usam linhas
diferentes e não se serializam. Evidência: Tarefa 7.2/O1 — sem o bloqueio
duas inserções concorrentes gravaram a mesma posição; com ele, posições
distintas.

### 3.6 Protocolo de locks: ordem global e matriz por operação (1.0.3)

Refinamento da Tarefa 7.5 sobre a análise 7.4: travar a linha do espaço
com `FOR UPDATE` em toda operação serializaria **todo o espaço** sem
necessidade. O protocolo aprovado usa a força mínima por nível, sempre
na mesma ordem global de aquisição — **(1) linha do espaço → (2) linha
do cartão → (3) advisory lock transacional da entidade-alvo** — de modo
que nenhum caminho inverte a ordem (sem ciclos ⇒ sem deadlock por
inversão) e operações independentes avançam em paralelo.

**Matriz final:**

| Operação | (1) Espaço | (2) Cartão | (3) Advisory por entidade |
|---|---|---|---|
| Mutação comum do espaço (settings, label isolada etc.) | `FOR KEY SHARE` | — | Da entidade-alvo, se houver tombstone próprio aplicável (§2.16) |
| Operação sobre filho de cartão (item/comentário/vínculo/link-evento) | `FOR KEY SHARE` | `FOR KEY SHARE` | Da entidade-alvo (item/comentário/label), se aplicável |
| Criação de cartão | `FOR KEY SHARE` | (inexistente ainda) | `cards:<id>` — **antes** da checagem de tombstone |
| Alteração do próprio cartão (incl. reordenação, Seção 3.3) | `FOR KEY SHARE` | `FOR UPDATE` | Da entidade, quando o tipo tem tombstone próprio |
| Exclusão definitiva de cartão | `FOR KEY SHARE` | `FOR UPDATE` | `cards:<id>` |
| Exclusão do espaço | **`FOR UPDATE`** | — (cascata) | `spaces:<id>` |
| Exclusão de item/label/comentário isolado | `FOR KEY SHARE` | `FOR KEY SHARE` (se filho de cartão) | Da entidade excluída |
| Marcações de visualização (`user_activity_state`) | `FOR KEY SHARE` | `FOR KEY SHARE` via atividade/cartão, quando aplicável | — (sem tombstone próprio) |

**Por que fecha as corridas (compatibilidade PostgreSQL):**

- `FOR KEY SHARE` **conflita com `FOR UPDATE`/UPDATE/DELETE** da mesma
  linha do espaço, mas é **compatível consigo mesmo** e com
  `FOR NO KEY UPDATE`. Logo: mutações comuns do mesmo espaço compartilham
  o nível 1 em paralelo; a exclusão do espaço (`FOR UPDATE` + DELETE do
  pai) **espera** qualquer transação com `KEY SHARE` vivo (inclusive o
  lock implícito das FKs de inserção — `REFERENCES` toma `FOR KEY SHARE`
  na linha referenciada) e, simetricamente, quem pede `KEY SHARE` depois
  que a exclusão travou a linha só prossegue após o commit dela, quando
  já enxerga a ausência do pai **e** o tombstone do espaço.
- No cartão, `FOR KEY SHARE` (filhos) × `FOR UPDATE` (alterar/excluir o
  próprio cartão, reordenar) serializa exatamente quem precisa: filhos
  entre si seguem paralelos; qualquer um deles × exclusão do cartão
  serializa — ou commita antes (e é apagado em cascata pela exclusão que
  o sucede) ou espera e encontra a marca do cartão.
- Entidade **ainda inexistente** (criação): não há linha para travar —
  vale o advisory lock transacional `pg_advisory_xact_lock` sobre
  `hash(entity_type, entity_id)`, adquirido **antes** de consultar o
  tombstone. Criador e removedor disputam a mesma chave: quem chega
  segundo só prossegue após o commit do primeiro e então decide com a
  marca já visível (ou com o registro já criado). É o mesmo princípio
  que serializou o recibo no protótipo F5 da Tarefa 7.2.
- **Ordem global única** (espaço → cartão → advisory; vários advisorys,
  se um dia houver, por `(entity_type, entity_id)` crescente) elimina
  inversão de ordem; os locks implícitos de FK (`KEY SHARE` no pai)
  respeitam a mesma hierarquia pai→filho e não introduzem ciclo.
- **Alternativa rejeitada por ora — `SERIALIZABLE` com retry:** também
  fecharia a corrida (conflito de predicado leitura-tombstone ×
  escrita-marca ⇒ aborto de uma transação), mas impõe laço de retry a
  todo o upload, aborta transações inocentes sob contenção e interage
  mal com a semântica de fila do PowerSync (erro de serialização não é
  rejeição permanente nem erro transitório de rede). Advisory locks em
  `READ COMMITTED` (padrão) são determinísticos e locais à operação.
  **Locks nunca são “consulta prévia”**: a checagem de tombstone só vale
  **depois** de adquiridos os locks do nível aplicável.

**Interleavings (exemplos):**

1. *Criar cartão × excluir espaço:* criador toma `KEY SHARE` no espaço →
   removedor ( `FOR UPDATE`) espera → criador commita → removedor apaga
   espaço+cartão em cascata. Inverso: removedor trava primeiro → criador
   espera, acorda sem pai e com tombstone do espaço ⇒ `ENTITY_DELETED`.
2. *Criar item × excluir cartão:* inserção toma `KEY SHARE` no cartão;
   exclusão (`FOR UPDATE` no cartão) espera, commita depois apagando o
   item junto. Inverso: exclusão primeiro ⇒ inserção acorda, encontra o
   tombstone do cartão (ancestral) e rejeita.
3. *Criar entidade × tombstone do mesmo id:* ambos disputam o advisory;
   o segundo decide com o estado já commitado do primeiro. Sem advisory,
   os dois passariam na consulta e o segundo ressuscitaria o registro.

## 4. Estado, Lixeira e exclusão definitiva

**Máquina de estados [APROVADO + REC-V1 nos efeitos]:**

| Transição | Efeito |
|---|---|
| `active → archived` | `archived_at = now()` |
| `active → trash` | `previous_state='active'`, `trashed_at=now()` |
| `archived → trash` | `previous_state='archived'`, `trashed_at=now()` (`archived_at` conservado) |
| `trash → previous_state` | Restaura estado anterior; limpa `trashed_at`/`previous_state`; ao voltar a `active`, limpa `archived_at` |
| `archived → active` | Limpa `archived_at` |

-   Transições são validadas pelo servidor contra o estado atual (sem
    LWW cego) **[APROVADO]**. Edição/restauração implícita de cartão já na
    Lixeira é **rejeitada**, nunca restaura silenciosamente **[APROVADO]**.
    **Cartão `archived` comporta-se como ativo** para conteúdo e
    comentários **[APROVADO 1.1.0]** (só sai de Mural/Prioridades);
    **Lixeira rejeita toda mutação exceto restaurar** — inclusive novos
    comentários e edições de conteúdo/itens.
-   **Retenção:** `trashed_at + space_settings.trash_retention_days`
    (padrão 30, configurável) delimita a limpeza automática pelo backend,
    idempotente **[APROVADO]**; arquivados nunca expiram por essa regra.
-   **Exclusão definitiva** (manual individual, esvaziamento em massa ou
    expiração): remove cartão, itens, complemento, vínculos, comentários
    e — por cascata **[REC-V1]** — atividades/estados da Entrada. Não
    dispara nenhuma ação no Google Calendar (esvaziar/limpeza em massa) e
    não exclui externamente em silêncio; a pergunta sobre excluir também o
    evento externo vale **somente** para a exclusão manual individual de
    um Evento **[APROVADO]**.
-   **Anti-ressurreição — análise em duas partes distintas:**
    (a) *deduplicação de operações* — **aprovada** como
    `mutation_receipts` (Seção 2.15): resolve reenvio/timeout da **mesma**
    operação, mas **não** impede que uma operação antiga **distinta**
    recrie uma entidade excluída;
    (b) *proteção contra ressurreição* — **`sync_tombstones` aprovada**
    (1.0.3; desenho na Seção 2.16, locks na Seção 3.6): marca mínima por
    entidade excluída dos cinco tipos do escopo, consultada em toda
    operação do upload **depois** dos locks aplicáveis, fora das Sync
    Streams/publicação. Retenção **indefinida** — proibido purgar por
    idade (30/90 dias inclusos) até existir mecanismo comprovado de
    quitação de dispositivos ou bound de offline imposto/validado.
    Recibos (a) e tombstones (b) têm retenções independentes; (a) não
    resolve (b) e vice-versa. Integração/validação real no PowerSync
    segue devida.

## 5. Autorização: RLS, privilégios e RPCs

Leitura da matriz: “Membro” = linha em `space_members` para o espaço, com
identidade de `auth.uid()`. “Upload” = escrita via fila do PowerSync
validada no endpoint, nunca `service_role` no cliente.

| Tabela | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `profiles` | Próprio ou quem compartilha espaço | Backend/fluxo de conta (nunca id arbitrário) | Só o próprio, só campos de exibição | Nenhum (direto) |
| `spaces` | Membros | Só `create_space` | Membros: só `name`/`timezone` | Nenhum direto; exclusão definitiva só criador via operação dedicada |
| `space_members` | Membros do espaço | Só RPCs (criação/convite) | Nenhum direto (transferência por RPC) | Só RPC: criador remove outros; membro sai (exceto criador) |
| `space_settings` | Membros | Só com o espaço (`create_space`) | Membros | Só em cascata com o espaço |
| `space_invites` | **Via RPC aos membros** (e-mail/status/validade/criador; nunca `token_hash`) | RPC/backend | RPC/backend | RPC/backend |
| `cards` | Membros | Membros via upload (`created_by=uid`) | Membros via upload; transições validadas; colunas protegidas negadas | **Nenhum direto** (Lixeira = UPDATE de estado; definitiva = Seção 4) |
| `card_list_items` | Membros | Membros via upload; pai `list` do mesmo espaço | Membros via upload | Membros via upload |
| `card_links` | Membros | Membros via upload; pai `link` | Membros via upload | Via cartão (tipo/tempo de vida do pai) |
| `card_events` | Membros | Membros via upload; pai `event` | Membros via upload | Via cartão |
| `labels` | Membros | Membros (`normalized_name` do servidor) | Membros (renomear recalcula normalizado) | Membros (só apaga associações) |
| `card_labels` | Membros | Membros, mesmo espaço | Nenhum (remover+criar) | Membros, mesmo espaço |
| `comments` | Membros | Membros, `author_id=uid` | **Nenhum (imutável)** | **Somente o autor**; sem efeito em `last_activity_at`/Entrada |
| `card_activity` | Membros | **Nenhum do cliente** (servidor, mesma transação) | Nenhum | Nenhum (cascata/backend) |
| `user_activity_state` | **Somente o próprio** | Só o próprio, atividade de espaço seu; upsert validado pelo servidor, **sem fornecer `seen_at`** (default do servidor) | **Nenhum UPDATE direto do cliente** (nem `seen_at`); só a operação server-side insert-only (e `dismissed_at` se a dispensa for aprovada) | Nenhum direto **[REC-V1]** |
| `mutation_receipts` (auxiliar) | **Nenhum do cliente** | Servidor (upload), na transação da operação | Nenhum | Nenhum (retenção/limpeza de backend **[PENDENTE]**) |
| `sync_tombstones` (auxiliar) | **Nenhum do cliente** | Servidor: insert na exclusão definitiva, na mesma transação | Nenhum | Nenhum; purga por idade proibida (§2.16) |

**Campos imutáveis/protegidos** (revogar privilégio de coluna + gatilhos):
`spaces.id/created_by/created_at`; `space_members.space_id/user_id/
joined_at/role` (fora da transferência); `space_settings.space_id/
created_at`; `space_invites.token_hash/status/accepted_*` (fora das RPCs);
`cards.id/space_id/created_by/created_at`; `comments.*` (imutável —
nenhum UPDATE concede-se ao cliente); `card_activity.*` (tudo);
`user_activity_state.user_id/activity_id/space_id/seen_at`;
`mutation_receipts.*` (tudo, fora do cliente). Timestamps são sempre do servidor.

**Quando usar cada mecanismo:** RLS para o predicado por linha
(`USING`/`WITH CHECK`); privilégios de tabela/coluna para negar operações
inteiras (ex.: sem INSERT em `card_activity`); gatilhos para imutabilidade,
timestamps, guardas de tipo e coerência estado×datas; RPCs
`SECURITY DEFINER` somente para operações atômicas multi-tabela
(criar espaço, convites, membresia, transferência, reordenação, exclusões).
RLS **não** substitui CHECK/FK nem validação de domínio.

**Funções `SECURITY DEFINER`:** helpers em schema privado não exposto pela
Data API; `SET search_path = ''` com objetos totalmente qualificados;
`auth.uid()` lido dentro da função, nunca como parâmetro do cliente;
nenhum SQL dinâmico a partir de entrada; dono = dono das tabelas (ou role
com `BYPASSRLS` dedicado) para evitar recursão de RLS nas consultas de
autorização — o que é incompatível com `FORCE RLS` **[POC]**; `EXECUTE`
só para `authenticated` nas RPCs/helpers necessários, revogado de
`public`/`anon`, e **sem** `EXECUTE` para funções de gatilho; privilégios
mínimos nas tabelas tocadas.

## 6. Contratos de RPC

Identidade sempre de `auth.uid()`; validação e gravação na mesma transação;
`FOR UPDATE` onde há concorrência (espaço, cartão em reordenação/tipo).

| RPC | Parâmetros (contrato) | Regra |
|---|---|---|
| `create_space` | `p_name text`, `p_timezone text DEFAULT NULL` | Autenticado; cria espaço + `owner` + settings (retenção 30) atomicamente; `created_by=uid`. **Timezone:** se informado, precisa ser IANA válido — validado **no servidor** (contra o registro de fusos do PostgreSQL) e rejeitado se inválido; se omitido/nulo, o servidor resolve **nesta ordem**: (1) fuso preferido server-side do criador, quando esse mecanismo existir **[hoje PENDENTE: nenhuma fonte server-side está definida]**; (2) fuso padrão de implantação configurado **no servidor** (nunca inferido do cliente; o valor concreto é configuração do ambiente, **[PENDENTE]** de definição). Se nenhuma fonte resolver, a RPC **rejeita** a criação em vez de gravar nulo ou adivinhar — `spaces.timezone` é `NOT NULL`. O cliente pode *sugerir* um fuso (ex.: o do seu dispositivo), mas a sugestão só vale após a validação server-side; inferência do cliente jamais é a única garantia **[POC ampliada/D1/D7]** |
| `create_space_invite` | `p_space_id uuid`, `p_email text` | Membro; normaliza e-mail no servidor; validade 7 dias; gera token (hash gravado), entrega fora do banco; um pendente por espaço+e-mail |
| `resend_space_invite` | `p_invite_id uuid` | Reutiliza o pendente, novo token/hash (o antigo deixa de valer), renova 7 dias |
| `accept_space_invite` | `p_token text` | Autenticado; valida hash, validade e e-mail da conta; cria membership `member` atomicamente; repetição idempotente |
| `revoke_space_invite` | `p_invite_id uuid` | Membro; revoga pendente |
| `remove_space_member` | `p_space_id uuid`, `p_user_id uuid` | Só o criador; nunca a si mesmo nem o criador; sob bloqueio do espaço |
| `leave_space` | `p_space_id uuid` | Membro não-criador sai por conta própria |
| `transfer_space_ownership` | `p_space_id uuid`, `p_new_owner_id uuid` | Só o criador atual; novo dono já é membro; troca `role` + `created_by` atomicamente |
| `reorder_list_items` | `p_card_id uuid`, `p_ordered_item_ids uuid[]`, `p_operation_id uuid` | Valida conjunto exato e aplica a ordem completa atomicamente; idempotente por operação |
| `delete_card_permanently` | `p_card_id uuid`, `p_also_delete_calendar_event boolean DEFAULT false` | **Aprovada 1.1.0.** Só membro (ator de `auth.uid()`); grava tombstone do cartão + DELETE físico atômicos (§§2.16/7.1); o parâmetro de calendário só terá efeito após a integração com Google Calendar |
| `empty_trash` | `p_space_id uuid` | **Aprovada 1.1.0.** Esvazia a Lixeira do espaço: um tombstone por cartão + DELETEs na mesma operação; **não** exclui eventos externos |
| `delete_space` | `p_space_id uuid` | **Aprovada 1.1.0.** Só o criador (`created_by = auth.uid()`); um único tombstone do espaço + DELETE em cascata (§§2.2/3.1) |

Comentários (sem RPC dedicada: criação/exclusão pela fila validada):
`author_id = auth.uid()`; **imutáveis** após a publicação — nenhuma
operação de edição existe; exclusão somente pelo autor, física no
servidor, sem gerar atividade e sem alterar `cards.last_activity_at`,
removendo em cascata a atividade `commented` (Seção 2.12). A criação
atualiza `last_activity_at`, não `updated_at`, e gera `commented` na
mesma transação — sempre com o recibo de idempotência da operação (§2.15).

Exclusão definitiva de cartão/esvaziamento de Lixeira/exclusão de espaço:
operações backend/RPC **online** com assinaturas **aprovadas na 1.1.0**
(tabela acima); o comportamento está na Seção 4 e os tombstones, na §2.16. Erros estáveis: `NOT_AUTHENTICATED`, `NOT_MEMBER`, `NOT_OWNER`,
`OWNER_CANNOT_LEAVE`, `INVALID_INVITE`, `INVITE_EXPIRED`, `EMAIL_MISMATCH`,
`CARD_TYPE_MISMATCH`, `INVALID_CARD_STATE`, `INVALID_REORDER`,
`ENTITY_DELETED`, `OPERATION_ALREADY_PROCESSED`.

## 7. Endpoint de escrita (upload) do PowerSync

Fluxo: fila local → endpoint valida JWT → transação única por lote
(validações = RLS/FK/CHECK/gatilhos + regras de domínio) → commit → fila
concluída; replicação devolve o resultado. Nunca confiar em
`space_id`/autoria/timestamps do payload; nunca `service_role` no cliente.

| Operação | Caminho |
|---|---|
| Cartões, itens, links, eventos, etiquetas, vínculos, comentários | Fila com validação (pai/tipo/espaço/autoria) |
| Transições de estado | Fila interpretada como transição de domínio validada |
| `card_activity` | **Gerada no servidor, na mesma transação** da criação/edição/comentário aceita — nunca como mutação do cliente |
| `user_activity_state.seen_at` | Fila do próprio usuário; upsert validado pelo servidor (espaço seu; cliente não fornece `seen_at`; primeira visualização vence) |
| `mutation_receipts` | Inserção **no servidor, na mesma transação** da operação aceita (ver §2.15); retentativa encontra o recibo e devolve o resultado anterior |
| Espaços, settings de criação, convites, membresia, transferência | RPC online |
| Reordenação | Operação atômica validada |
| Exclusão definitiva | RPC/backend online (Seção 4) |

### 7.1 Fluxo transacional de cada operação (incl. recibos após revogação)

Ordem obrigatória dentro de **uma** transação no endpoint:

1. **Identidade:** validar o JWT (assinatura, issuer, expiração,
   audience); `actor = sub`. Falha aqui é erro de autenticação, não de domínio.
2. **Consulta interna ao recibo** por `(actor, operation_id)` — apenas
   existência/situação, **nada é devolvido ainda**. A idempotência não pode
   vazar conteúdo: resultado só sai depois do passo 3.
3. **Autorização atual revalidada:** membership vigente do ator no espaço
   da operação (resolvido no servidor a partir da operação e das âncoras,
   nunca confiando em `space_id` declarado sem checagem).
4. **Locks** na ordem global da Seção 3.6 (espaço → cartão → advisory).
5. **Tombstones** (próprio + ancestrais), já sob os locks.
6. **Validações de domínio/integridade** (FKs, tipo, transições, conjuntos).
7. **Aplicar** a mutação e criar atividades; **inserir o recibo**
   (operações aceitas); commit; só então responder.

**Desfechos:**

| Caso | Conduta | Resposta |
|---|---|---|
| Inédita + autorizada | Aplica (§§4–7), grava recibo + atividade | Sucesso (2xx) |
| Já processada + ainda autorizada | Não reaplica | Resultado anterior **mínimo**: código de desfecho já conhecido do chamador, sem payload protegido (§2.15) |
| Já processada + membership revogada | Não reaplica, **não devolve o resultado detalhado** | Rejeição permanente genérica indistinguível de “não autorizado”: mesmo formato/código externo do caso seguinte, sem revelar entidade/espaço/resultado anterior |
| Inédita + removido/nunca membro | Nada aplica; **sem recibo** (rejeições não são recibadas — uma retentativa após reingresso é reavaliada) | Mesma rejeição genérica |
| Espaço excluído (recibo ou não) | Tombstone do espaço/membership ausente barra nos passos 3–5 | Mesma rejeição genérica externamente; internamente `ENTITY_DELETED` |

Toda rejeição permanente de domínio (tombstone, autorização, validação)
segue o contrato oficial do PowerSync: **2xx com o motivo + `complete()`**
no uploader — a fila prossegue e o SDK reverte o local ao sincronizar.
Exceção/5xx jamais para rejeição permanente (bloquearia a fila FIFO).
Dead-letter no servidor **aprovada** como diagnóstico (sem UI no MVP); ela não substitui o tratamento da rejeição no cliente. **Exclusão
definitiva** (manual, em massa, expiração ou espaço): autorizar → locks
na mesma ordem → inserir tombstone(s) → DELETE físico (cascata) →
recibo da operação de exclusão, se veio da fila → commit atômico; **uma**
marca para o espaço inteiro (§2.16).

### 7.2 Implementação de referência do upload (Tarefa 7.9.8)

- **Runtime:** Supabase Edge Function (TypeScript/Deno) dedicada
  (`upload-crud`): valida o JWT do Supabase Auth, deriva `actor` **somente**
  do `sub` validado e delega a aplicação à rotina transacional PostgreSQL
  `public.upload_crud_transaction` (executável apenas por `service_role`),
  que aplica todas as entradas, efeitos e o recibo numa única transação.
- **Identidade (Alternativa A):** o cliente envia `operationId`,
  `powersyncClientId` e `crudClientIds`; o servidor recalcula o UUID v8 da
  derivação v1 (§2.15/7.9.2: domínio versionado, SHA-256, bits de versão/
  variante) com `actor = sub` e compara — divergência é rejeição permanente
  genérica, sem recibo. `userId` declarado pelo cliente nunca é autoridade.
- **Concorrência do recibo:** o recibo é inserido primeiro
  (`ON CONFLICT DO NOTHING`) como ponto de serialização; a perdedora
  recupera o resultado mínimo anterior já revalidada a autorização, ou
  aplica se a vencedora rollbackou (validado experimentalmente em PG16 real,
  Tarefa 7.9.7/7.9.8). Rejeições permanentes **não** geram recibo.
- **Classificação HTTP:** definitivos (aceita, já-processada, rejeição
  permanente genérica) respondem **2xx com corpo de desfecho**; JWT inválido
  responde **401**; transitório responde **5xx**. O cliente só chama
  `complete()` após validar o desfecho — e, para rejeição permanente, após
  persistir o registro local completo (abaixo).

### 7.3 Quarentena local e recorder de rejeições (Tarefas 7.9.7–7.9.8)

- **Quarentena é da transação inteira** (unidade do `complete()`), em tabela
  `localOnly` do schema local — nunca sincronizada. Camadas: **T1** registro
  com `operation_id` (dedupe por ele); **T2** identidade não derivável, cópia
  integral com dedupe por SHA-256 do conteúdo extraído (serializador próprio
  campo a campo — o `JSON.stringify` global do processo é alterado pelo SDK
  e não deve ser usado ingenuamente); **T3** transação não obtível/não
  preservável (ex.: leitura lançando): **nunca** `complete()`, apenas
  diagnóstico — a fila permanece bloqueada; **T4** falha ao persistir a
  quarentena: nunca `complete()`, nova tentativa depois. Em T1/T2 a cópia é
  relida e conferida **antes** do `complete()`.
- **Recorder de rejeições permanentes:** grava, antes de permitir
  `complete()`, conteúdo integral preservável da transação, código/motivo,
  entidade/espaço relacionados e timestamp, em tabela `localOnly` irmã —
  é o que permite reprocessar dependentes depois que a operação causadora
  (em quarentena) for reprocessada. Falha do recorder ⇒ transitório, sem
  `complete()`.
- **Reprocessamento/descarte:** sempre explícitos pelo usuário (com
  confirmação no descarte); nunca automáticos; operações estruturalmente
  inválidas por desenho (troca de `space_id`, multi-espaço) não são
  reprocessadas como válidas. Dependentes não são bloqueados em cascata:
  enviados normalmente, são rejeitados pelo servidor com registro (sem
  estado inconsistente no servidor) e vinculados por entidade na UI.

### 7.4 Tabelas fora do uploader CRUD

`profiles` fica fora da fila do PowerSync (fluxo de conta, linha própria na
matriz da Seção 5); `space_members` somente por RPC/operações de domínio;
`space_settings` por RPC no MVP (criação já é RPC). A primeira fatia do
endpoint aplica somente `cards`; tabelas fora de escopo enfileiradas recebem
rejeição permanente genérica registrada. `mutation_receipts` e
`sync_tombstones` permanecem fora da publicação PowerSync (§§2.15–2.16).

## 8. Sync Streams (download)

Fonte única: espaços autorizados derivados de `space_members` para
`auth.user_id()` (edition 3) **[POC]**. O replicador pode ter
`BYPASSRLS` — por isso cada stream filtra por si só. Publicação explícita
somente das tabelas sincronizadas (nunca `FOR ALL TABLES`); a POC publicou
3 — a expansão é futura e auditada por tabela.

**Contagem do desenho proposto (1.0.3): 13 tabelas sincronizadas** —
**11 filtradas diretamente por espaço** (`spaces`, `space_members`,
`space_settings`, `cards`, `card_list_items`, `card_links`,
`card_events`, `labels`, `card_labels`, `comments`, `card_activity`),
**1 com filtro especial** (`profiles`: próprio ou compartilhando espaço)
e **1 filtrada por usuário e espaço** (`user_activity_state`).
`space_invites` é a única das 14 **fora** da sincronização (e da
publicação); a auxiliar aprovada `mutation_receipts` também fica fora
(backend-only, sem publicação), sem alterar o total de **13 sincronizadas
no desenho**. As contagens reais hoje permanecem 3 (POC).

| Tabela | Sincroniza? | Filtro |
|---|---|---|
| `profiles` | Sim | `id = auth.user_id()` **ou** compartilha espaço autorizado |
| `spaces` | Sim | `id IN (autorizados)` |
| `space_members` | Sim | `space_id IN (autorizados)` |
| `space_settings` | Sim | `space_id IN (autorizados)` |
| `space_invites` | **Não** | Backend-only; fora da publicação |
| `cards` | Sim | `space_id IN (autorizados)` |
| `card_list_items` | Sim | `space_id IN (autorizados)` (herda pelo `space_id` repetido) |
| `card_links` | Sim | idem |
| `card_events` | Sim | idem |
| `labels` | Sim | idem |
| `card_labels` | Sim | idem |
| `comments` | Sim | idem |
| `card_activity` | Sim **[REC-V1]** | `space_id IN (autorizados)` (histórico compartilhado) |
| `user_activity_state` | Sim **[REC-V1]** | `user_id = auth.user_id()` **e** `space_id IN (autorizados)` (direto, pela FK composta da Seção 2.14) |
| `mutation_receipts` (auxiliar aprovada) | **Não** | Backend-only; fora da publicação e das streams (§2.15) |
| `sync_tombstones` (auxiliar aprovada) | **Não** | Backend-only; fora da publicação e das streams (§2.16) |

Filhas herdam a autorização pelo `space_id` duplicado (dispensa JOIN na
stream e sustenta as FKs compostas). Tabelas de PK composta publicam `id`
sintético na query da stream, como na POC **[POC]** — confirmar o mesmo
para `user_activity_state` em teste real. Revogação = sair do conjunto
autorizado; após o checkpoint, a réplica local remove o espaço inteiro
(incluindo atividades/estados dele) **[POC, escopo de 3 tabelas]**.

## 9. Conflitos, idempotência e erros

| Tema | (1) Aprovado | (2) Mecanismo recomendado v1 | (3) Exige teste real |
|---|---|---|---|
| Campos diferentes / mesmo campo | Preservar ambos / LWW pela última alteração **aceita pelo servidor** | Upload processa por operação; servidor ignora timestamps do cliente | Concorrência real multi-dispositivo |
| Itens de lista | Itens diferentes preservados; mesmo item/campo LWW; reordenação = última ordem completa aceita | Linha do cartão como ponto de serialização da reordenação | Reordenação concorrente offline |
| Comentários | Simultâneos preservados; imutáveis (sem edição); exclusão só do autor, sem atividade nem mudança de `last_activity_at` | Criação gera atividade `commented` na mesma transação | Fila offline + revogação |
| Estado/Lixeira | Sem LWW cego; edição antiga em cartão na Lixeira rejeitada, sem restauração implícita | Validação de transição no upload sob o estado atual | Operações pendentes durante revogação |
| Reenvio/duplicidade | Idempotente por operação; reprocessar não duplica efeitos nem atividades | `mutation_receipts` **aprovada**: recibo inserido/consultado na mesma transação da operação (§2.15) | Timeout após commit **no upload real**; rejeição seletiva da fila |
| Erros permanentes/falhas | Nem bloqueio eterno nem descarte silencioso; rejeição identificável/recuperável | Classificar permanente×temporário no endpoint; quarentena visível no cliente | SDK real com fila mista válida+inválida |
| Exclusão definitiva | Operação antiga não pode recriar a entidade | `sync_tombstones` aprovada (§2.16): marca + DELETE atômicos, locks da Seção 3.6, retenção indefinida | Cliente volta após longo offline; corrida criação×exclusão no upload real |

## 10. Sessão e dados locais

Sessão expirada offline: dados locais permanecem, alterações locais
continuam, upload suspende até reautenticar e o servidor revalida tudo ao
reconectar **[APROVADO]**. Logout/troca de conta: encerrar a conexão,
limpar a réplica da conta anterior, tratar a fila pendente por política
explícita **[PENDENTE]** e só então abrir a próxima conta; nunca reusar o
banco local entre contas sem isolamento **[APROVADO/POC]**. Revogação
detectada remove só o espaço afetado e descarta suas operações não
autorizáveis **[APROVADO]**.

## 11. Critérios de aceitação (resumo)

-   **Banco/RLS:** sem membership nada se consulta; membro não altera
    `created_by`/`role`/autoria/timestamps; não-membro não lê `space_invites`;
    criador não sai nem é removido; transferência mantém `created_by`≡owner
    sob concorrência; complemento de tipo errado e vínculo entre espaços
    são rejeitados; cartão na Lixeira rejeita edição antiga.
-   **Convites:** expirado/e-mail divergente/token antigo (pós-reenvio)
    rejeitados; no máximo um pendente por espaço+e-mail; aceite repetido
    idempotente; membros veem a lista sem `token_hash` (1.1.0); terminais
    purgados 30 dias após o estado terminal; arquivado aceita mutações
    como ativo e Lixeira só restaura (1.1.0).
-   **Entrada:** autor não vê a própria ação como novidade; visualização
    individual não marca outras do mesmo cartão nem em lote ao abrir a
    tela; outro usuário nunca recebe `user_activity_state` alheio;
    reprocessamento não duplica `card_activity` (uma operação lógica de
    edição ⇒ no máximo um `updated`); atividade `commented` com
    comentário de outro cartão/espaço/autor é rejeitada pela FK composta;
    estado com `space_id` divergente da atividade é rejeitado pela FK;
    comentário não pode ser editado (UPDATE negado), exclusão só pelo
    autor não altera `last_activity_at` nem gera atividade e remove a
    `commented` em cascata; retentativa da mesma operação após timeout
    devolve o resultado do recibo sem duplicar efeitos/atividades.
-   **Espaços/cartões/listas (1.0.1):** remoção isolada do proprietário é
    negada, mas a exclusão do espaço pelo criador apaga tudo em cascata
    (sem flag de sessão); `archived_at` inconsistente com o estado é
    rejeitado pelo CHECK; inserções concorrentes de itens recebem
    posições distintas serializadas pelo cartão; `create_space` sem fuso
    válido resolvido no servidor é rejeitado, nunca grava nulo.
-   **Tombstones/recibos (1.0.3):** duas ops independentes no mesmo espaço
    avançam em paralelo (`KEY SHARE`); ops conflitantes no mesmo cartão
    serializam; exclusão de espaço × criação de cartão e exclusão de
    cartão × criação de item resolvem pela ordem de locks sem deadlock
    nem ressurreição; recibo pré-existente após revogação não devolve
    conteúdo; fila prossegue após `ENTITY_DELETED`; rollback de exclusão
    não deixa marca nem sumiço parcial. Ambientes e o que já foi validado
    experimentalmente estão em `REGISTRO_TECNICO.md` (análise de tombstones) —
    os casos novos de lock/recibo-pós-revogação seguem **não executados**.
-   **PowerSync:** cada usuário recebe só espaços autorizados (incl.
    `card_activity` deles e só o próprio `user_activity_state`); revogação
    remove a réplica após sincronizar; escrita offline reconhecida sem
    duplicar; evidência real hoje cobre somente download das 3 tabelas da
    POC — todo o resto exige teste em navegador/dispositivo real.

## 12. Decisões consolidadas e pendências

**Aprovado:** 14 tabelas conceituais (12 anteriores + Entrada); uma
proprietária por espaço com transferência atômica; convites de 7 dias com
hash, aceite autenticado por e-mail e reenvio reutilizando o registro;
título único em `cards.title`; complementos tipados em tabelas próprias;
reordenação atômica da lista completa; eventos temporizados×dia-inteiro
exclusivos com fuso do espaço; etiquetas únicas normalizadas por espaço,
com serialização de posições pela linha do espaço (O1); comentários
imutáveis, exclusão só pelo autor sem atividade/`last_activity_at`,
cronológicos, sem threads; estados `active/archived/trash` com retenção
padrão de 30 dias e CHECK null-safe; Entrada com histórico compartilhado
e leitura individual sincronizada, com proteção aprovada de `seen_at`
(O3); LWW no servidor por campo; transições validadas; RLS+streams como
fronteiras independentes; **`mutation_receipts` aprovada** como auxiliar
backend-only de idempotência (fora das 14 e das streams, §2.15);
**`sync_tombstones` aprovada** como auxiliar backend-only
anti-ressurreição (fora das 14 e das streams, §2.16) — problema distinto
do resolvido pelos recibos, que ela não dispensa; **decisões da Tarefa
7.7** (`REGISTRO_TECNICO.md`, seção 7.7): dispensa adiada pós-MVP com
`dismissed_at` reservado, `card_activity` retida com o cartão/espaço,
convites terminais purgados em 30 dias, recibos com retenção indefinida
inicial, Lixeira 1–365 dias, `email`+`normalized_email` mantidos, cores
hex `#RRGGBB`, tabela de limites textuais (Tarefa 7.6 §3.2), HMAC-SHA-256
de servidor para convites, visibilidade de convites a membros sem hash,
rejeição permanente 2xx+dead-letter de servidor, arquivado≈ativo ×
lixeira só restaura, e exclusão de conta adiada para pós-MVP.

| Item | Pendência |
|---|---|
| Dispensa pós-MVP | Comportamento adiado por decisão (7.7); coluna reservada sem regra até nova aprovação de produto |
| Retenções restantes | `card_activity` (vida do cartão), convites terminais (30d), recibos e tombstones (indefinidas) **aprovadas** na 7.7; resta apenas revisitar com mecanismo de quitação de dispositivos |
| Normalização | Algoritmo único (etiquetas; e-mails) e equivalência PG×SQLite×cliente; manter `email`+`normalized_email`? |
| Formatos restantes | Cores hex, HMAC de convites e limites textuais **aprovados** na 7.7; nenhum formato aberto |
| Privacidade de convites | *Resolvido na 7.7:* membros veem convites do espaço sem `token_hash` (§2.5) |
| Upload/idempotência | **Integração e validação real** dos mecanismos já aprovados (`mutation_receipts` — incl. identidade global da operação, experimento-gate da 7.9) no upload do PowerSync; rejeição seletiva aplicada (§7.1); detalhes estruturais restantes dos recibos (§2.15) |
| Tombstones (integração) | Integrar e validar no upload real o desenho aprovado (§2.16/§3.6), incl. corrida criação×exclusão e retenção indefinida — não resolvido pelos recibos |
| Entrada operacional | Arquivado≈ativo e Lixeira só-restaura **aprovados** na 7.7 (§4); resta comprovar com o upload real a unicidade operacional (no máximo um `updated` por operação lógica aceita) |
| Exclusão de conta (Auth) | Procedimento para autoria/espaços criados |
| Validação real | Revogação no PWA, logout/troca em sincronização, offline pendente, multi-aba, persistência após reabrir — hoje validados só no escopo POC |

## 13. Sequência de implementação (após aprovação das pendências)

1.  Aprovar pendências da Seção 12 que bloqueiam migrations.
2.  Migrations do contrato (14 tabelas funcionais + `mutation_receipts` e
    `sync_tombstones` auxiliares, ambas fora da publicação) + índices/CHECKs/
    FKs compostas e testes negativos de integridade.
3.  RLS/privilégios/gatilhos e RPCs da Seção 6, com testes concorrentes.
4.  Publicação e Sync Streams da Seção 8 (expandir das 3 da POC), auditadas.
5.  Endpoint de upload com LWW idempotente, transições validadas e criação
    transacional de `card_activity`.
6.  Validar fatias reais: offline→online, revogação no PWA, Entrada
    multi-dispositivo, troca de conta — cada uma com evidência própria.

## 14. Governança e histórico

-   Este contrato não autoriza migrations, SQL, RPCs ou infraestrutura.
-   Divergências futuras devem ser registradas aqui e no contexto mestre.

### Observações da revisão 1.0.1 — desfecho na 1.0.2

-   **O1 — `labels.position` sob concorrência: RESOLVIDA.** Serialização
    pela linha do espaço aprovada (Seções 2.10/3.5), após o experimento
    demonstrar a falha ingênua e o sucesso da serializada.
-   **O2 — Editar/excluir comentário: RESOLVIDA por decisão de produto.**
    Comentários são imutáveis (sem edição/`updated_at`); exclusão só
    pelo autor, sem atividade e sem alterar `last_activity_at`, com
    cascata da atividade `commented` (Seção 2.12).
-   **O3 — UPDATE de `seen_at`: RESOLVIDA.** Proteção aprovada por
    combinação de privilégio de coluna, ausência de UPDATE direto, RLS e
    operação server-side insert-only (Seção 2.14), validada no protótipo.

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 12/12/2026 | Primeira consolidação técnica para revisão |
| 0.2.0 | 13/12/2026 | Validação real de download (Tarefa 4) e proposta `card_views` (então vigente) |
| 0.3.0 | 13/12/2026 | Entrada aprovada conceitualmente; `card_views` substituída; 14 conceituais |
| 1.0.0 | 13/12/2026 | Contrato relacional v1.0: 14 tabelas detalhadas (tipos, nulabilidade, PK/FK/UNIQUE/CHECK, índices, exclusão/retenção, sync, leitura/escrita), matriz RLS/RPC, upload/idempotência e Entrada; nada implementado além da POC de 3 tabelas |
| 1.0.1 | 13/12/2026 | Revisão técnica: (A) proteção do proprietário × exclusão do espaço sem variável de sessão; (B) FK composta quádrupla de `card_activity` ao comentário; (C) `space_id`+FK composta em `user_activity_state` (alternativa recomendada); (D) matriz CHECK de `archived_at`; (E) 13 tabelas sincronizadas no desenho; (F) `seen_at NOT NULL`; (G) resolução server-side do fuso em `create_space`; (H) no máximo um `updated` por operação lógica; (I) posições de itens serializadas pelo cartão. Pendências preservadas (Seção 12) |
| 1.0.2 | 13/12/2026 | Pós-validação experimental (Tarefa 7.2, PG 16.16 descartável): `mutation_receipts` aprovada backend-only (§2.15, fora das 14/13); serialização de `labels.position` pela linha do espaço (O1); proteção de `seen_at` por combinação aprovada (O3, 5/5); CHECK de estados null-safe `IS NOT DISTINCT FROM` (D-205); comentários imutáveis — exclusão só do autor, sem atividade/`last_activity_at`, sem `updated_at` (O2 resolvida por produto). `sync_tombstones` segue proposta pendente; demais pendências preservadas (§12) |
| 1.0.3 | 13/12/2026 | Refinamento/aprovação de `sync_tombstones` (análise 7.4): auxiliar aprovada (§2.16; 5 tipos, PK `(entity_type, entity_id)`, sem FKs, sem `deleted_by`, retenção indefinida); matriz de locks por nível com `FOR KEY SHARE` e ordem global anti-deadlock (§3.6); recibos seguros após revogação com resposta mínima (§7.1); rejeição `ENTITY_DELETED` via 2xx+`complete()`; `deleted_at` precisado como timestamp da transação. Desenho especificado, não implementado nem integrado ao upload real |
| 1.1.0 | 13/12/2026 | Decisões da Tarefa 7.7: dispensa adiada (coluna reservada), `card_activity` retida com o cartão, convites terminais purgados em 30d, recibos com retenção indefinida inicial (tombstones já indefinida), Lixeira 1–365d, `email`+`normalized_email` mantidos, cores hex `#RRGGBB`, tabela de limites textuais, HMAC-SHA-256 de servidor p/ convites (substitui “hash com salt”), convites visíveis a membros sem `token_hash`, rejeição permanente 2xx+dead-letter de servidor, RPCs de exclusão definitiva com assinaturas aprovadas, arquivado≈ativo × lixeira só restaura, exclusão de conta adiada pós-MVP. Experimentos 7.8/7.9 seguem gate p/ normalização, identidade da operação, locks e unicidade do `updated` |
