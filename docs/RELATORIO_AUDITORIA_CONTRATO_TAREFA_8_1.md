# Relatório — Auditoria do contrato técnico e reconciliação documental (Tarefa 8.1)

**Natureza:** diagnóstico e planejamento. Nenhuma funcionalidade foi implementada, nenhuma infraestrutura foi acessada (sem SQL remoto), e a especificação técnica não foi alterada — divergências nela encontradas estão registradas na §3/§10 como propostas.
**Classificações:** **COMPROVADO** (evidência de execução) · **IMPLEMENTADO** (código/migration no repositório, sem validação real correspondente) · **PARCIAL** · **PENDENTE** · **NÃO VERIFICADO** (sem evidência suficiente nas fontes locais).

## 1. Resumo executivo

O contrato v1.1.0 e o repositório divergem hoje de forma **estruturalmente simples de descrever**: existe uma fatia vertical completa e validada (POC de 3 tabelas + auxiliares `mutation_receipts`/`sync_tombstones` + `card_activity` mínima + upload de `cards` por HTTP real e pelo PWA), e todo o restante do modelo contratual (11 tabelas funcionais) existe **só como especificação**, sem migration, schema local, streams ou upload. As divergências documentais encontradas são de atualização de estado (frases antigas em `AGENTS.md`/`STATUS_IMPLEMENTACAO.md` que esta tarefa corrige), não de decisões: nenhuma decisão aprovada foi reaberta e nenhuma contradição material entre especificação e implementação foi encontrada além das lacunas listadas na §3.

## 2. Fontes e evidências consultadas

Especificação v1.1.0 (versão no arquivo: **1.1.0, 13/12/2026** — cabeçalho ainda diz "não implementado (exceto a POC)", ver divergência D1); `AGENTS.md`; `STATUS_IMPLEMENTACAO.md`; `CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`; relatórios 7.2, 7.6, 7.7, 7.8, POC de revogação, 7.9.1–7.9.9 (incl. revisões corretivas) e 7.10 (diagnóstico, implementação DEV, E2E, consolidação). Código inspecionado: `supabase/migrations/` (2 arquivos versionados), `supabase/functions/`, `supabase/powersync/revocation_poc_streams.yaml`, `src/sync/` (schema, identidade, contrato, uploader, quarentena, serviço), `src/auth/`, `src/spaces/`, `src/pages/`, suíte de testes (287 testes no início desta auditoria). Nenhuma consulta remota foi feita nesta tarefa.

## 3. Estado documental e divergências encontradas

| # | Divergência | Onde | Tratamento |
|---|---|---|---|
| D1 | Cabeçalho da especificação diz "não implementado (exceto a POC); o banco real contém somente a POC" — desatualizado após a migration do uploader (20261214210000) aplicada em 14–15/12 | `ESPECIFICACAO…` topo | **Não corrigido aqui** (proibido alterar a spec); proposta de bump/nota na §10 |
| D2 | `AGENTS.md` §20 ainda listava "Estratégia técnica para tombstones…" como pendência em aberto, embora a fatia `cards` já a implemente e valide | `AGENTS.md:769` | **Corrigido nesta tarefa** (escopo restante: demais tipos) |
| D3 | `STATUS` dizia, na linha de autenticação, que persistência após fechar/reabrir "não foi validada" sem qualificar escopo | `STATUS:55` | **Corrigido** (validada p/ OPFS experimental na 7.9.5; pendente na sessão do app) |
| D4 | `STATUS` descrevia a Entrada como "não implementada nem migrada" em bloco, sem separar a `card_activity` mínima já migrada/gerada | `STATUS` §Entrada | **Corrigido** |
| D5 | `STATUS` "Ainda pendente (POC)" e "Próximos passos" ainda tratavam upload/comportamento offline como pendentes genéricos | `STATUS:85-94, 236-240, 27x` | **Corrigidos** com escopo explícito (validados para `cards`; pendentes no restante) |
| — | Nenhuma outra contradição material entre decisões aprovadas e documentos foi encontrada | — | — |

Históricos datados (ex.: snapshot de 13/12/2026 no §3 do `AGENTS.md`, descrições das tarefas 2/4/7.6) foram **preservados** e, quando necessário, contextualizados com notas datadas — não reescritos.

## 4. Matriz das 14 tabelas funcionais e 2 auxiliares

Legenda: **S** especificada · **M** em migration versionada · **R** presente no remoto (evidência nos relatórios) · **ST** nas Sync Streams · **SL** no schema local · **RLS** políticas · **EW** caminho de escrita definido · **UP** upload implementado+testado · **T** testes/validação real. `—` = não; `n/v` = não verificado.

| Tabela | S | M | R | ST | SL | RLS | EW | UP | T | Lacuna principal |
|---|---|---|---|---|---|---|---|---|---|---|
| `spaces` | ✓ | ✓ POC | ✓ | ✓ | ✓ | ✓ POC | RPC `create_space` (remota) — **app não a chama** (sem UI) | Rejeita na fila (só `cards`) | POC SQL + sync download | UI/RPC no cliente; spec final tem `timezone` ausente na POC |
| `space_members` | ✓ | ✓ POC | ✓ | ✓ (id sintético) | ✓ trackPrevious | ✓ POC | RPC/domínio (decidido) | Rejeita na fila | POC SQL | Nenhum cliente chama RPC de membresia; fluxo de convites não existe |
| `space_settings` | ✓ | — | n/v | — | — | — | RPC online recomendado (7.9.7); spec só define criação por RPC | — | — | Tabela inteira por criar; caminho de **atualização** indefinido na spec |
| `space_invites` | ✓ | — | n/v | — (backend-only, correto) | — (correto) | — (backend) | Backend/HMAC aprovado (7.7), sem código | N/A | — | Tudo por implementar |
| `profiles` | ✓ | — | n/v | — (stream especial da spec não está na POC) | — | — | Fluxo de conta (7.9.7), fora da fila | N/A por desenho | — | Tabela, stream especial e escrita por conta não implementados |
| `cards` | ✓ (versão final mais larga) | ✓ POC (subconjunto) | ✓ | ✓ | ✓ trackPrevious | ✓ POC | Fila CRUD | ✓ HTTP+E2E (PUT/PATCH/DELETE) | ✓✓ extensa | Colunas da spec final ausentes na POC (`state`, `color`, `is_pinned`…); DELETE via fila é fatia simplificada (§10) |
| `card_list_items` | ✓ | — | n/v | — | — | — | Fila (spec) | — (endpoint rejeita) | Locks em PG local (7.8) | Tabela+stream+schema+endpoint pendentes |
| `card_links` | ✓ | — | n/v | — | — | — | Fila (spec) | — | — | idem |
| `card_events` | ✓ | — | n/v | — | — | — | Fila (spec) | — | — | idem |
| `labels` | ✓ | — | n/v | — | — | — | Fila (spec) | — | O1 (posição) em PG local (7.2) | idem + algoritmo de normalização (§6.1) |
| `card_labels` | ✓ | — | n/v | — | — | — | Fila (spec, sem UPDATE) | — | — | idem |
| `comments` | ✓ | — | n/v | — | — | — | Fila (spec) | — | Decisão de produto (7.2/O2) | idem |
| `card_activity` | ✓ | ✓ mínima (uploader) | ✓ (gerada nos testes HTTP/E2E) | — (fatia: não publicada) | — | Fechada (sem grants) | **Só servidor** (RPC, mesma tx) | ✓ created/updated | ✓ HTTP+E2E | Sem `comment_id`/`commented`; sem stream/download; FK quádrupla não exercitada |
| `user_activity_state` | ✓ | — | n/v | — | — | — | Fila do próprio usuário (spec) | — | O3 em PG local (7.2) | Tabela inteira por implementar |
| `mutation_receipts` (aux) | ✓ | ✓ | ✓ (contagens conferidas) | — (correto, backend-only) | N/A | Fechada | RPC (insert-first) | ✓ HTTP+E2E | ✓✓ | `operation_type` e FK de `actor_id` seguem pendentes na spec (não inventados) |
| `sync_tombstones` (aux) | ✓ | ✓ | ✓ (T09/T10) | — (correto) | N/A | Fechada | RPC (DELETE e futuras exclusões) | ✓ p/ `cards` | ✓ HTTP | Demais `entity_type`s sem caminho de exclusão implementado |

## 5. Estado de migrations, RLS, RPCs, Streams, schema local e uploader

- **Migrations versionadas no repo (2):** POC (`20261211234814_20261211190000…`, 3 tabelas + RPC `create_space` + RLS/triggers/publicação) e uploader (`20261214210000…`, auxiliares + `card_activity` mínima + `derive_operation_id` + `upload_crud_transaction`). Nenhuma outra migration existe.
- **RLS:** completa para as 3 tabelas da POC; fechada (sem políticas/grants de cliente) para auxiliares e `card_activity`.
- **RPCs:** `create_space` (POC, sem chamador no app), `upload_crud_transaction` (fatia `cards`). As RPCs do contrato restante (convites, exclusões definitivas, transferência etc.) são só especificação.
- **Sync Streams:** YAML versionado e implantação conferida pelo operador publicam somente `spaces`/`space_members`/`cards`.
- **Schema local:** 3 tabelas sincronizadas (+ `trackPrevious:['space_id']` em `space_members`/`cards`) e 2 `localOnly` do uploader. Nenhuma tabela do modelo completo fora da POC está declarada.
- **Uploader:** loop fiado no serviço (só quando Supabase está configurado), handler HTTP→RPC, quarentena T1–T4, recorder com conteúdo e UX mínima em Ajustes — todos exercitados na fatia `cards` (7.9.8–7.10).

## 6. Pendências técnicas classificadas

### 6.1 Normalização (7.8) — [PENDENTE decisão de algoritmo]
- **E-mails:** decisão 7.7 aprovada manter `email`+`normalized_email`; algoritmo recomendado pelo experimento (`lower+trim` no servidor, sem strip) — **não aprovado formalmente** como algoritmo.
- **Etiquetas:** autoridade é o servidor (`normalized_name` só servidor); divergências medidas — `unaccent` do PG expande `ß→ss`, `æ→ae`, `œ→oe` e fullwidth→ASCII, enquanto NFD-strip (JS/SQLite) não expande; `lower()` do SQLite é ASCII-only (`Á` não baixa). O candidato C (base `unaccent`) foi **recomendado, não aprovado**.
- **Busca textual:** tolera divergência (é prévia no cliente), ao contrário da unicidade de etiquetas — separar os dois usos na decisão.

### 6.2 Identidade e recibos — [PARCIAL: fatia `cards` resolvida]
Resolvido e validado: derivação v1 cliente×TS×PL/pgSQL, PK composta, atomicidade, concorrência, retenção indefinida (sem expiração aprovável — 7.9.7 §7.4). Pendente: `operation_type` e FK de `actor_id` (não inventar); adaptações por entidade ao expandir (tipos de tombstone, atividades `commented`, locks por entidade).

### 6.3 Caminhos de escrita — fronteiras conferem com ressalvas
Fila CRUD: `cards` **implementada**; demais tabelas do §7 da spec são desenho. RPC/domínio: membresia e criação de espaço (RPC existe no remoto; **cliente não a chama**). Backend-only: `card_activity`, convites (futuro), auxiliares. Online/conta: `profiles` (recomendado 7.9.7). **Ambiguidade residual na spec:** atualização de `space_settings` não diz fila × RPC (recomendação 7.9.7: RPC no MVP) — registrar como lacuna contratual (§10), não como decisão tomada.

### 6.4 Validações pendentes reconciliadas com a 7.10

| Pendência antiga | Estado reconciliado |
|---|---|
| Persistência após fechar/reabrir o navegador | **PARCIAL** — OPFS provado na 7.9.5 (Chrome desktop, banco experimental); sessão/dados do app após encerramento completo seguem **PENDENTE** |
| Operações offline pendentes | **COMPROVADO** p/ `cards` (E03) |
| Criação/edição com upload | **COMPROVADO** p/ `cards` via mecanismo DEV (E01/E02); **PENDENTE** a interface definitiva |
| Revogação no PWA real | **PENDENTE** (download da POC é evidência anterior, sem novo exercício de revogação de membership) |
| Logout/troca em sincronização | **PENDENTE** |
| Offline durante revogação/troca de conta | **PENDENTE** |
| Expansão do upload além de `cards` | **PENDENTE** (endpoint rejeita outras tabelas) |
| Dispositivos reais (mobile) | **PENDENTE** |

## 7. Decisões já aprovadas que não devem ser reabertas

Identidade composta + UUID v8 versionado; Alternativa A (servidor recalcula com `sub`); recibos atômicos com retenção indefinida e tombstones separados; rejeições genéricas sem recibo; classificação 2xx/401/5xx e `complete()` condicionado a recorder/quarentena; quarentena T1–T4 por transação inteira; `trackPrevious:['space_id']` sem `onlyWhenChanged`; imutabilidade uniforme de `space_id`; `profiles` fora da fila e `space_members` por RPC; estratégia de ambientes de 15/12/2026 (`Mural-teste` reutilizado, custo R$ 0/mês, produção independente).

## 8. Lacunas que precisam de decisão técnica

1. Algoritmo de normalização (unificação de etiquetas × busca; confirmação da disponibilidade/versão de `unaccent` no Supabase).
2. Caminho de escrita de `space_settings` (atualizações) e de `profiles` (fluxo de conta/offline).
3. `operation_type` e FK de `actor_id` nos recibos; tombstone para os demais tipos de entidade.
4. Fluxo completo de exclusão definitiva (RPCs do §4 da spec) vs. simplificação atual do DELETE via fila.
5. Critério de purga de recibos (watermark de quitação) — hoje nenhuma expiração é aprovável.
6. Coordenação multiabas do loop (experimento dedicado) e validações em dispositivos reais.

## 9. Recomendações para o sequenciamento da expansão

1. **Interface definitiva de cartões** (substitui o mecanismo DEV e destrava uso real da escrita já validada).
2. **Tabelas filhas de `cards` + `comments`** (maior valor de produto sobre a base validada; reusam FKs compostas, trackPrevious e o mesmo endpoint por tabela crescente).
3. **`labels`/`card_labels`** — só após a decisão de normalização (§8.1).
4. **`space_settings`/`profiles`** conforme decisões de caminho de escrita; **convites** e restante por último, com suas RPCs próprias.
5. A cada tabela: migration → stream → schema local → endpoint por tabela → testes HTTP → E2E no PWA, sem big-bang.

## 10. Divergências na especificação (propostas, não aplicadas)

1. Cabeçalho v1.1.0 desatualizado ("não implementado exceto POC; banco real contém somente a POC") — a fatia do uploader já migrou auxiliares + `card_activity` mínima no `Mural-teste`.
2. `card_activity` do contrato tem `comment_id` com FK quádrupla; a implementação mínima a omite (sem tabela `comments`) — divergência de fatia, a fechar na expansão de comments.
3. `cards` da spec final tem colunas/estados além do subconjunto da POC (`state`, `previous_state`, cor, flags, datas de arquivo/lixeira) — migração de expansão necessária.
4. §7 não classifica a atualização de `space_settings` (fila × RPC) — lacuna a decidir (§8.3) e então registrar.
5. DELETE de `cards` via fila (fatia atual, com tombstone) vs. exclusão definitiva por RPC no desenho completo — reconciliar ao implementar o fluxo do §4.

## 11. Critérios de aceite sugeridos para a próxima tarefa

Expansão só é aceita por tabela quando: migration aplicada no ambiente autorizado com objetos conferidos; stream e schema local publicados/declarados; escrita pelo app (ou mecanismo equivalente aprovado) com recibo/atividade conferidos no PG; rejeição e offline exercitados; regressão completa verde. Nenhuma tabela é declarada implementada por existir apenas a migration.

## 12. Verificações e confirmações desta auditoria

- Nenhuma infraestrutura foi acessada (sem SQL remoto, sem API, sem painel) — o estado remoto citado vem das evidências registradas nas tarefas 7.9.8–7.10.
- Nenhum código, migration, especificação ou configuração foi alterado; os únicos arquivos alterados são este relatório e as correções factuais em `AGENTS.md`/`STATUS_IMPLEMENTACAO.md` (§3, D2–D5).
- Nenhum commit foi feito.
