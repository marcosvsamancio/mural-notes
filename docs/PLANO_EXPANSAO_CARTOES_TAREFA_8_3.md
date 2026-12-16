# Plano técnico — Expansão vertical dos cartões: Lista, Link, Evento e comentários (Tarefa 8.3, fase inicial)

**Natureza:** auditoria e plano. Nenhuma implementação, migration ou escrita remota foi executada nesta fase; nada aqui está autorizado até aprovação explícita (§10).
**Fontes:** especificação v1.1.0 (§§2.7–2.16, 3.2–3.6, 4, 5, 7, 7.1, 8), decisões 7.7 (limites, RPCs de exclusão, arquivado×lixeira), experimentos 7.2 (O1/O2/O3) e 7.8 (locks/normalização), consolidações 7.9.9/7.10 e auditoria 8.1; estado real do repositório conferido em 15/12/2026 (2 migrations versionadas, schema local de 3 tabelas sincronizadas + 2 `localOnly`, streams só das 3, endpoint só `cards`).

**Legenda:** **[APROVADA]** decisão vigente · **[COMPROVADO]** evidência de execução · **[PROPOSTA]** desenho desta fase, sujeito a aprovação · **[PENDENTE]** decisão/experimento necessário.

## 1. Matriz técnica por entidade

### 1.1 `card_list_items` (§2.7)
| Aspecto | Contrato |
|---|---|
| Campos | `id` uuid PK (cliente), `card_id`, `space_id`, `text` (trim ≠ '' e ≤2000), `is_checked` bool=false, `position` int ≥0, `created_at/updated_at` servidor |
| PK/FK | PK `id`; FK composta `(card_id, space_id)→cards(id, space_id)` CASCADE; `UNIQUE(card_id, position)` **DEFERRABLE INITIALLY DEFERRED** |
| Índices | PK; `(card_id, position)` |
| RLS/escrita | Membros do espaço via upload; pai `type='list'` no mesmo espaço (§5) |
| Triggers/efeitos | Guarda de tipo (§3.2): trigger BEFORE valida pai `list` sob lock do cartão; posição de item **novo é atribuída pelo servidor** `COALESCE(MAX(position),-1)+1` sob lock do cartão (§3.3/O1 7.8) |
| Sync Stream | `space_id IN (autorizados)` (§8) |
| Schema local | Tabela nova: colunas acima como TEXT/INTEGER; **`trackPrevious:['space_id']`**; filhas locais atualizam por watch |
| Escrita/upload | PUT (cria item; posição do cliente provisória/ignorada), PATCH texto/`is_checked` (posição só via reordenação), DELETE (tombstone próprio do tipo `card_list_items`) |
| Identidade/recibo/tombstone | Mesma operação (recibo por transação CRUD); DELETE isolado de item grava tombstone `card_list_items` (§2.16) |
| Dependências | `cards` completa (coluna `type`, UNIQUE `(id,space_id)` já existe) |

### 1.2 `card_links` (§2.8)
| Aspecto | Contrato |
|---|---|
| Campos | `card_id` **PK** (= id do cartão), `space_id`, `url` (trim ≠ ''), `provider` nullable, `description` ≤2000 nullable, `created_at/updated_at` servidor. **Sem título** (fica em `cards.title`) |
| PK/FK | PK `card_id`; FK composta `(card_id, space_id)→cards` CASCADE |
| RLS/escrita | Membros via upload; pai `type='link'`; mutação da filha via cartão |
| Triggers | Guarda de tipo (§3.2) + trigger deferred "todo `link` tem exatamente um `card_links`" |
| Stream/Schema local | `space_id IN (autorizados)`; tabela local com `trackPrevious:['space_id']` |
| Escrita/upload | PUT/PATCH/DELETE da filha junto do ciclo de vida do cartão (criar cartão+link na mesma transação CRUD); DELETE da filha sem DELETE do cartão = incoerência barrada pelo trigger deferred |
| Tombstone | Sem tipo próprio (§2.16): coberto pelo tombstone do cartão/ancestralidade |

### 1.3 `card_events` (§2.9)
| Aspecto | Contrato |
|---|---|
| Campos | `card_id` PK, `space_id`, `starts_at/ends_at` timestamptz **ou** `start_date/end_date` date, `location` ≤2000, `notes` ≤2000, timestamps servidor |
| CHECK | Exclusivo: temporizado (`starts_at` não nulo, datas nulas, `ends_at IS NULL OR ends_at>=starts_at`) **xor** dia inteiro (horários nulos, `start_date` não nulo, `end_date>=start_date` inclusivo) |
| FK/RLS/gatilhos | Idem links (composta CASCADE; guarda de tipo; deferred "todo `event` tem exatamente um") |
| Stream/Schema local | `space_id IN (autorizados)`; colunas temporais como TEXT local (padrão já usado p/ timestamptz); `trackPrevious:['space_id']` |
| Escrita/upload | PUT/PATCH/DELETE com o cartão; validação de formato/intervalo no servidor (não confiar no cliente) |
| Dependência extra | `spaces.timezone` (IANA) **não existe na POC** — a exibição/conversão de horários depende dessa coluna (spec §2.2/§3.4); inclusão na migration de expansão **[PROPOSTA]** |
| Tombstone | Como links: via cartão |

### 1.4 `comments` (§2.12, decisão O2)
| Aspecto | Contrato |
|---|---|
| Campos | `id` uuid PK (cliente), `card_id`, `space_id`, `author_id` (do JWT, imutável), `body` (trim ≠ '', ≤10000), `created_at` servidor. **Sem `updated_at`** |
| PK/FK | PK `id`; FK composta `(card_id, space_id)→cards` CASCADE; `UNIQUE(id,space_id)` e `UNIQUE(id,space_id,card_id,author_id)` (alvo da FK quádrupla da atividade) |
| Índices | PK; `(card_id, created_at, id)`; `(space_id, card_id)` |
| Escrita | Criação por membro (autor=forçado do JWT); **sem edição** (PATCH de comentário = rejeição permanente); DELETE **só do autor** |
| Efeitos | Criar: atividade `commented` na mesma tx + `cards.last_activity_at=now()` **sem** tocar `updated_at`. Excluir: sem atividade nova, sem tocar `last_activity_at`; atividade `commented` morre em cascata pela FK quádrupla |
| Stream/Schema local | `space_id IN (autorizados)`; tabela local **sem** coluna de atualização (imutabilidade também local); `trackPrevious:['space_id']` p/ o DELETE rotear |
| Tombstone | Tipo próprio `comments` p/ DELETE isolado (§2.16) |

### 1.5 `card_activity` (complementação da mínima atual; §§2.13, 5.5)
| Aspecto | Contrato | Atual |
|---|---|---|
| Campos | `id` (servidor), `space_id`, `card_id`, `actor_id`, `activity_type`, `comment_id` nullable, `created_at` | Mínima sem `comment_id`, tipos `created/updated` gerados |
| CHECK | `commented ⇔ comment_id NOT NULL`; `created/updated ⇔ comment_id IS NULL` | Adicionar na migração de complementação |
| FKs | Composta `(card_id,space_id)→cards`; **quádrupla** `(comment_id,space_id,card_id,actor_id)→comments` CASCADE | Só a composta do cartão existe |
| Acesso | Cliente **sem** INSERT/UPDATE/DELETE; leitura por membros via stream (fatia futura da Entrada); escrita só na RPC do upload | RPC já grava created/updated na mesma tx |
| Idempotência | Por construção do recibo (retentativa não reaplica) | ✓ já vale p/ created/updated |
| Escrita cliente | Nenhuma — `card_activity` **não** entra no schema local sincronizado desta expansão até a fatia da Entrada | Decisão de escopo **[PROPOSTA]** na §7 |

## 2. Divergências entre especificação e implementação atual

1. **`cards` da POC é subconjunto da spec final:** faltam `state`, `previous_state`, `is_priority`, `is_pinned`, `color`, `archived_at`, `trashed_at`, `last_activity_at` e os CHECKs de coerência de estado. Tipos `list/link/event` hoje só existem como texto no CHECK — sem a complementação do cartão, as guardas de tipo das filhas ficam frágeis.
2. **Endpoint só aceita `cards`** (decisão de fatia 7.9.8): qualquer entrada de outra tabela é rejeição permanente genérica — comportamento a expandir **por tabela**, nunca genericamente.
3. **`card_activity` mínima** sem `comment_id`, sem tipo `commented`, sem stream.
4. **DELETE via fila grava tombstone de `cards`** (fatia atual) vs. desenho completo "exclusão definitiva por RPC" (§4/§7 da spec, assinaturas 7.7) — reconciliação de contrato a decidir na expansão (§10, D4).
5. **Cabeçalho da spec v1.1.0 desatualizado** ("não implementado exceto POC") — divergência documental já registrada na auditoria 8.1 (D1); correção é separada e não faz parte desta fase.
6. `space_settings`/`profiles` sem caminho de escrita implementado (decisões 7.9.7 registradas; fora desta expansão).

## 3. Dependências e ordem de migrations **[PROPOSTA]**

Ordem dentro de **uma** migration de expansão por fatia vertical (arquivos versionados separados, aplicados com autorização específica por etapa):

1. **M-A (base):** completar `cards` (colunas finais + CHECKs null-safe de estado, `last_activity_at`, `UNIQUE(id,space_id)` já existe) + `spaces.timezone` — pré-requisito de eventos e dos efeitos de comentários.
2. **M-B (listas/links/eventos):** tabelas filhas com FKs compostas, guarda de tipo (função de trigger), triggers deferred de coerência, RLS de leitura por membership, publicação **não** alterada ainda (só na publicação da stream, §4).
3. **M-C (comments + atividade):** `comments` (+UNIQUEs), complementação de `card_activity` (`comment_id` + FK quádrupla + CHECK tipo×comentário). Depende de M-A (`last_activity_at`).
4. **Streams/schema local** acompanham cada fatia (ver §5), nunca antes das tabelas existirem.

## 4. Proposta de constraints, índices, triggers e RLS

- **Constraints:** CHECKs declarados nas tabelas (§2.7–2.13): limites textuais 7.7, evento exclusivo, tipo×comentário. FKs compostas sempre `(…, space_id)` com o par do pai.
- **Índices:** os listados em cada §2.x (PKs, `(card_id, position)`, `(card_id, created_at, id)`, `(space_id, created_at DESC, id DESC)` da atividade).
- **Triggers de guarda de tipo (§3.2):** BEFORE INSERT/UPDATE nas filhas validando `cards.type` sob lock do cartão; constraints DEFERRABLE INITIALLY DEFERRED para "exatamente um complemento" (link/event) e "nenhum complemento de tipo diverso".
- **RLS (leitura):** padrão POC — `private.is_space_member(space_id)` para membros nas tabelas do espaço; escrita direta do cliente **revogada** nas tabelas da fila (a escrita só acontece pela RPC `SECURITY DEFINER` chamada pela Edge Function, como hoje em `cards`), exceto leituras.
- **Locks (§3.6):** filhos de cartão: espaço `FOR KEY SHARE` → cartão `FOR KEY SHARE` (ou `FOR UPDATE` nas reordenações/alterações serializadas pela linha do cartão, §3.3) → advisory da entidade quando houver tombstone próprio; criação de cartão: advisory `cards:<id>` **antes** do tombstone. A RPC atual usa `FOR UPDATE` no espaço — **ajustar para a matriz** ao expandir (é uma melhoria de concorrência, não mudança de contrato).

## 5. Proposta de Sync Streams e schema local

- **Streams (uma por tabela nova, edição 3, mesmo padrão da POC):** `card_list_items`, `card_links`, `card_events`, `comments` com `WHERE space_id IN (SELECT space_id FROM authorized_spaces)`; `card_activity` **somente** quando a fatia da Entrada for autorizada (nesta expansão ela é escrita no servidor e lida por SQL de conferência; publicá-la sem a Entrada exporia histórico sem consumidor — **[PROPOSTA]** adiar a stream).
- **Publicação Postgres:** adicionar as tabelas novas à publicação existente `powersync` (explícito, por tabela — nunca `FOR ALL TABLES`), mantendo auxiliares fora.
- **Schema local:** tabelas novas com colunas TEXT/INTEGER espelhando o contrato, **`trackPrevious:['space_id']` em todas as que têm a coluna** (roteamento PATCH/DELETE), `space_id` imutável também detectável no cliente (conflito opData×previousValues → quarentena, como hoje).

## 6. Contratos de escrita e upload por entidade

Princípios herdados (inalterados): transação CRUD inteira numa chamada; identidade/recibo por transação; espaço autoritativo por âncoras; FK compostas; rejeição permanente genérica sem recibo; quarentena local para estruturais.

- **Criação composta (cartão + filha):** o cliente grava cartão e complemento na **mesma** `writeTransaction` local → mesma transação CRUD → endpoint aplica tudo ou nada (triggers deferred validam o estado final). Nunca duas transações separadas.
- **`card_list_items`:** PUT ignora `position` do cliente e atribui `MAX+1` sob lock do cartão; PATCH de `text`/`is_checked` normal; **reordenação** chega como PATCHes de `position` na mesma transação do cliente e o servidor valida o conjunto final completo (permutação exata dos itens existentes sob lock) antes de gravar — divergência de conjunto = rejeição permanente da transação inteira. DELETE grava tombstone `card_list_items`.
- **`card_links`:** PUT/PATCH com validação de URL no servidor (trim ≠ '') — esquema permitido **[PENDENTE D1]**; PATCH de `space_id` divergente = imutabilidade (já herdado).
- **`card_events`:** PUT/PATCH validados pelo CHECK exclusivo + coerência de intervalos no servidor; `space_id` imutável; conversão de `datetime-local` para ISO com offset/fuso do espaço é responsabilidade do cliente **sem** inferência silenciosa (enviar strings ISO completas ou datas puras conforme o formato).
- **`comments`:** PUT com `author_id` **forçado = actor** (valor do cliente ignorado/rejeitado se divergente — **[PROPOSTA]** tratar divergência como permanente genérica, nunca aceitar); PATCH ⇒ permanente; DELETE só se `author_id = actor`, sem atividade nova e sem tocar `last_activity_at`; ocorre cascata da atividade `commented`.
- **`card_activity`:** nenhuma entrada cliente é aceita (tabela fora do enum de tabelas do endpoint, como hoje para qualquer não-`cards`).

## 7. Identidade, recibos e tombstones na expansão

- Sem alteração de algoritmo: a mesma derivação cobre qualquer conjunto de entradas (inclusive multi-tabela na mesma transação, desde que **um único espaço**).
- Recibo único por transação CRUD, inserido primeiro; atividades derivadas (incl. `commented`) só na primeira aplicação.
- Tombstones novos por entidade: `card_list_items`, `labels` (fora desta expansão), `comments`, `spaces`; links/eventos cobertos pela ancestralidade do cartão (§2.16) — o DELETE isolado de filha link/event sem o cartão deve ser rejeitado como incoerente pelo trigger deferred, não tombstonado separadamente.
- Quarentena/recorder: reusar T1–T4 e o recorder com conteúdo já implementados; nenhuma mudança de contrato necessária.

## 8. Estratégia de testes

- **Banco/domínio (PG descartável local, antes de qualquer remoto):** constraints/FKs compostas cross-space, guardas e deferred de tipo, posição concorrente e reordenação (repetir a matriz O1/7.8 por tabela), CHECK de eventos (intervalos, inclusivo, formatos mistos), comentários (autor, imutabilidade, cascatas, atividade única), atomicidade comentário+atividade sob concorrência.
- **Endpoint/RPC:** estender a suíte SQL da 7.9.8 por entidade (PUT/PATCH/DELETE, divergências, não-membro, imutabilidade, tombstone de cada tipo, payloads multi-tabela válidos e inválidos) e a matriz HTTP T01–T12 por tabela nova (resumo nas fatias da §9).
- **Cliente:** mutações e queries com SDK real em memória (isolamento por espaço, previousValues), componentes (criar/editar/marcar/reordenar itens; link; evento temporizado/dia-inteiro; comentar/excluir só do autor), offline/on-line da fila.
- **E2E navegador:** repetir o roteiro E01–E06 por tipo (criar pelo app → recibo/atividade no PG → download pelo outro usuário), incluindo reordenação concorrente manual entre dois clientes.

## 9. Sequência de execução agrupada em fatias verticais **[PROPOSTA]**

1. **Fatia A — Base:** migration M-A (`cards` completa + `spaces.timezone`) + schema local/colunas novas em `cards`; regressão da fatia atual. *(Sem UI nova.)*
2. **Fatia B — Lista:** M-B parcial (`card_list_items`) + stream/schema/endpoint/UI de itens e reordenação.
3. **Fatia C — Link:** `card_links` ponta a ponta (migration, stream, local, endpoint, UI).
4. **Fatia D — Evento:** `card_events` ponta a ponta, incl. timezone na UI.
5. **Fatia E — Comentários:** M-C (`comments` + complementação da atividade) + endpoint/UI; fecha O2 no produto.
6. Cada fatia fecha com: testes das camadas da §8 + HTTP real no ambiente autorizado + E2E mínimo do tipo. Ordem B→E pode trocar C/D entre si; comentários (E) não dependem de B–D além de M-A.

## 10. Riscos e decisões que precisam de aprovação

| # | Decisão | Alternativas / impacto |
|---|---|---|
| D1 | Esquemas de URL aceitos em `card_links` (só http/https?) | Spec só exige não-vazia; restringir pode quebrar links legítimos não-http; não restringir aceita `javascript:` — **decidir antes da Fatia C** |
| D2 | Reordenação: validação de conjunto no endpoint (§6) vs. RPC `reorder_list_items` separada | Spec cita a RPC como operação atômica; a fila com PATCHes de posição + validação de conjunto no endpoint é **[PROPOSTA]** equivalente — confirmar |
| D3 | `card_activity` entra nas streams nesta expansão? | Proposta: não (só na fatia da Entrada) — confirmar |
| D4 | DELETE via fila (fatia atual, com tombstone) vs. exclusão definitiva só por RPC (spec §4/§7) | Manter o comportamento atual para `cards` e estendê-lo, ou migrar tudo p/ RPC? — **decisão necessária antes da Fatia B** |
| D5 | Atualização de `space_settings` (fila × RPC) e escrita de `profiles` | Já recomendados (RPC/conta, 7.9.7); fora desta expansão, mas a spec deve registrá-lo |
| D6 | Correção do cabeçalho da spec (D1 da auditoria 8.1) | Bump editorial em tarefa própria, com aprovação |
| R1 | Divergência `unaccent`×NFD nas **buscas** de itens/comentários (não-uniqueness) — tolerável, mas deve ser documentada por campo |
| R2 | Conversão de fuso em eventos no cliente sem dependências novas (apenas `Intl`) — validar com testes de borda (DST) na Fatia D |

## 11. Estado desta fase

Somente auditoria e plano foram produzidos. **Nenhuma** migration foi aplicada, criada para aplicação, ou executada; nenhum SQL remoto foi rodado; nenhuma funcionalidade foi implementada; `STATUS_IMPLEMENTACAO.md` não precisou de correção factual nesta fase (o estado do uploader continua descrito corretamente). A implementação aguarda autorização explícita, fatia a fatia.
