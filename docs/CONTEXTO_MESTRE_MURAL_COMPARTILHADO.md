# Contexto mestre — Mural Compartilhado

**Última consolidação:** 13/12/2026  
**Status:** documento de referência do projeto; decisões e validações estão separadas explicitamente.

> Este documento consolida o contexto conhecido do projeto. Não substitui o código, as migrações, o `AGENTS.md` nem evidências de testes. Quando houver divergência, prevalecem o estado real do repositório e as decisões mais recentes aprovadas.

## 1. Visão do produto

Mural Compartilhado é um PWA para organizar cartões compartilhados em espaços independentes. É um mural colaborativo, não um mensageiro.

Navegação principal:
1. Mural
2. Prioridades
3. Arquivo
4. Ajustes

Múltiplos espaços existem desde a primeira versão. Cada espaço tem dados isolados e pode ser alternado na interface.

### Tipos de cartão
- **Texto/Anotação:** título e conteúdo livre.
- **Lista:** título e itens marcáveis/reorganizáveis.
- **Link:** URL, título, descrição opcional e provedor identificado pela URL; sem prévia avançada no MVP.
- **Evento:** título, data/horário, localização opcional e observações.

Não haverá upload/armazenamento próprio de documentos no MVP. Um arquivo do Drive será representado por um cartão Link; permissões permanecem no Drive e não haverá integração com a API do Drive no MVP.

## 2. Decisões funcionais consolidadas

### 2.1 Eventos e fuso horário
- Fuso configurável em Ajustes por espaço e compartilhado entre membros.
- `spaces.timezone` guarda timezone IANA; padrão inicial é o fuso de quem cria o espaço.
- Evento com horário: `starts_at`, `ends_at` (`timestamptz`); término opcional.
- Evento de dia inteiro: `start_date`, `end_date` (`date`), com data final inclusiva.
- Exibição usa o fuso do espaço. Alterar o fuso não altera os instantes já salvos.
- Exemplo de fuso: `America/Cuiaba`.

### 2.2 Listas
- Lista pode ter zero ou mais itens.
- Itens podem ser adicionados, editados, marcados/desmarcados e reordenados.
- Itens marcados continuam visíveis; marcar todos não arquiva automaticamente.
- Exclusão de item é definitiva após sincronização.
- Excluir o cartão Lista remove seus itens.
- Em reordenação concorrente, vence a última ordem completa processada pelo servidor.

### 2.3 Etiquetas
- Opcionais, múltiplas e compartilhadas por espaço.
- Membros podem criar, renomear, colorir, reordenar e excluir.
- Excluir etiqueta remove associações, não cartões.
- Cartões preservam etiquetas ao arquivar/mandar à Lixeira.
- Busca pode filtrar por etiqueta.
- Nomes únicos por espaço, ignorando caixa e acentos.

### 2.4 Comentários
- Comentários pertencem a cartões, com autor e data/hora, em ordem cronológica crescente.
- Qualquer membro comenta; comentários são imutáveis (sem edição) e somente o autor pode excluir o próprio, sem gerar atividade nem alterar `last_activity_at` (decisão 1.0.2).
- Sem respostas encadeadas.
- Comentários acompanham o cartão ao arquivar, enviar à Lixeira e restaurar.
- Exclusão definitiva do cartão remove comentários.
- Novo comentário altera `last_activity_at`, mas não `updated_at`.

### 2.5 Arquivo e Lixeira
- Estados: `active`, `archived`, `trash`.
- Arquivar remove o cartão do Mural/Prioridades, preservando conteúdo.
- Lixeira recuperável por 30 dias; retenção configurável por espaço.
- Restaurar preserva conteúdo, etiquetas, comentários, cor, prioridade, fixação e estado anterior.
- Exclusão definitiva remove cartão, complementos e comentários.
- Limpeza automática ocorre após expirar retenção.
- Esvaziar Lixeira manualmente remove cartões, mas mantém eventos externos do Calendar.
- Integração futura com Calendar: arquivar/Lixeira/restaurar/limpeza automática não altera evento externo. Exclusão definitiva individual manual pergunta se também deve excluir o evento Calendar; exclusão em massa mantém o evento. Nunca excluir externamente de forma silenciosa.

### 2.6 Busca
- Busca apenas no espaço atual, ignorando caixa e acentos.
- Texto: título/conteúdo; Lista: título/itens; Link: título/descrição/URL; Evento: título/descrição/observações/localização.
- Filtros combináveis por tipo, etiqueta e estado.
- Arquivados/Lixeira aparecem apenas nos contextos próprios, não na busca normal do Mural.
- Comentários e nomes de etiquetas não são pesquisáveis como texto no MVP; etiqueta funciona como filtro.

### 2.7 Notificações
- Sem push ou e-mail no MVP.
- Indicadores visuais de alterações de outros participantes e atualização automática quando conectado.
- Avisos internos para convites, erros de sincronização e ações importantes.
- A Entrada (Seção 2.8) é a seção pessoal dessas alterações de outros participantes, sem criar push, e-mail ou central de notificações.

### 2.8 Entrada e atividades dos cartões — modelo conceitual aprovado

- A Entrada é uma seção pessoal que apresenta acontecimentos dos espaços compartilhados, permitindo identificar novos cartões, cartões editados e cartões que receberam novos comentários. Destaca acontecimentos de outros participantes, não ações do próprio usuário; o histórico permanece disponível mesmo depois de visualizado.
- `card_activity` (nova tabela conceitual aprovada): acontecimentos compartilhados dos cartões. Campos conceituais: `id`, `space_id`, `card_id`, `actor_id`, `activity_type`, `comment_id` (opcional), `created_at`. Tipos iniciais: `created`, `updated`, `commented`.
- `user_activity_state` (nova tabela conceitual aprovada): acompanhamento individual dos acontecimentos. Campos conceituais: `user_id`, `activity_id`, `seen_at`, `dismissed_at` reservado (dispensa adiada pós-MVP por decisão 7.7, sem comportamento). PK composta `(user_id, activity_id)`; ausência de registro = ainda não visualizado. O estado é individual e sincronizado entre dispositivos do mesmo usuário.
- Regras aprovadas: cada acontecimento é registrado independentemente; o autor não recebe a própria ação como novidade; visualizar um acontecimento não marca outros do mesmo cartão; a Entrada conserva visualizados; visualização e dispensa são conceitos diferentes; histórico compartilhado, leitura individual; criação confiável e vinculada à operação de origem, sem inserções arbitrárias do cliente.
- A proposta anterior `card_views` foi **substituída** por `card_activity` + `user_activity_state` e não permanece como alternativa vigente ou modelo concorrente em avaliação.
- **Não implementadas nem migradas.** Contagem conceitual ampliada: 12 tabelas anteriores + 2 novas = 14. As contagens reais implementadas no Supabase e publicadas nas Sync Streams não mudam (seguem 3, da POC).
- Detalhamento consolidado no contrato relacional v1.0 (`ESPECIFICACAO_TECNICA_CONSOLIDADA.md` 1.1.0, com as decisões da Tarefa 7.7): índices/constraints, FKs/cascatas, RLS, Sync Streams/filtros por usuário, criação transacional e paginação; `mutation_receipts` e `sync_tombstones` aprovadas como auxiliares backend-only (idempotência e anti-ressurreição; fora das 14 conceituais e das 13 sincronizadas; tombstones com retenção indefinida e matriz de locks refinada). Permanecem pendentes, sem decisões inventadas: decisões foram aprovadas na 7.7 (dispensa adiada pós-MVP; retenções de atividades/convites/recibos/tombstones definidas); restam as validações reais (integração de recibos+tombstones ao upload, equivalência de normalização, locks no upload real).

### 2.9 Espaços e participantes
- Convites por e-mail, validade de 7 dias.
- Qualquer membro pode convidar; somente criador remove participantes; membro não remove criador.
- Criador não sai sem transferir propriedade ou excluir o espaço.
- Qualquer membro altera configurações compartilhadas.
- Criar espaços, enviar convites e gerenciar participantes exige conexão.
- `space_members` é a fonte de autorização.

## 3. Arquitetura e tecnologia

### Stack escolhida
- React, TypeScript, Vite e ESLint.
- Supabase Auth + PostgreSQL; sem Supabase Storage no MVP.
- PowerSync para SQLite local, fila de escritas e sincronização offline-first.
- PWA/service worker.
- Google Calendar é integração futura, posterior à validação do núcleo offline.
- OpenCode como agente de implementação.

### Restrições de custo e hospedagem
- Meta operacional: R$ 0/mês, aceitando limitações de planos gratuitos.
- Supabase Free + PowerSync Cloud Free + Vercel Hobby para uso pessoal/não comercial, sujeito aos limites e termos vigentes.
- Supabase Free pode pausar por inatividade; PowerSync Cloud Free pode ter limites/desprovisionamento. Manter backups manuais.
- Região São Paulo preferida, condicionada à compatibilidade.
- Não criar contas, projetos, contratar serviços ou alterar infraestrutura sem aprovação explícita.

### Segurança e API
- Edge Function/servidor deve validar JWT do usuário, RLS e transações.
- Nunca usar `service_role` no browser.
- `space_members` é fonte de autorização; RLS e Sync Streams devem manter a mesma regra.
- PowerSync Replicator pode operar com `BYPASSRLS`; Sync Streams são essenciais para impedir download de dados de outros espaços.

## 4. Modelo de dados conceitual

Modelo conceitual ampliado com 14 tabelas (12 do modelo anterior + 2 novas da Entrada, aprovadas conceitualmente e ainda não implementadas nem migradas; as contagens reais no Supabase/Sync Streams seguem 3, da POC):
1. `profiles`: id, display_name, avatar_url, created_at
2. `spaces`: id, name, created_by, timezone, created_at
3. `space_members`: space_id, user_id, role, joined_at
4. `space_settings`: space_id, retenção da Lixeira e preferências
5. `space_invites`: id, space_id, email, token hash, validade, criador, estado (backend only; não sincronizar via Sync Stream)
6. `cards`: id, space_id, type, title, body, state, previous_state, prioridade, fixação, cor, autor e timestamps
7. `card_list_items`: id, card_id, space_id, texto, marcado, posição
8. `card_links`: card_id, space_id, URL, provedor e descrição; sem título próprio — o título fica exclusivamente em `cards.title`
9. `card_events`: card_id, space_id, starts_at/ends_at ou start_date/end_date, localização e observações
10. `labels`: id, space_id, nome, cor, posição
11. `card_labels`: card_id, label_id, space_id
12. `comments`: id, card_id, space_id, autor, conteúdo e timestamps
13. `card_activity` (NOVA, conceitual aprovada — Entrada): id, space_id, card_id, actor_id, activity_type (`created`/`updated`/`commented`), comment_id opcional, created_at
14. `user_activity_state` (NOVA, conceitual aprovada — Entrada): user_id, activity_id, space_id (FK composta para `card_activity`, v1.0.1), seen_at NOT NULL do servidor, dismissed_at previsto/reservado; PK composta `(user_id, activity_id)`; ausência de registro = acontecimento ainda não visualizado

Regras estruturais:
- Tabelas específicas para Lista/Link/Evento, sem JSONB para esses complementos.
- `cards.body` armazena o texto da anotação.
- Sem tabela de arquivos/Storage no MVP.
- UUIDs gerados no cliente para permitir criação offline.
- `space_id` duplicado nas tabelas filhas para reforçar isolamento.
- FKs compostas para evitar referências cruzadas entre espaços.
- Cada cartão tem um tipo e exatamente um complemento quando aplicável; consistência garantida por transação/constraints/triggers.
- Timestamps autoritativos gerados no servidor.
- Exclusão lógica para estados; exclusão física apenas na exclusão definitiva.
- As 12 primeiras tabelas são a referência histórica aprovada antes da decisão da Entrada; `card_activity` e `user_activity_state` (Seção 2.8) são as 2 novas tabelas conceituais aprovadas, totalizando 14 no modelo ampliado. O contrato relacional v1.0 especifica campos/tipos, restrições, índices, exclusão/retenção, autorização e sincronização das 14 (incl. `card_activity` por espaço e `user_activity_state` só do próprio usuário); nada disso está implementado/migrado além da POC, e as contagens reais no Supabase/Sync Streams permanecem 3. A antiga proposta `card_views` foi substituída e não integra o modelo.

## 5. Offline, sessão e sincronização

### Operações offline
- Consultar/criar/editar cartões, itens de lista, etiquetas e eventos offline; criar comentários offline (imutáveis após publicados; só o autor exclui); sincronizar depois.
- Criar espaço, enviar convites e gerenciar participantes somente online.
- Mostrar estado offline, operações pendentes e erros de sincronização.

### Sessão e revogação
- Se a sessão expirar offline, manter dados locais e permitir alterações locais; suspender sincronização até renovar autenticação.
- Quando a revogação de acesso for detectada, remover dados locais daquele espaço e descartar operações pendentes não autorizadas daquele espaço. Outros espaços permanecem.
- Dispositivo offline não recebe revogação até reconectar; dados locais podem continuar visíveis offline. Não prometer remoção remota imediata.
- Na POC 2, a remoção dos dados da réplica local foi comprovada após a sincronização da revogação. O descarte de operações pendentes e o caso de dispositivo offline continuam pendentes.
- Na Tarefa 4, o download/leitura filtrada por usuário foi validado no PWA real em 13/12/2026 (ver Seção 8); revogação no PWA real, logout/troca de conta em situações de sincronização e operações offline pendentes seguem pendentes e não devem ser confundidos com a POC no Sync Test.
- Logout/troca de conta limpa dados locais associados à conta antes de abrir outra.

### Conflitos
- LWW por campo; sem aviso de conflito.
- Vencedor é a última alteração aceita/processada pelo servidor, não o relógio do dispositivo.
- Campos diferentes são preservados.
- Itens diferentes de lista são preservados; mesmo item/campo usa LWW.
- Reordenação de lista: última ordem completa vence.
- Comentários simultâneos preservam ambos; são imutáveis (sem edição/LWW); somente o autor exclui o próprio.
- Associações de etiquetas são independentes; excluir etiqueta remove associações, não cartões.
- Estados `active`/`archived`/`trash` são protegidos; não usar LWW cego em transições.
- Edição offline atrasada de cartão na Lixeira é rejeitada, não restaura.
- Exclusão física exige tombstone ou mecanismo equivalente para impedir recriação por operações antigas.
- Reenvios são idempotentes por operation ID.
- Falhas permanentes não podem travar fila indefinidamente; devem produzir erro recuperável, sem descarte silencioso.
- Servidor valida espaço, autor, propriedade, permissões e invariantes.
- Detalhes de versões/tombstones/rejeição seletiva no PowerSync ainda exigem validação específica.

## 6. Google Calendar — futuro

- Uma agenda compartilhada por espaço.
- Fluxo unidirecional Mural → Calendar.
- Criar/editar cartão Evento cria/atualiza compromisso.
- Guardar ID remoto e usar operações idempotentes.
- Modelo de autenticação (conta designada vs service account) ainda pendente.
- Calendar só depois de validar o núcleo offline.
- Se integração falhar, exibir pendência/erro; nunca simular sucesso.

## 7. Backup e recuperação

- Backup semanal.
- Retenção: 4 semanais + 3 mensais; mensais selecionados entre os semanais, sem cópias extras.
- Duas cópias: armazenamento local e HD/pendrive externo.
- Criptografia externa (LUKS e pacote individual age ou equivalente).
- Lembrete manual no Mural; backup não é automático.
- Teste de restauração trimestral em ambiente separado.
- Backup adicional antes de migrações.
- Nunca guardar senhas, access/refresh tokens ou sessões nos backups.
- Inventário mínimo criptografado de contas (IDs, e-mails e associações) para reconstrução.
- Segredos administrativos/chaves em gerenciador de senhas separado.
- Exportar estrutura/dados/papéis e inventário Auth; conferir integridade, criptografar e fazer duas cópias.
- `supabase db dump` padrão exclui `auth`; restauração Auth exige procedimento especial (recriar contas/resetar senha/reconvidar/mapear IDs). Não copiar tabelas internas Auth manualmente.

## 8. Ambiente e implementação existente

### Ambiente local
- Fedora 45 x86_64.
- Node v22.23.4, npm 10.9.9, Git 2.56.1, OpenCode v2.5.1.
- Repositório local: `~/Projetos/mural-compartilhado`.
- Git local, branch `main`, sem remoto conhecido.
- Commit inicial: `b450720629504f809e59d1ed5db6c49e1e44bcb6` — `chore: prepara fundação técnica do Mural Compartilhado`.

### Etapa 1 — fundação
- React + TypeScript + Vite.
- Quatro rotas principais.
- AppShell responsivo, tokens CSS e temas.
- TypeScript strict, ESLint, Vitest/Testing Library.
- Build, lint e typecheck passaram; 5 testes.

### Etapa 2 — POC PowerSync local
- `@powersync/web@2.7.2`.
- `SimpleOpfsVFS`, OPFS explícito.
- `useWebWorker: true`, `enableMultiTabs: true`.
- Sem `vfs: 'auto'` e sem fallback para memória.
- Tabela temporária `test_records` com `localOnly: true`.
- Rota `/diagnostico-persistencia` em Ajustes.
- Build/lint/typecheck passaram; 13 testes.
- jsdom não implementa OPFS; testes cobrem detecção/erros, não SQLite real.

### Validação Android
- Android Chrome real validou OPFS, Worker, contexto seguro e persistência após refresh, reabrir guia e reabrir Chrome.
- `navigator.storage.persist()` foi negado; navegador pode descartar dados sob pressão de armazenamento.

### HTTPS local
- mkcert e certificado LAN para `192.168.0.66`, localhost e 127.0.0.1.
- Certificado informado como válido até 11 Mar 2029; CA confiada no Android.
- `MURAL_HTTPS=1`; comando `npm run dev:lan`.
- `.cert/` está no `.gitignore`; não versionar chave privada nem CA privada.
- HTTPS LAN é conveniência de desenvolvimento, não requisito de produção.

### Roteamento/base
- Vite base `/mural/`; `src/app/routing.ts` usa `BASENAME`; React Router basename.
- `/` redireciona 302 para `/mural/`; `/mural/` 200; deep route `/mural/prioridades` 200; favicon 200.
- `/mural` sem barra final retornou 404.
- Produção em raiz vs `/mural/` continua pendente.

### Tarefa 4 — consulta reativa de espaços e validação real (13/12/2026)

- Concluído e validado: consulta reativa de espaços, `SpacesProvider`, estado global do espaço selecionado, `SpaceSwitcher` funcional, `MuralPage` identificando o espaço atual e diagnóstico local apenas em desenvolvimento.
- API utilizada: `getAll` e `watchWithCallback` do `@powersync/web` 2.7.2.
- Testes automatizados: 118 testes em 17 arquivos aprovados; typecheck, lint e build aprovados.
- Usuário A (UUID `46622739-7849-4ac8-938b-42292acbd320`): SQLite OPFS com `spaces: 2`, `space_members: 2`, `cards: 2`; espaços `POC - Compartilhado` e `POC - Privado A`; PowerSync `synced`, `hasSynced = true`, ambos no seletor e alternância funcionando.
- Usuário B (UUID `4e24eff8-cd81-446a-af06-ed481865783f`): inicialmente sem nenhum espaço. Associação de teste direta no Supabase `Mural-teste` (operação administrativa, sem fluxo de convites; não é funcionalidade do app nem RPC de convite) ao espaço `POC - Compartilhado`, papel `member`. Depois: `spaces: 1`, `space_members: 2`, `cards: 1`; `synced`/`hasSynced = true`; somente o espaço compartilhado, seletor atualizado sem recarregar a página, e A manteve os dois espaços.
- Conclusão: isolamento por usuário e filtragem de espaços autorizados validados no PWA real, no escopo download-only das três tabelas da POC.
- Persistência nesta validação: `navigator.storage.persist()` concedido, OPFS ativo/acessível e Web Worker disponível. Fechar e reabrir completamente o navegador para confirmar os dados continua pendente — não declarar validada.
- Pendentes: revogação no PWA real; logout/troca de conta em situações de sincronização; operações offline pendentes; criação/edição com upload.

### Validação experimental PostgreSQL — Tarefa 7.2 (13/12/2026)

- Ambiente descartável local (PostgreSQL 16.16 via Podman, já removido; dados fictícios) exercitou os mecanismos `[REC-V1]` da especificação v1.0.1: **50 PASS, 1 FAIL demonstrado (O1 ingênuo) e O2 inconclusivo**, com sessões concorrentes independentes. Scripts em `tools/validation/postgres-v1.0.1/`; relatório completo em `docs/RELATORIO_VALIDACAO_POSTGRESQL_TAREFA_7_2.md`.
- Achado principal: a matriz de estados de cartões está semanticamente certa, mas sua codificação em CHECK precisa ser null-safe (`IS NOT DISTINCT FROM`) — incorporado à especificação v1.0.2 (Tarefa 7.3), junto com `mutation_receipts` aprovada, serialização de `labels.position`, proteção de `seen_at` e comentários imutáveis (O2 resolvida por produto); o refinamento/aprovação de `sync_tombstones` foi consolidado na 1.0.3 (Tarefa 7.5).
- Isso **não** implementa o modelo de 14 tabelas nem promove `[REC-V1]` a aprovado por si só: Supabase/PowerSync/código intactos, pendências preservadas (dispensa, retenções, integração/validação real do upload com recibos+tombstones aprovados).

### Estratégia de ambientes (decisão atual, 15/12/2026 — substitui a registrada na Tarefa 7.6)

- `Mural-teste`: **ambiente ativo de desenvolvimento** (reutilizado). A POC já realizada permanece preservada como histórico (relatórios, migrations, evidências e decisões); as próximas implementações de schema, migrations, RLS, RPCs, Sync Streams e uploader serão feitas incrementalmente nesse ambiente, mediante autorizações específicas para alterações externas.
- PowerSync: a instância existente `Mural-POC / Development` continua em uso; nenhum novo ambiente será criado para o desenvolvimento.
- **Custo:** meta de R$ 0/mês, priorizando exclusivamente os planos gratuitos e respeitando seus limites e termos; sem contratar serviços, alterar planos ou assumir custos adicionais.
- `Mural-Produção`: projeto independente, a criar somente após a validação do desenvolvimento e autorização específica. Desenvolvimento e produção terão credenciais, configurações e dados independentes; produção recebe as migrations versionadas e validadas em desenvolvimento, nunca cópia manual do banco experimental.
- O projeto Supabase `Nós` permanece absolutamente fora do escopo.

### Experimentos de concorrência e normalização — Tarefa 7.8 (13/12/2026)

- Matriz de locks da especificação (§3.6) executada em PostgreSQL 16.16 descartável com sessões independentes: **11/11 PASS** (paralelismo `KEY SHARE`, serialização por cartão, criação×exclusão nas duas ordens, exclusão de espaço×criação, massa×item tardio, ordens inversas de A4/A5, dupla exclusão, rollback duplo) e nenhum deadlock. Scripts/logs em `tools/validation/postgres-v1.1.0/`; relatório em `docs/RELATORIO_EXPERIMENTOS_POSTGRESQL_TAREFA_7_8.md`.
- Normalização PG×SQLite×JS comparada em bateria: o candidato com `unaccent` (PG) diverge do NFD-strip em expansões (`ß→ss`, `æ→ae`, `œ→oe`, fullwidth→ASCII) e o `lower()` nativo do SQLite é ASCII-only. Recomendação registrada (servidor autoridade com `unaccent`; cliente só prévia; e-mails `lower+trim` sem strip) — **algoritmo não aprovado**; especificação não alterada.
- Ambiente removido; Supabase/PowerSync/código intactos. Próximo gate experimental: Tarefa 7.9 (integração com o upload real).

### Itens temporários a remover somente após validação
- `/diagnostico-persistencia`, `test_records`, `src/persistence-poc/`.
- Não remover antes de persistência/sincronização reais estarem implementadas e validadas.

## 9. Provas técnicas

### POC 1 — persistência local
**Validado em dispositivo:** OPFS/Worker/contexto seguro e persistência entre reaberturas do Chrome Android.  
**Limitação:** `navigator.storage.persist()` negado; armazenamento local não é backup garantido.  
**Limitação de testes:** jsdom não executa SQLite OPFS real.

### POC 2 — revogação Supabase + PowerSync

Objetivo: demonstrar que remover um participante de um espaço revoga os dados daquele espaço sem afetar os demais membros, incluindo a remoção dos dados já replicados localmente após a sincronização.

Escopo executado: `spaces`, `space_members` e `cards`; RLS e políticas; RPC transacional `public.create_space(text)`; publicação PostgreSQL `powersync`; Sync Streams em edition 3; testes SQL T01–T13.

#### Estado anterior à execução (histórico)

Em 11/12/2026, antes da execução, o registro era:

- arquivos de migração, testes SQL, YAML e README preparados e revisados estaticamente;
- nenhum SQL executado, nenhuma migração aplicada;
- nenhum role `powersync_role` criado;
- nenhum projeto/instância PowerSync configurado;
- nenhuma dependência adicional instalada;
- `.env.local` não alterado;
- nada commitado.

Esse histórico é mantido para rastreabilidade. O estado atual está descrito abaixo.

#### Correções incorporadas antes da execução

- RPC cria espaço e owner na mesma transação, derivando o usuário de `auth.uid()`.
- Sem INSERT direto em `spaces`; criação somente pela RPC.
- `space_members`: INSERT não permite auto-inclusão nem `owner`; sem policy de UPDATE; triggers protegem `space_id`, `user_id` e `joined_at`.
- Owner de funções `SECURITY DEFINER` alinhado ao owner real das tabelas; falha explícita se `FORCE RLS`.
- Privilégios revogados e concedidos explicitamente, incluindo remoção de `TRUNCATE`.
- Publicação restrita às três tabelas, com verificação de `FOR ALL TABLES`, `FOR TABLES IN SCHEMA`, tabelas extras, row filter/lista de colunas e opções de DML.
- Sync Streams usam `space_members` como fonte única de autorização; a comparação é `auth.user_id()` direta, sem `::uuid`, porque o validador oficial rejeita o cast em SQLite.
- Funções de trigger não recebem `EXECUTE` para os roles do cliente.
- Testes incluem RPC, atomicidade, papéis, saída e revogação.

#### Ambiente executado

- Supabase PostgreSQL descartável `Mural-teste`.
- PowerSync Cloud, projeto `Mural-POC`, instância Development.
- Conexão PostgreSQL direta com SSL `verify-full`.
- `powersync_role` e publicação `powersync`.
- Supabase Auth integrado por JWKS; audience `authenticated`; segredo legado HS256 não utilizado.
- Development Tokens habilitados temporariamente para os testes iniciais.
- A limitação de DNS IPv6-only observada localmente não impediu a conexão do PowerSync Cloud com o Supabase.

#### Testes e resultados

- Migração aplicada com sucesso.
- RLS e políticas de autorização testadas.
- Publicação PostgreSQL auditada.
- Sync Streams validadas pelo parser oficial e implantadas.
- Conexão PowerSync ↔ Supabase estabelecida.
- Autenticação testada com Development Token e com JWT real do Supabase Auth.
- B recebeu apenas os dados do espaço compartilhado; o espaço privado de A e seu cartão não foram replicados.
- Após remover B de `space_members`, a sincronização removeu os dados daquele espaço da réplica local de B.
- A manteve seus dois espaços e dados.
- Reinclusão e nova revogação de B reproduziram o comportamento.
- Script de testes SQL executado com sucesso: todos os testes de segurança passaram.

O relatório detalhado está em `docs/RELATORIO_POC_REVOGACAO_POWERSYNC.md`.

#### Limitações e pendências da POC

- A POC usa três tabelas, não o modelo conceitual ampliado de 14 tabelas (12 anteriores + 2 novas da Entrada, estas ainda não implementadas).
- Os testes da POC foram feitos pelo Sync Test do PowerSync, não pela integração final do PWA. A Tarefa 4 (Seção 8) validou posteriormente download/leitura de espaços no PWA real, sem validar revogação, logout/troca de conta em sincronização, operações offline pendentes ou upload nesse aplicativo.
- A remoção dos dados foi comprovada após a sincronização da revogação; dispositivo offline só recebe a atualização ao reconectar.
- O comportamento de escritas offline pendentes no momento da revogação não foi validado.
- Renovação de sessão, logout e troca de conta no aplicativo ainda estão pendentes.
- O comportamento completo de sincronização após falhas de rede não foi validado.
- A integração de escrita do cliente com PowerSync ainda precisa ser implementada e validada.
- Development Tokens devem ser desabilitados antes de qualquer uso em produção.
- Os testes SQL usam harness próprio, não pgTAP; não rodam via `supabase test db` sem adaptação.
- Testes HTTP pela Data API com sessões reais do app ainda não foram feitos; o Sync Test não substitui esse caminho.

**Decisão:** a arquitetura Supabase Auth + PostgreSQL + PowerSync foi aprovada como base técnica para avançar, no escopo testado. A aprovação não cobre o schema definitivo, a integração completa do cliente nem implantação em produção.

## 10. Próximas etapas recomendadas

1. Completar as validações pendentes no PWA real: fechar/reabrir o navegador, revogação, logout/troca de conta em situações de sincronização e operações offline pendentes.
2. Executar os experimentos-gate (7.8 PG: locks/normalização; 7.9 integração: identidade da operação no upload) e só então migrar o modelo de 14 tabelas + as duas auxiliares; `card_views` está substituída e fora do modelo.
3. Implementar e validar o mapa completo de Sync Streams especificado no contrato v1.0.
4. Implementar as regras de leitura, escrita, autorização e revogação especificadas (matriz RLS/RPC/upload).
5. Pesquisar e validar os mecanismos de conflito, tombstones, operações pendentes e rejeição seletiva no PowerSync.
6. Especificar e implementar a escrita offline/upload.
7. Desabilitar Development Tokens antes de qualquer uso em produção.

## 11. Regras de trabalho e colaboração

- O usuário prefere decisões práticas e avanço rápido: tomar decisões técnicas de baixo risco, informar objetivamente e perguntar apenas em pontos sensíveis.
- Não explicar excessivamente cada detalhe.
- Não executar ações externas, criar contas/projetos, contratar serviços, aplicar SQL, alterar segredos ou fazer commits sem autorização explícita.
- Diferenciar sempre: **decidido**, **implementado**, **validado**, **pendente**.
- Não declarar teste/serviço como validado se só houve revisão estática.
- Em caso de divergência, conferir o repositório e arquivos atuais; este documento é referência consolidada, não prova de estado atual do código.

## 12. Atualização — Tarefa 8.3: Fatia A aplicada e Fatia B auditada (16/12/2026)

- **Fatia A aplicada e validada no ambiente autorizado:** a migration `20261215120000_cards_completion_timezone.sql` foi aplicada com autorização explícita no Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`). Estado remoto confirmado: migrations locais/remotas alinhadas nas três versões (`20261211234814`, `20261214210000`, `20261215120000`); RPC `create_space(p_name text, p_timezone text) → uuid`; oito novas colunas em `cards`; quatro espaços com `timezone = 'America/Sao_Paulo'`; oito cartões preservados. `Nós` e `Mural-Produção` não foram acessados nem alterados; nenhum commit/push realizado.
- O histórico anterior (incluindo “migration não aplicada remotamente”) permanece registrado e fica superado por esta atualização cronológica.
- **Fatia B (`card_list_items`) não implementada:** auditoria técnica detalhada em `docs/RELATORIO_ENCERRAMENTO_FATIA_A_PREPARACAO_FATIA_B.md`, cobrindo contrato SQL, RLS/triggers/locks, PowerSync (stream, publicação explícita, schema local, `trackPrevious`), uploader (whitelist, recibo por transação, tombstones, quarentena), reordenação O1, interface e estratégia de testes, além da análise de D2/D3/D4, matriz de dependências/critérios de aceite e decisões pendentes. A especificação técnica v1.1.0 não foi alterada.

## 13. Atualização — Tarefa 8.3, Fatia B: Entrega 1 local concluída (16/12/2026)

- **Implementação SQL local:** migration `supabase/migrations/20261216120000_card_list_items.sql` (581 linhas, SHA-256 `d04e938cddc2f0e9ed265b6129edf6814455b92616b6b6f4ed5f53c2ee71cae5`) com `public.card_list_items` conforme §2.7 (PK UUID sem default, FK composta `(card_id, space_id) → cards(id, space_id) ON DELETE CASCADE`, `UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED`, CHECK de texto/posição, índice por `space_id`), triggers de imutabilidade (`id/card_id/space_id/created_at`), `updated_at` do servidor, pai obrigatoriamente `type='list'`, posição inicial `MAX+1` sob lock do cartão (posição do cliente não autoritativa), RLS de SELECT apenas para membros, escrita direta revogada, privilégios mínimos, alinhamento de owner das funções `SECURITY DEFINER` e proteção contra `FORCE RLS`; RPC `public.reorder_list_items(p_card_id uuid, p_ordered_item_ids uuid[], p_operation_id uuid)` atômica/idempotente com locks na ordem global (espaço → cartão → advisory), permutação exata e recibo em `mutation_receipts`.
- **Decisões formalizadas:** D2 aprovada (RPC dedicada; interface não a chama diretamente; backend/uploader na Entrega 2), D3 aprovada (sem `card_activity`/Entrada; `card_list_items` não entra em publicação, streams nem schema local), D4 aprovada (exclusão futura via fila PowerSync com tombstone próprio; tombstone de cartão continua cobrindo filhos; RPCs de exclusão definitiva permanecem como na spec). Estrutura de `sync_tombstones` já aceita `card_list_items`; CHECK e contrato de `cards` não alterados.
- **Contrato de atomicidade para a Entrega 2:** criação de cartão `list` + itens iniciais é uma única unidade lógica de upload, atômica/idempotente na mesma transação, sem caminho paralelo de escrita; falha em qualquer item desfaz cartão, itens e recibo. Documentado na migration e no relatório da entrega.
- **Validação local:** PostgreSQL 16.16 descartável (`wal_level=logical`, container removido), migrations POC → uploader → Fatia A → Fatia B: 65 asserções sequenciais PASS (T01–T20, T18a/T18b), C1–C6 concorrentes PASS sem `40P01`/deadlock, 82 PASS em `supabase/tests/revocation_poc_security.sql`, cenários S1–S9 do uploader `cards` OK e `npm test` 299/299. Harness/logs em `tools/validation/fatia-b/`; relatório em `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_B_ENTREGA_1.md`.
- **Escopo estrito:** nenhum recurso remoto acessado ou alterado (`Mural-teste`, `Nós`, `Mural-Produção`, PowerSync Cloud, publicação, Sync Streams, Edge Functions); migration **não aplicada remotamente**; nenhum commit/push; especificação v1.1.0 intacta. A observação anterior de que a Fatia B “não implementada” permanece como histórico e fica superada por esta atualização.
- **Pendências:** Entrega 2 (uploader/`upload_crud_transaction`, reordenação e rejeições permanentes, criação atômica lista+itens, exclusão isolada com tombstone próprio, publicação/streams, schema local, interface/E2E) e aplicação remota da migration somente com autorização explícita.
