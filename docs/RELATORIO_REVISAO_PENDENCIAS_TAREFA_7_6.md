# Revisão de pendências do contrato v1.0.3 — Tarefa 7.6

**Natureza:** análise e documentação. Nenhuma implementação, migration, SQL ou
infraestrutura foi alterada. Recomendações abaixo **não** são decisões
aprovadas até o usuário aprová-las (Seção 4).
**Fontes:** `AGENTS.md`, `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`,
`docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` (v1.0.3, conferida no cabeçalho),
`docs/STATUS_IMPLEMENTACAO.md`, `docs/RELATORIO_ANALISE_SYNC_TOMBSTONES.md`
(7.4), `docs/RELATORIO_POC_REVOGACAO_POWERSYNC.md` e
`docs/RELATORIO_VALIDACAO_POSTGRESQL_TAREFA_7_2.md`; estado do repositório
conferido (`supabase/migrations/` contém só a POC de 3 tabelas;
`src/sync/schema.ts` declara só as 3 tabelas da POC; nenhum uso de
`mutation_receipts`/`sync_tombstones` em código).

> **Nota posterior (15/12/2026):** a estratégia de ambientes registrada na
> Seção 2 (e no item 8.0) foi **substituída** por decisão aprovada: o projeto
> Supabase `Mural-teste` será reutilizado como ambiente ativo de
> desenvolvimento, em vez da criação de um novo projeto
> `Mural-Desenvolvimento`; a POC permanece preservada como histórico e as
> implementações seguintes serão incrementais nesse ambiente, mediante
> autorizações específicas, mantendo a instância PowerSync
> `Mural-POC / Development`, a meta de custo de R$ 0/mês em planos gratuitos
> e `Mural-Produção` como projeto independente futuro. O texto histórico
> abaixo foi preservado sem reescrita; a estratégia vigente está no
> `AGENTS.md` §19.2.

## 1. Inventário de pendências (Seção 12 da especificação + itens 1–18 do encargo)

Legenda de classificação: **P** produto, **T** técnica, **E** experimental
(validação em PG descartável / integração PowerSync / PWA). "Fase" = onde a
decisão precisa estar fechada.

| # | Item | Situação atual | Classe | Impacto se aberto | Recomendação | Decisão necessária | Fase |
|---|---|---|---|---|---|---|---|
| 1 | Dispensa (`dismissed_at`) | Coluna reservada anulável; nenhum comportamento aprovado | P | Modela ou não a DDL de `user_activity_state`; dispensa-sem-ver pode colidir com `seen_at NOT NULL` | **Adiar o comportamento** do MVP: manter a coluna reservada na especificação, **sem** UI/regra; se um dia dispensar sem visualizar, rever `seen_at` nessa decisão | Aprovar o adiamento (ou o comportamento) | Antes da migration da Entrada |
| 2 | Retenção de `card_activity` | Sem período; cascata por cartão/comentário/espaço aprovada | P/T | Crescimento monotônico; privacidade (refs, sem conteúdo) | **Reter enquanto o cartão/pai existir** (sem purga por tempo no MVP); purga só via cascata definitiva já aprovada | Aprovar “retenção = vida do cartão/espaço” | Antes das migrations |
| 3 | Retenção de convites concluídos | Aceitos/expirados/revogados sem prazo | T (segurança) | `token_hash` e e-mails eternos sem função | **Purgar 30 dias após o estado terminal** (todos os status terminais, incl. aceitos — a membership se sustenta sozinha); job pelo índice `(expires_at)`/terminal | Aprovar prazo (30d proposto) | Antes/alongar a migration de convites |
| 4 | Retenção de `mutation_receipts` | Aprovada; formato de `result` e purga pendentes | T/E | Purgar cedo reabre duplicidade em retentativas tardias | **Indefinida inicialmente**, mesma lógica dos tombstones: purga só com prova de quitação; rever junto com o item 5 | Aprovar purga-proibida-por-idade + formato mínimo de `result` (código de desfecho, sem payload) | Antes do endpoint de upload |
| 5 | Retenção de `sync_tombstones` | **Aprovada: indefinida** (1.0.3); proibido purgar por idade | T | Crescimento lento (só exclusões definitivas) | Manter a decisão; monitorar contagem; revisitar só com ack por dispositivo ou bound de offline comprovado | Nenhuma nova — só registrar monitoramento futuro | Contínuo |
| 6 | Limites da retenção da Lixeira | Default 30 aprovado; só `CHECK > 0` especificado | P/T | `0` apaga já; valor absurdo acumula lixo | **`CHECK BETWEEN 1 AND 365`** (recomendado), default 30; manter aviso ao reduzir | Aprovar faixa 1–365 | Antes da migration de `space_settings` |
| 7 | Normalização (etiquetas/e-mails) + equivalência PG×SQLite×cliente | Exigência aprovada; algoritmo em aberto | T/E | Divergência = unicidade furada ou rejeição indevida de duplicidade real | Servidor é a única autoridade: etiquetas = `trim` + colapso de espaços + remover acentos (NFD/unaccent) + `lower`; e-mails = `trim` + `lower` **sem** remover pontos/`+tag`. Cliente só pré-visualiza; o valor do servidor vence. **Experimento obrigatório** de equivalência com casos (ç/ã/acentos, espaços múltiplos, `İ`) antes de fixar | Aprovar o algoritmo proposto | Antes das migrations de labels/invites; experimento na 7.8 |
| 8 | `email` + `normalized_email` | Ambos propostos; decisão pré-migration | T | Manter os dois custa ~nada; um só perde o endereço como informado | **Manter os dois** (original p/ entrega/auditoria, normalizado p/ unicidade) | Aprovar manutenção | Antes da migration de convites |
| 9 | Formato de `cards.color`/`labels.color` | `text` livre, formato pendente | P/T | Strings arbitrárias viram dívida visual/validação | **Hex `#RRGGBB` normalizado no servidor + CHECK regex**; paleta do cliente constroi a partir dele | Aprovar hex (ou tokens nomeados) | Antes das migrations |
| 10 | Hash de tokens de convite | “Somente hash com salt” aprovado; algoritmo pendente | T (segurança) | Hash fraco em token de baixa entropia vazaria; token aqui é de alta entropia | Token aleatório de 32 bytes (base64url no e-mail); persistir **SHA-256 hex** (entropia alta dispensa KDF lento; comparação em tempo constante no servidor) — alternativa Argon2id se houver requisito extra | Aprovar SHA-256+token de 256 bits | Antes da migration de convites |
| 11 | Limites textuais | POC fixou nome 120, título 200, body 20000; demais abertos | T | Payloads gigantes via sync; abusos acidentais | Adotar a tabela da Seção 3.2 como proposta (reutiliza os limites da POC onde existem) | Aprovar a tabela de limites | Antes das migrations |
| 12 | Visibilidade de convites | Pendente no `AGENTS.md` §20 | P (privacidade) | Membros não enxergam convites que qualquer um pode criar; ou vazam e-mails demais | **Membros do espaço enxergam** e-mail/status/validade/criador dos convites do seu espaço, **nunca** `token_hash`; não-membros nada | Aprovar visibilidade a membros | Antes das RPCs de convite |
| 13 | Recibos: estrutura × integração ao upload | Mecanismo aprovado e protótipo validado em PG puro; mapeamento op→recibo não provado no SDK real | T/E | **Risco concreto:** se o id da transação do PowerSync for contador local por dispositivo, dois aparelhos do mesmo usuário colidem na PK `(actor, operation_id)` e o segundo é falsamente deduplicado | **Experimento de integração primeiro** (descobrir a identidade da operação no SDK 2.7.2); se não houver id global estável, derivar `operation_id` de hash do conteúdo da transação+ator ou gerar UUID por operação na camada de escrita — decidir com o dado do experimento. `result` mínimo (só código de desfecho); sem `operation_type` e sem FK de `actor_id` até prova em contrário | Aprovar a investigação como porta da implementação do upload | 7.9 (integração), antes do endpoint |
| 14 | Rejeição seletiva / quarentena | Contrato oficial conhecido (2xx+`complete()` p/ permanente; exceção bloqueia a fila); UX/quarentena em aberto | T/E | Erro de classificação trava a fila FIFO do dispositivo | Permanente (validação/tombstone/autorização) ⇒ 2xx com motivo + `complete()`; transitório ⇒ exceção/retry. Quarentena = **dead-letter só no servidor** (diagnóstico, sem UI no MVP); motivo genérico ao cliente conforme §7.1 | Aprovar a política + dead-letter mínima | Endpoint de upload (7.9+) |
| 15 | Assinaturas das RPCs de exclusão definitiva | Comportamentos aprovados; nomes/assinaturas pendentes | T | Sem contrato, cada caminho inventa um | **Proposta para aprovação:** `delete_card_permanently(p_card_id uuid, p_also_delete_calendar_event boolean DEFAULT false)`, `empty_trash(p_space_id uuid)`, `delete_space(p_space_id uuid)` — todas `SECURITY DEFINER`, ator de `auth.uid()`, tombstone+DELETE atômicos; o parâmetro de calendário só ganha efeito pós-integração com Google | Aprovar nomes/assinaturas | Antes das RPCs |
| 16 | Tombstones no upload real (corrida criação×exclusão) | Desenho aprovado (locks §3.6); **não executado** em PG nem no PowerSync | E | O desenho pode falhar em detalhe (ordem de locks, FK implícita) só detectável executando | Repetir a matriz 7.4/7.5 em PG descartável (7.8) e depois em endpoint+PowerSync de teste (7.9), incl. ordem inversa de A4 | Nenhuma decisão nova; executar os experimentos | 7.8/7.9 |
| 17 | Inserções em cartão arquivado/Lixeira | Edição em `trash` rejeitada (aprovado); arquivado em aberto | P | Comentário em arquivado ressuscita? Edição em arquivado quebra a semântica de Arquivo? | **Arquivado comporta-se como ativo** para conteúdo/comentários (só sai de Mural/Prioridades); **Lixeira rejeita toda mutação** exceto restaurar — assimetria simples e coerente com a tela Arquivo poder abrir comentários | Aprovar a assimetria | Antes do upload |
| 18 | Unicidade operacional do `updated` | Comportamento aprovado; prova depende do upload real (item 13) | E | Multi-campo virar N atividades se o endpoint processar por campo | Endpoint processa por **operação lógica** (transação da fila), nunca por campo; provar em integração com edição multi-campo, retentativa e ops distintas | Nenhuma decisão nova; validar | 7.9 |
| 19* | Exclusão de conta (Auth) — já na Seção 12, fora dos 18 | Procedimento pendente; FKs `RESTRICT` em autoria/criação | P/T | Conta não pode sumir sem resolver autoria histórica | Adiar para depois do MVP registrando: exclusão de conta é operação de backend fora do app, com anonimização de `profiles` e transferência/exclusão de espaços criados decidida caso a caso — **não** prometer autosserviço no MVP | Registrar o adiamento | Pós-MVP |

\* Item adicional da Seção 12 não listado no encargo, incluído por completude.

## 2. Estratégia de ambientes (decisão registrada; criação fora de escopo)

| Ambiente | Finalidade | Situação |
|---|---|---|
| `Mural-teste` | Preservar a POC e os experimentos já realizados | Existente; **manter** (não receber as migrations definitivas) |
| `Mural-Desenvolvimento` | Implementação de migrations, RLS, RPCs, Sync Streams e testes | **Criar futuramente** (fora desta tarefa), com instância PowerSync correspondente |
| `Mural-Produção` | Ambiente definitivo dos usuários | **Criar somente após validação** em Desenvolvimento |

Desenvolvimento e produção terão credenciais, configurações e dados
independentes; produção recebe as **mesmas migrations testadas** (via
histórico versionado), nunca cópia manual do banco experimental. Até lá, a
autorização vigente continua a do `AGENTS.md` §19.2 (desenvolvimento:
`Mural-teste` + `Mural-POC/Development`, ambientes da POC).

## 3. Recomendações detalhadas

### 3.1 Itens que recomendo fechar por decisão simples (baixo custo, alto destravamento)

Itens 6 (faixa 1–365), 8 (manter os dois e-mails), 9 (hex `#RRGGBB`),
12 (membros veem convites sem hash), 15 (assinaturas propostas) e 17
(arquivado≈ativo; lixeira bloqueada) combinados destravam todas as
migrations exceto convites/normalização. Nenhum exige experimento prévio.

### 3.2 Tabela de limites textuais proposta (item 11)

| Campo | Limite proposto | Base |
|---|---|---|
| `spaces.name` | 120 (já aprovado) | POC |
| `cards.title` | 200 (já aprovado) | POC |
| `cards.body` | 20.000 | POC |
| `comments.body` | 10.000 | Novo — ordem de grandeza de recado |
| `labels.name` | 60 | Novo — filtro curto por natureza |
| `items.text` / `card_links.description` / `card_events.notes|location` | 2.000 / 2.000 / 2.000 | Novo |
| `profiles.display_name` | 120 | Alinhado a `spaces.name` |

### 3.3 Segurança/privacidade primeiro

Itens 3, 10, 12 e 19 devem ser lidos juntos: convites são o único dado com
e-mail de terceiro; hash forte + visibilidade restrita a membros + purga de
terminais minimizam a superfície. Nenhuma recomendação aqui introduz token
em claro persistido ou leitura cruzada de convites.

### 3.4 O risco técnico central é o item 13 (não o desenho)

Recibos e tombstones estão aprovados como mecanismo; o que falta provar é
**como a operação lógica é identificada no upload real**. Se o identificador
da transação do SDK for sequencial por dispositivo, a PK `(actor,
operation_id)` colide entre aparelhos do mesmo usuário — falsos positivos
de dedupe. Por isso a sequência (§5) coloca um experimento de integração
**antes** de qualquer endpoint: ele decide entre id de transação, hash de
conteúdo ou UUID gerado na escrita. Até lá, item 18 (um `updated` só) e a
matriz de locks (item 16) permanecem “especificados, não validados”.

### 3.5 Experimentos necessários (resumo)

1. **PG descartável (7.8):** matriz de locks da §3.6 (paralelismo KEY SHARE,
   serialização por cartão, corrida criação×tombstone com advisory,
   exclusão de espaço×criação, ordem inversa de A4/A5), equivalência de
   normalização PG×amostra de cliente.
2. **Integração PowerSync (7.9):** identidade da operação no SDK 2.7.2,
   rejeição 2xx+`complete()` com rollback e desbloqueio da fila, recibo
   pós-revogação sem vazamento, um-`updated`-por-operação multi-campo,
   tombstones invisíveis na réplica.
3. **PWA real (fase de implementação):** revogação, logout/troca de conta em
   sincronização, offline prolongado, multi-aba, persistência após reabrir —
   inalterado desde a POC.

## 4. Decisões que ainda dependem do usuário

1. **Produto:** dispensa adiada (item 1); retenção de `card_activity` =
   vida do cartão (2); limites da Lixeira 1–365 (6); cor hex (9);
   visibilidade de convites a membros (12); arquivado≈ativo × lixeira
   bloqueada (17); adiamento do procedimento de exclusão de conta (19).
2. **Segurança:** purga de convites em 30 dias (3); SHA-256 com token de
   256 bits (10); tabela de limites textuais (11).
3. **Técnicas:** manter `email`+`normalized_email` (8); assinaturas das
   RPCs de exclusão (15); formato mínimo de `result` e purga indefinida
   inicial de recibos (4/13); dead-letter só no servidor (14).
4. **Experimento-gate:** a escolha do identificador de operação (item 13)
   depende do resultado da 7.9 — não decidir antes do dado.

## 5. Proposta de sequência das próximas tarefas

| Tarefa | Escopo | Sai com |
|---|---|---|
| **7.7 — Decisões de produto/técnica** | Aprovar os itens da Seção 4 (documental) | Pendências de decisão zeradas ou explicitamente adiadas por escrito |
| **7.8 — Experimentos PG** | Matriz de locks §3.6, normalização, ordem inversa A4/A5 em PG descartável | Relatório com PASS/FAIL por mecanismo |
| **7.9 — Integração PowerSync** | Identidade da operação, rejeição 2xx, recibos/tombstones contra instância de teste | Decisão do item 13 + evidência de fila/rollback |
| **8.0 — Ambientes** | Criar `Mural-Desenvolvimento` (+ instância PowerSync) sob autorização específica | Ambiente limpo p/ migrations |
| **8.x — Implementação** | Migrations do contrato v1.0.3+decisões, RLS/RPCs, publicação/streams, endpoint de upload — incremental, com testes negativos e concorrentes | Banco de desenvolvimento validado |

**Recomendação objetiva para a 7.7:** tarefa curta, só de decisões,
fechando os itens 1, 2, 3, 6, 8, 9, 10, 11 (tabela), 12, 14, 15 e 17 —
nenhum exige experimento prévio; os itens 7, 13, 16 e 18 saem
explicitamente como “decidir após 7.8/7.9”.

## 6. Correções editoriais aplicadas nesta tarefa

- D6 da especificação não trata mais tombstones como pendentes (aprovados na
  1.0.3; pendentes são dispensa/retenções e a integração real).
- §2.15 da especificação não descreve mais `sync_tombstones` como proposta
  pendente (remete ao desenho aprovado §2.16).
- Seção 12 (Retenções) não lista mais tombstones como período a definir —
  retenção indefinida aprovada; recibos seguem com política própria pendente.
- Status não mistura mais aprovação do desenho com implementação: contrato
  “especificado/aprovado conceitualmente” × “implementação/validação real
  pendentes” separados, inclusive nos itens de recibos/tombstones.
- Sem bump de versão: correções só editoriais, sem mudança de decisão.

## 7. Resumo do que foi e do que não foi alterado

- **Criado:** este relatório.
- **Alterado (editorial/coerência):** `AGENTS.md`, `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`,
  `docs/STATUS_IMPLEMENTACAO.md`, `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md`
  (sem bump; versão segue 1.0.3) — incluindo o registro da estratégia de
  ambientes (`Mural-teste` manter / `Mural-Desenvolvimento` futuro /
  `Mural-Produção` só após validação, credenciais e dados independentes).
- **Não alterado:** nenhum código, migration, schema, RLS, RPC, publicação,
  Sync Stream, projeto Supabase, instância PowerSync, credencial ou variável
  de ambiente; nenhum SQL executado; nenhum commit. Nada foi declarado
  validado além do escopo já evidenciado nos relatórios anteriores.
