# Status de implementação — Mural Compartilhado

**Última atualização:** 16/12/2026  
**Objetivo:** quadro operacional curto. O contexto e as decisões detalhadas estão em `CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`.

## Resumo executivo

A fundação React/Vite e a POC local de persistência estão implementadas e validadas no ambiente testado. A POC 2 de revogação foi **executada em Supabase + PowerSync Cloud e aprovada no escopo mínimo de três tabelas**: isolamento por espaço, autenticação com JWT real do Supabase e remoção dos dados locais após a sincronização da revogação foram comprovados.

A aprovação **não** representa integração completa do cliente React/PWA nem prontidão para produção. Escritas offline pendentes durante a revogação, falhas de rede e o dispositivo que permanece offline ainda precisam de validação.

Em 12/12/2026, a **consulta reativa de espaços e o seletor funcional foram implementados** (Tarefa 4): o app lê `spaces`/`space_members` do SQLite local do usuário autenticado com `getAll`/`watchWithCallback` do `@powersync/web` 2.7.2, mantém o espaço atual compartilhado entre páginas por meio do `SpacesProvider` e exibe diagnóstico de contagens somente em desenvolvimento. Em **13/12/2026, a validação manual real no PWA comprovou o download filtrado por usuário** nas três tabelas da POC (detalhes na seção “Validação manual real no PWA — Tarefas 4 e 5” abaixo); os 118 testes em 17 arquivos seguem sendo mockados/locais e não substituem essa observação real.

Em 12/12/2026, a **autenticação Supabase Auth no cliente React foi implementada** (e-mail/senha, sessão persistida pelo SDK, rotas protegidas e logout), com testes automatizados usando cliente mockado. Na mesma data, o **PowerSync foi integrado ao cliente em modo download-only** (banco local por usuário, Authenticator com o JWT da sessão Supabase, limpeza no logout e indicador de estado). `VITE_POWERSYNC_URL` foi configurada no `.env.local` com a Instance URL de `Mural-POC / Development`, e a validação manual de 13/12/2026 observou conexão real, estado `synced` e linhas no SQLite OPFS para os usuários A e B. Permanecem pendentes as validações completas de revogação no PWA real, logout/troca de conta em situações de sincronização, operações offline pendentes e upload.

O relatório detalhado está em `docs/RELATORIO_POC_REVOGACAO_POWERSYNC.md`.

**Próximo foco:** implementar a interface definitiva de criação/edição de cartões (hoje a escrita no PWA foi exercitada pelo mecanismo temporário DEV) e planejar a expansão do modelo de 14 tabelas e das Sync Streams completas, respeitando as pendências do contrato relacional v1.0. O upload da fatia `cards` já foi validado por HTTP real (7.9.8–7.9.9) e ponta a ponta no PWA (7.10: E01–E06), incluindo offline→reconexão, quarentena, rejeição permanente, download entre usuários e duas abas; seguem pendentes revogação no PWA real e logout/troca de conta em situações de sincronização. A Entrada (`card_activity` mínima da fatia + `user_activity_state`) está aprovada conceitualmente e detalhada no contrato; `user_activity_state` não está implementado nem migrado; `card_views` foi substituída e não é alternativa vigente. As contagens reais implementadas no Supabase e publicadas nas Sync Streams seguem 3 (POC).

## Legenda

- **Implementado:** existe no repositório.
- **Validado:** comportamento comprovado por teste/execução apropriada.
- **Validado no escopo da POC:** comprovado no cenário mínimo testado, sem generalização para produção.
- **Preparado:** artefatos escritos, ainda sem execução real.
- **Pendente:** precisa de trabalho ou decisão.
- **Bloqueado por aprovação:** não executar sem autorização explícita.

## Estado por frente

| Frente | Estado | Evidência / observação |
|---|---|---|
| Fundação React + TypeScript + Vite | Implementado | Quatro rotas, AppShell, tokens CSS, temas |
| Lint / typecheck / build da fundação | Validado | Passaram na etapa inicial |
| Testes da fundação | Validado | 5 testes iniciais |
| POC PowerSync local | Implementado | `@powersync/web@2.7.2`, OPFS, Worker, multi-tabs |
| Testes da POC local | Validado parcialmente | 13 testes; jsdom não valida SQLite OPFS real |
| OPFS no Chrome Android | Validado | Refresh, reabrir guia e Chrome |
| `navigator.storage.persist()` | Limitação observada na POC Android; concedido na validação de 13/12/2026 | Pedido negado no Android (POC local); o navegador da validação real de 13/12/2026 concedeu a permissão, com OPFS ativo/acessível e Web Worker disponível. Fechar e reabrir completamente o navegador para confirmar os dados continua pendente |
| HTTPS LAN | Implementado | mkcert; `npm run dev:lan` |
| Roteamento `/mural/` | Validado parcialmente | Deep route funciona; `/mural` sem barra retornou 404 |
| Suíte de testes atual (fundação + POCs + autenticação + PowerSync + espaços) | Validado | 118 testes em 17 arquivos; typecheck, lint e build aprovados na Tarefa 4 (registrado em 13/12/2026) |
| Schema e RLS da POC 2 | Validado no escopo da POC | Migração aplicada; RLS e políticas exercitadas nas três tabelas |
| RPC `create_space(text)` | Validado no escopo da POC | Espaço + owner na mesma transação; coberto pelos testes SQL |
| Testes SQL T01–T13 | Validado | Todos passaram; harness com `ROLLBACK` |
| Sync Streams | Validado no escopo da POC | Parser oficial, deploy e consumo real; edition 3 |
| Publicação PostgreSQL | Validado | Auditada e restrita a `spaces`, `space_members`, `cards` |
| Supabase de teste | Validado | Projeto descartável `Mural-teste` |
| `powersync_role` | Validado | Criado; conexão direta com SSL `verify-full` |
| PowerSync Cloud | Validado | Projeto `Mural-POC`, instância Development |
| Supabase Auth/JWKS | Validado no escopo da POC | JWT real aceito; audience `authenticated` |
| Sync Test antes/depois da revogação | Validado | Development Token e JWT real do Supabase |
| Testes HTTP pela Data API | Pendente | Testes SQL e Sync Test não cobrem o caminho HTTP do app |
| Autenticação Supabase Auth no cliente | Implementado | `@supabase/supabase-js`; singleton, contexto de autenticação, tela `/entrar`, rotas protegidas e logout; testes com cliente mockado (sem rede) |
| Validação manual da autenticação contra o Supabase real | Validado parcialmente | Login/sessões dos usuários A e B foram usados na validação real de 13/12/2026 contra `Mural-teste`; cadastro/confirmação de e-mail e troca de conta em situações de sincronização não foram validados. A persistência ao fechar/reabrir o navegador foi validada para o OPFS experimental (Chrome desktop, Tarefa 7.9.5); a permanência dos dados/operações na sessão real do app após encerramento completo segue pendente (Tarefa 7.10, E01–E06 não incluíram esse fechamento) |
| Integração cliente/PowerSync (download-only) | Implementado | `src/sync/`: schema das três tabelas da POC, banco OPFS isolado por usuário, Authenticator Supabase, limpeza no logout e indicador de estado; testes mockados, sem rede |
| Validação real do download no cliente | Validado no escopo da POC (3 tabelas) | Validação manual em 13/12/2026: A com `spaces: 2`, `space_members: 2`, `cards: 2`; B (após associação administrativa de teste, sem fluxo de convites) com `spaces: 1`, `space_members: 2`, `cards: 1`; ambos `synced`/`hasSynced = true`, com filtragem por usuário/espaço autorizado |
| Consulta reativa de espaços e seletor | Implementado e validado | `src/spaces/`: SQL por `space_members` do usuário da sessão, watcher cancelável, seleção global persistida por usuário, `SpaceSwitcher` funcional e `MuralPage` ciente do espaço atual; testes mockados e validação manual real de 13/12/2026 (alternância e atualização automática do seletor) |
| Diagnóstico de contagens locais (DEV) | Implementado e validado | Seção em `/diagnostico-persistencia` apenas com `import.meta.env.DEV`: contagens de `spaces`/`space_members`/`cards`, espaços locais, usuário, `hasSynced` e progresso, sem segredos; contagens reais observadas em 13/12/2026 |
| Contrato relacional v1.0 (14 tabelas + 2 auxiliares) | Especificado na v1.1.0; não implementado | `ESPECIFICACAO_TECNICA_CONSOLIDADA.md` 1.1.0 (decisões 7.7 incorporadas) detalha tipos, restrições, índices, exclusão/retenção, matriz de autorização, RPCs, upload/idempotência, anti-ressurreição e Sync Streams por tabela; incorpora `mutation_receipts` e `sync_tombstones` aprovadas (backend-only, fora das 14/13), comentários imutáveis, O1/O3 e CHECK null-safe. Decidido na 7.7: dispensa adiada, retenções (atividades/convites 30d/recibos/tombstones), Lixeira 1–365, hex, HMAC, limites, visibilidade, RPCs de exclusão, arquivado×lixeira. Pendentes: equivalência de normalização e integração/validação real do upload (gate 7.8/7.9). Fora a POC, nada foi migrado |
| Entrada — `card_activity` + `user_activity_state` | Aprovado conceitualmente e detalhado no contrato; não implementado | Histórico compartilhado por espaço + estado individual só do próprio usuário, substituindo `card_views`. Decidido na 7.7: dispensa adiada pós-MVP e retenção = vida do cartão. Restam provas reais (paginação, dedupe/recibos no upload, locks, multi-dispositivo). Supabase/Sync Streams reais seguem 3 tabelas da POC |
| Validação experimental PostgreSQL (Tarefa 7.2) | Executado em ambiente descartável; não é implementação | PostgreSQL 16.16 em container Podman local (já removido), scripts em `tools/validation/postgres-v1.0.1/`, relatório em `docs/RELATORIO_VALIDACAO_POSTGRESQL_TAREFA_7_2.md`: 50 PASS, 1 FAIL demonstrado (O1 ingênuo) e O2 inconclusivo nos mecanismos A–F/O3, incluindo concorrência com sessões independentes. Achado principal: o CHECK de estados exige codificação null-safe (`IS NOT DISTINCT FROM`) — incorporado à especificação v1.0.2 na Tarefa 7.3 (e o refinamento de tombstones na 1.0.3/Tarefa 7.5), junto com as decisões O1/O2/O3 e `mutation_receipts`. Supabase/PowerSync/código intactos |
| Experimentos PG 7.8 (locks/normalização) | Executado em ambiente descartável; não é implementação | PostgreSQL 16.16 local (removido), `tools/validation/postgres-v1.1.0/`, `docs/RELATORIO_EXPERIMENTOS_POSTGRESQL_TAREFA_7_8.md`: matriz §3.6 11/11 PASS sem deadlock (incl. ordens inversas A4/A5 e criação×exclusão nas duas ordens); normalização PG×SQLite×JS comparada — `unaccent` expande ß/æ/œ/fullwidth (NFD-strip não), `lower` do SQLite é ASCII-only: recomendação registrada, algoritmo **não aprovado** (servidor autoridade). Especificação intacta |
| Escrita/upload do cliente (MutationUploader) | Implementado e **validado ponta a ponta no PWA real** (7.9.8–7.10) | Migration `20261214210000` aplicada e `upload-crud` v1 ACTIVE no `Mural-teste`; matriz HTTP T01–T12 aprovada (7.9.9) e E2E E01–E06 no app autenticado via mecanismo temporário DEV (criar/editar offline→reconexão, quarentena, rejeição registrada, download por B, duas abas sem duplicação), com recibos/atividades conferidos no PG. Ressalvas: interface definitiva de cartões de texto implementada na Tarefa 8.2 (criar/editar/excluir pela API local; escrita também exercitada pelo diagnóstico DEV, que permanece); escopo segue `cards` nas 3 tabelas da POC — ver `docs/RELATORIO_CONSOLIDACAO_FINAL_TAREFA_7_10.md` e `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_2.md` |
| Google Calendar | Futuro | Só após núcleo offline |
| Backup operacional | Planejado | Procedimento manual semanal |

## POC 2 — resultado consolidado

Validado no cenário executado:

- migração SQL aplicada com sucesso;
- RLS e políticas de autorização testadas;
- publicação PostgreSQL `powersync` auditada;
- Sync Streams validadas pelo parser oficial e implantadas;
- conexão PowerSync ↔ Supabase estabelecida;
- autenticação testada com Development Token e com JWT real do Supabase Auth;
- usuário B recebeu apenas os dados do espaço compartilhado ao qual pertencia;
- dados do espaço privado do usuário A não foram replicados para B;
- após remover B de `space_members`, a sincronização removeu da réplica local de B os dados daquele espaço;
- usuário A manteve seus dados e acessos;
- reinclusão e nova revogação de B reproduziram o comportamento esperado;
- script `revocation_poc_security.sql` executado com sucesso: todos os testes de segurança passaram.

Ainda pendente (não coberto pela POC):

- interface definitiva de criação/edição de cartões no PWA (a autenticação Supabase Auth e o download foram implementados em 12/12/2026; criação/edição com upload da fatia `cards` foram validadas por HTTP real — 7.9.8/7.9.9 — e ponta a ponta no PWA via mecanismo temporário DEV — 7.10/E01–E06; a UI definitiva continua pendente);
- escritas offline pendentes no momento da revogação;
- renovação de sessão e troca de conta em situações de sincronização no PWA real (o logout e a troca de estado de sessão estão implementados e cobertos por testes mockados; login/sessões reais foram exercitados em 13/12/2026, sem validar esses fluxos completos);
- comportamento completo de sincronização após falhas de rede;
- revogação em dispositivo que permanece offline: os dados locais só podem ser removidos quando o dispositivo reconectar e receber a atualização;
- implementação do restante do contrato v1.1.0 (14 tabelas especificadas + `mutation_receipts`/`sync_tombstones` aprovadas — estas duas e a atividade mínima migradas no `Mural-teste` para a fatia `cards` na 7.9.8), Sync Streams completas e regras de escrita/RLS das demais tabelas, restando decidir as pendências do contrato (dispensa, retenções) e expandir a validação do upload além de `cards`;
- conflitos, operações pendentes e rejeição seletiva nas demais entidades (para `cards`, tombstone/rejeição seletiva validados na 7.9.9–7.10);
- testes HTTP pela Data API com sessões reais do app (upload validado via endpoint próprio na 7.9.9–7.10; o restante da Data API segue sem essa cobertura).


## Integração Supabase Auth no cliente — 12/12/2026

Implementado e coberto por testes automatizados com cliente Supabase mockado
(sem rede e sem valores reais de ambiente):

- `@supabase/supabase-js` instalado; cliente singleton em
  `src/auth/supabaseClient.ts`, configurado por `VITE_SUPABASE_URL` e
  `VITE_SUPABASE_ANON_KEY` (`.env.example`), com erro claro quando ausentes e
  sem expor valores; a chave publicável dos projetos novos é aceita como
  alternativa à anon key;
- contexto de autenticação (`src/auth/AuthProvider.tsx`,
  `src/auth/auth-context.ts`): `getSession` inicial + `onAuthStateChange`,
  com proteção contra a corrida entre os dois e contra atualização após
  desmontagem; assinatura removida na desmontagem;
- cadastro, login e logout por e-mail/senha; cadastro que retorna usuário sem
  sessão é tratado como confirmação de e-mail pendente, sem conceder acesso;
- tela responsiva `/entrar` (alias `/login`) no padrão visual existente e
  rotas principais protegidas, com estado de carregamento durante a
  recuperação da sessão e retorno ao destino pretendido após o login;
- logout na seção Conta de Ajustes;
- nenhuma alteração em migrations, RLS, Sync Streams, PowerSync ou nas POCs.

Não executado/validado nesta etapa: login/cadastro reais contra o projeto
`Mural-teste`, confirmação de e-mail em navegador/dispositivo, persistência da
sessão após fechar/reabrir o navegador e troca de conta com dados locais
(dependem da configuração local de `.env.local` e de teste manual).


## Integração PowerSync no cliente (download-only) — 12/12/2026

Implementado e coberto por testes automatizados mockados (sem rede; jsdom não
executa OPFS real):

- schema local em `src/sync/schema.ts` correspondente exatamente às três
  tabelas da POC integrada (`spaces`, `space_members`, `cards`, conforme a
  migration de 11/12/2026); nenhuma tabela funcional adicional;
- `src/sync/supabaseAuthenticator.ts`: implementa a interface `Authenticator`
  do SDK 2.7.2 com o JWT da sessão Supabase (`getSession` a cada chamada;
  `invalidateCredentials` pede `refreshSession` ao SDK do Supabase e o próximo
  `resolveCredentials` aguarda a renovação — sem cache de token vencido e sem
  nunca usar a anon/publishable key como JWT de usuário);
- `src/sync/powerSyncDatabase.ts`: banco OPFS (`SimpleOpfsVFS`, worker,
  multi-abas) com filename isolado pelo UUID do usuário
  (`mural-user-<uuid>.db`);
- `src/sync/powerSyncService.ts`: serviço central e serializado — uma única
  conexão ativa, deduplicação sob StrictMode, conexão somente após a sessão
  recuperada e troca de usuário sempre precedida de
  `disconnectAndClear({ soft: false })` + `close()` do banco anterior;
  conectado apenas com `db.connect({ powerSyncEndpoint, authenticator })`
  (download-only, sem `MutationUploader`) — **à época**; o upload foi integrado
  depois (Tarefas 7.9.8–7.10, ver linha Escrita/upload acima);
- `src/sync/PowerSyncProvider.tsx`: liga o ciclo de vida à sessão (conecta com
  usuário, limpa no logout) sem dirigir chamadas aos componentes;
- indicador discreto no cabeçalho (`SyncStatusIndicator`): Conectando,
  Sincronizando, Sincronizado, Sem conexão e Erro de sincronização;
- `.env.example` ganhou `VITE_POWERSYNC_URL=`. À época (12/12/2026), o
  `.env.local` não definia essa variável; posteriormente ela foi configurada
  com a Instance URL de `Mural-POC / Development` e o download real foi
  validado em 13/12/2026 (seção abaixo); sem a variável, o serviço entra no
  estado `not-configured` e não cria banco nem tenta conectar.

Não alterados nesta etapa: Supabase Auth, migrations, RLS, Sync Streams,
publicação de tabelas e as POCs/rotas de diagnóstico.

Não executado/validado nesta etapa (12/12/2026): download real de dados da instância
`Mural-POC / Development` para o banco local do PWA, isolamento local entre
contas em navegador real, limpeza de dados no logout em dispositivo,
comportamento multi-abas e revogação vista pelo cliente real. O download e o
isolamento por usuário/espaço autorizado foram posteriormente validados em
13/12/2026; os demais itens dessa lista permanecem pendentes.


## Consulta reativa de espaços e seletor funcional — 12/12/2026

Implementado e coberto por testes mockados (sem rede/OPFS real):

- camada de consulta `src/spaces/spacesQuery.ts` sobre o banco já gerenciado
  pelo `PowerSyncService` (nenhuma instância nova): SQL com JOIN em
  `space_members` pelo UUID da sessão, ordenação estável por nome/id,
  leitura inicial com `getAll` e observação reativa com `watchWithCallback`
  cancelável por `AbortSignal`;
- `SpacesProvider` (`src/spaces/`): estado global do espaço atual
  compartilhado entre páginas, seleção inicial/persistida por UUID em
  `localStorage` (`mural-current-space:<uuid>`, sem credenciais), fallback
  seguro quando o selecionado sai da lista e isolamento entre usuários
  (estado de outro usuário nunca é exibido);
- `SpaceSwitcher` funcional acessível (carregando, erro, vazio, um ou vários
  espaços; menu com `menuitemradio`, setas e Escape) e `MuralPage` exibindo
  o espaço atual;
- diagnóstico mínimo apenas em desenvolvimento (`import.meta.env.DEV`) na
  rota `/diagnostico-persistencia`: contagens reais do SQLite local, nomes/IDs
  dos espaços, UUID do usuário, `hasSynced`, última sincronização e progresso
  de download quando disponível — sem JWT ou chaves.

À época, as contagens em navegador real ainda não haviam sido observadas.
Em 13/12/2026 elas foram registradas na validação manual real abaixo,
comprovando o download por registros locais (o indicador `hasSynced` sozinho
não provaria).

## Validação manual real no PWA — Tarefas 4 e 5 (13/12/2026)

Tarefa 4 concluída e validada: consulta reativa de espaços implementada,
`SpacesProvider` implementado, estado global do espaço selecionado,
`SpaceSwitcher` funcional, `MuralPage` identificando o espaço atual e
diagnóstico local apenas em desenvolvimento. API utilizada: `getAll` e
`watchWithCallback` do `@powersync/web` 2.7.2. Testes automatizados:
118 testes em 17 arquivos aprovados; typecheck, lint e build aprovados.

### Usuário A

- UUID: `46622739-7849-4ac8-938b-42292acbd320`
- Contagens reais no SQLite OPFS: `spaces: 2`, `space_members: 2`, `cards: 2`
- Espaços recebidos: `POC - Compartilhado` e `POC - Privado A`
- PowerSync em estado `synced`, `hasSynced = true`; os dois espaços apareceram
  no seletor e a alternância entre eles funcionou.

### Usuário B

- UUID: `4e24eff8-cd81-446a-af06-ed481865783f`
- Inicialmente, B não era membro de nenhum espaço. Foi adicionada uma
  associação de teste diretamente no Supabase `Mural-teste`, por operação
  administrativa, sem implementar fluxo de convites: espaço
  `POC - Compartilhado`, papel `member`. Essa operação não é funcionalidade
  do aplicativo nem RPC de convite.
- Contagens reais no SQLite OPFS após sincronização: `spaces: 1`,
  `space_members: 2`, `cards: 1`
- PowerSync em estado `synced`, `hasSynced = true`; B recebeu somente
  `POC - Compartilhado`; `POC - Privado A` não apareceu; o seletor atualizou
  automaticamente, sem recarregar a página; o usuário A continuou tendo
  acesso aos dois espaços.
- Conclusão: isolamento por usuário e filtragem de espaços autorizados foram
  validados no PWA real, no escopo download-only das três tabelas da POC.

### Persistência local e pendências

O navegador concedeu `navigator.storage.persist()`; OPFS estava ativo e
acessível, com Web Worker disponível. Não está validada a persistência após
fechar e reabrir completamente o navegador.

Continuavam pendentes à época (13/12/2026): fechar e reabrir o navegador e confirmar os dados;
testar revogação de participação no PWA real; testar logout e troca de conta
em situações de sincronização; testar comportamento com operações offline
pendentes; testar criação e edição de dados com upload. (Atualização de
15/12/2026: persistência ao fechar/reabrir validada na 7.9.5 em Chrome desktop
e criação/edição com upload validadas para `cards` nas Tarefas 7.9.8–7.10;
revogação no PWA real, logout/troca em sincronização e demais dispositivos
seguem pendentes.) Não confundir os
resultados da POC de revogação no Sync Test com a validação completa desses
fluxos no aplicativo.

### Entrada — decisão conceitual aprovada (Tarefa 6)

A proposta acima de `card_views` foi **substituída** e não permanece como
alternativa vigente. A Entrada será uma seção pessoal que apresenta
acontecimentos dos espaços compartilhados (novos cartões, editados e com
novos comentários), destacando ações de outros participantes; o histórico
permanece após visualizado.

- `card_activity`: acontecimentos compartilhados — `id`, `space_id`,
  `card_id`, `actor_id`, `activity_type` (`created`/`updated`/`commented`),
  `comment_id` opcional, `created_at`.
- `user_activity_state`: acompanhamento individual — `user_id`,
  `activity_id`, `space_id` (FK composta, v1.0.1), `seen_at` NOT NULL do
  servidor, `dismissed_at` previsto/reservado; PK composta
  `(user_id, activity_id)`; ausência de registro = ainda não visualizado;
  estado sincronizado entre dispositivos do mesmo usuário.
- Regras aprovadas: acontecimentos independentes; autor não recebe a
  própria ação como novidade; visualizar um não marca outros do mesmo
  cartão; visualização ≠ dispensa; histórico compartilhado, leitura
  individual; criação confiável vinculada à operação de origem.
- Contagem: 12 tabelas anteriores + 2 novas = **14 conceituais**.
  Implementação parcial da Entrada nesta fatia: `card_activity` mínima
  (created/updated, sem `comment_id`) migrada e gerada pelo endpoint nas
  Tarefas 7.9.8–7.10; `user_activity_state` segue não implementado/não
  migrado. Supabase/Sync Streams reais seguem 3 tabelas sincronizadas (POC).
- Detalhamento consolidado no contrato relacional v1.0 (índices/constraints,
  FKs/cascatas, RLS, Sync Streams/filtros por usuário, criação transacional
  e paginação). Pendentes: política de dispensa, retenções, mecanismo de
  tombstones e a integração/validação real do upload com os recibos aprovados.

## Próximos passos

1. **Completar as validações pendentes no PWA real:**
   - Validar a persistência dos dados locais e das operações ainda não sincronizadas após fechar completamente e reabrir o navegador. A validação da Tarefa 7.10 comprovou o fluxo de operações offline seguido de reconexão e sincronização, mas não incluiu o encerramento e a reabertura completa do navegador.
   - Testar a revogação de participação no PWA real.
   - Testar logout e troca de conta em situações de sincronização.
2. Executar os experimentos-gate (7.8/7.9: normalização, identidade da operação e locks no upload real) antes de qualquer migration das 14 tabelas + auxiliares; `card_views` está substituída e fora do modelo.
3. Implementar e validar o mapa completo de Sync Streams especificado no contrato v1.0.
4. Implementar regras de leitura, escrita, autorização e revogação conforme a matriz do contrato (RLS/privilégios/RPCs/upload).
5. Pesquisar e validar os mecanismos de conflito, tombstones, operações pendentes e rejeição seletiva no PowerSync.
6. Implementar a interface definitiva de criação/edição de cartões no PWA (a escrita offline/upload da fatia `cards` já está implementada e validada — 7.9.8–7.10 — exercitada pelo mecanismo temporário DEV, a remover/revisar quando a UI definitiva existir).
7. Desabilitar Development Tokens antes de qualquer uso em produção.

## Ambiente conhecido

- Fedora 45 x86_64.
- Node v22.23.4; npm 10.9.9; Git 2.56.1; OpenCode v2.5.1.
- Projeto local: `~/Projetos/mural-compartilhado`.
- Branch `main`; commit inicial `b450720629504f809e59d1ed5db6c49e1e44bcb6`.
- Nenhum remoto Git conhecido.
- POC 2: Supabase descartável `Mural-teste` + PowerSync Cloud `Mural-POC / Development`.
- Estratégia de ambientes (decisão atual de 15/12/2026, substituindo a da Tarefa 7.6): `Mural-teste` é o **ambiente ativo de desenvolvimento** (reutilizado; a POC permanece preservada como histórico) e as próximas implementações (schema, migrations, RLS, RPCs, Sync Streams e uploader) serão incrementais nesse ambiente, mediante autorizações específicas, mantendo a instância PowerSync `Mural-POC / Development`. Meta de custo R$ 0/mês apenas em planos gratuitos, sem contratar serviços nem alterar planos. `Mural-Produção` será um projeto independente, criado somente após validação do desenvolvimento e autorização específica, recebendo as migrations versionadas validadas (nunca cópia manual do banco experimental); credenciais/configurações/dados independentes por ambiente. O projeto `Nós` permanece fora do escopo. Revisão completa de pendências: `docs/RELATORIO_REVISAO_PENDENCIAS_TAREFA_7_6.md` (com nota de substituição na estratégia de ambientes).
- A limitação de DNS IPv6-only observada localmente não impediu a conexão do PowerSync Cloud com o Supabase na POC 2.
- Autenticação da POC: Supabase Auth via JWKS; audience `authenticated`.
- Development Tokens habilitados temporariamente na instância de desenvolvimento; devem ser desabilitados antes de qualquer uso em produção.

## Cuidados permanentes

1. Não confundir revisão estática com execução validada.
2. Não colocar `service_role`, senha de banco ou tokens no cliente.
3. Não remover POCs temporárias antes de persistência/sincronização reais substituí-las.
4. Não guardar credenciais ou sessões nos backups.
5. Manter backup manual semanal, duas cópias e teste trimestral de restauração.
6. Mudanças de infraestrutura/SQL/serviços externos dependem de aprovação explícita.
7. Desabilitar Development Tokens e revisar permissões da instância antes de produção.
## Atualização — Tarefa 8.3, Fatia A (15/12/2026, local)

- Plano de expansão vertical dos cartões produzido em `docs/PLANO_EXPANSAO_CARTOES_TAREFA_8_3.md` (fase inicial somente auditoria/plano).
- Fatia A implementada localmente: migration versionada `supabase/migrations/20261215120000_cards_completion_timezone.sql` (completar `cards` ao contrato §2.6 + `spaces.timezone` §2.2 + assinatura `create_space(p_name, p_timezone)`), schema local PowerSync ampliado sem tabelas novas, CRUD atual de cartões preservado. Validação: PostgreSQL descartável local (backfill, CHECKs de coerência null-safe, idempotência em dupla aplicação) e suíte automatizada 299/299 + typecheck/lint/build aprovados.
- **A migration NÃO foi aplicada remotamente**; nenhum acesso remoto, nenhuma alteração de infraestrutura e nenhum commit nesta tarefa. Aplicação remota e Fatia B dependem de revisão/autorização. Relatório: `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_A.md`.
## Atualização — Tarefa 8.3, Fatia A: correções pós-revisão (15/12/2026, local)

- Padrão de fuso aprovado: `America/Sao_Paulo`. `spaces.timezone` é `TEXT NOT NULL` **sem DEFAULT na coluna** (backfill explícito dos espaços existentes); `create_space(p_name, p_timezone)` exige o timezone (rejeita nulo/vazio/só-espaços; valida contra `pg_timezone_names`). Dependências da assinatura antiga conferidas = 0 antes do DROP.
- CHECK `cards_body_type_check` autossuficiente: `((type = 'text') IS NOT DISTINCT FROM (body IS NOT NULL))` (a forma literal com `IS` é sintaxe inválida no PostgreSQL — comprovado em execução local).
- Testes SQL da POC atualizados para a nova assinatura (chamadas com fuso explícito, T11g–T11j, novos T11f2/T11f3, sementes com timezone). Validação local: PG descartável com dupla aplicação idempotente e asserções; suíte da POC com 61 PASSOU incluindo toda a T11 (T12g falhou por artefato de `now()` constante na transação do harness local, sem relação com a Fatia A); cliente 299/299 + typecheck/lint/build.
- **Migration continua NÃO aplicada remotamente; nenhum acesso remoto; sem commit.** Requisito futuro registrado: UI de criação de espaços com campo de fuso explícito iniciado em `America/Sao_Paulo`. Ver `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_A.md` §10.
## Atualização — Tarefa 8.3, Fatia A: suíte SQL da POC completa (15/12/2026, local)

- Pendência T12g investigada e encerrada: era defeito do harness (semente sem `joined_at` explícito numa suíte de transação única, onde `now()` é constante e igual ao DEFAULT), não do trigger de produção — que permanecendo intocado compara OLD×NEW e só dispara havendo mudança real. Correção apenas na semente de `space_members` em `supabase/tests/revocation_poc_security.sql`.
- Suíte SQL completa em PostgreSQL descartável local: **82 aprovadas, 0 falhas, 0 não executadas** (T11 completa, T12g incluída, T13/T11m–T11o/T07 posteriores executadas). Migration segue **não aplicada remotamente**; nenhum acesso remoto; sem commit.

## Atualização — Tarefa 8.3, Fatia A: aplicação remota e encerramento documental (16/12/2026)

- **Estado que supera os registros locais de 15/12/2026:** a migration `20261215120000_cards_completion_timezone.sql` (`cards` completado ao §2.6 + `spaces.timezone` §2.2 + `create_space(p_name, p_timezone)`) foi **aplicada com autorização explícita** no Supabase `Mural-teste` (ref `pkqhhrguvmvuszwkyakh`). O `supabase db push --dry-run --remote=pkqhhrguvmvuszwkyakh` listou exclusivamente essa migration antes da aplicação autorizada; o arquivo tem SHA-256 `69979168a6bff63f9331dc73149e7446abf6f1460716da8b245238abd12a8d7e`, 9293 bytes, sem `-- pg-delta: transaction=false` nem comandos não transacionais (`CONCURRENTLY`, `VACUUM`, `ALTER SYSTEM`, `CLUSTER`); o `supabase db push` (CLI 3.6.0) é transacional por arquivo de migration.
- **Evidências pós-aplicação confirmadas:** as três migrations locais/remotas alinhadas (`20261211234814_20261211190000_revocation_poc_schema.sql`, `20261214210000_uploader_receipts.sql`, `20261215120000_cards_completion_timezone.sql`); RPC `create_space(p_name text, p_timezone text) → uuid`; oito novas colunas em `cards`; quatro espaços com `timezone = 'America/Sao_Paulo'`; oito cartões preservados.
- `Nós` e `Mural-Produção` não foram acessados nem alterados. Nenhuma alteração de código, PowerSync, Sync Streams, uploader ou UI foi feita nesta etapa; nenhum commit/push foi realizado.
- **Fatia B (`card_list_items`) permanece não implementada**, apenas auditada em `docs/RELATORIO_ENCERRAMENTO_FATIA_A_PREPARACAO_FATIA_B.md`, com matriz de implementação, critérios de aceite e decisões pendentes (D2, D3, D4 e demais pontos aprovados antes de qualquer migration).

## Atualização — Tarefa 8.3, Fatia B: Entrega 1 local (`card_list_items`) (16/12/2026)

- **Implementado somente local:** migration `supabase/migrations/20261216120000_card_list_items.sql` (581 linhas, SHA-256 `d04e938cddc2f0e9ed265b6129edf6814455b92616b6b6f4ed5f53c2ee71cae5`) com a tabela `public.card_list_items` (§2.7), constraints/FK composta/UNIQUE deferida, índices, triggers de imutabilidade/`updated_at`/pai `list`/posição inicial atribuída pelo servidor sob lock do cartão, RLS de leitura por membro, escrita direta revogada, privilégios mínimos e a RPC `public.reorder_list_items(p_card_id, p_ordered_item_ids, p_operation_id)` atômica/idempotente com locks na ordem global (espaço → cartão → advisory), validação de permutação exata e recibo em `mutation_receipts`.
- **Decisões formalizadas:** D2 (RPC dedicada de reordenação; interface não a chama diretamente), D3 (sem `card_activity`/Entrada nesta fatia; `card_list_items` fora da publicação/streams/schema local) e D4 (exclusão futura via fila PowerSync com tombstone próprio; tombstone de cartão continua cobrindo filhos). Preparada a compatibilidade com `sync_tombstones` sem alterar seu CHECK nem o contrato validado de `cards`.
- **Contrato para a Entrega 2:** criação de cartão `list` + itens iniciais como **única operação lógica de upload**, atômica/idempotente na mesma transação do uploader (sem caminho paralelo); qualquer falha em item desfaz cartão, itens e recibo. Documentado no cabeçalho da migration e no relatório.
- **Validação local (PostgreSQL 16.16 descartável, Podman, `wal_level=logical`, container removido):** 65 asserções sequenciais PASS (T01–T20, T18a/T18b), C1–C6 concorrentes PASS sem deadlock, 82 PASS em `supabase/tests/revocation_poc_security.sql`, cenários S1–S9 de `tools/validation/upload-7_9_7/rpc-scenarios.sql` OK e `npm test` 299/299 em 29 arquivos. Harness e logs em `tools/validation/fatia-b/`.
- **Sem acesso remoto:** nada foi aplicado/alterado em `Mural-teste`, `Nós`, `Mural-Produção`, PowerSync Cloud, publicação, Sync Streams ou Edge Functions; nenhum commit/push; especificação v1.1.0 não alterada. A frase “Fatia B não implementada” do registro anterior refere-se ao estado até a auditoria e fica superada por esta atualização.
- **Pendências (Entrega 2):** ampliar `upload_crud_transaction`/uploader para `card_list_items` e criação atômica lista+itens; mapear reordenação/rejeições no uploader; exclusão isolada com tombstone próprio (D4); publicação/streams e schema local PowerSync; interface/E2E; aplicar a migration remotamente só com autorização explícita. Relatório: `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_B_ENTREGA_1.md`.

## 16/12/2026 — correções de auditoria (local, NÃO aplicadas no remoto)

- Migration `20261216170000_cards_hardening.sql`: `authenticated` deixa de escrever direto em `cards`; edições atualizam `last_activity_at`.
- Cliente: limite de 20.000 caracteres; só o botão Sair apaga o banco local (com confirmação se houver pendências); ordem por fixação e atividade; duas colunas no celular.
- Pendente: verificar quais migrations da Fatia B estão no remoto.

## 17/12/2026 — listas na interface (local)

- Criar e renomear lista; adicionar, editar, marcar e remover itens. `is_checked` é convertido para boolean no envio.
- Fora desta entrega: reordenação, links, e a lista subir no Mural quando um item muda.

## 17/12/2026 — cartão de link (local, migration 20261217120000 a aplicar)

- Um link por cartão, em `cards.url` e `cards.link_description` (sem tabela `card_links`).

## 18/12/2026 — Lixeira, arquivo e fixar (local; migration 20261218120000 a aplicar)

- Excluir move para a Lixeira; exclusão definitiva só de dentro dela. Falta a limpeza automática por retenção.

## 18/12/2026 — busca (local, sem mudança de banco)

- Campo "Buscar neste espaço" no Mural: título, texto, link, observação e itens de lista; ignora acentos e maiúsculas.

## 18/12/2026 — reordenar itens (local, sem mudança de banco)

- Arrastar pela alça (mouse) ou segurar o item (toque); teclado via dnd-kit. Envia a lista completa em `_metadata`. Nova dependência: @dnd-kit (rodar `npm install`).

## 18/12/2026 — publicação

- App na raiz do domínio (BASENAME vazio); `vercel.json` com rewrite SPA; a prova de revogação não entra no build.

## 18/12/2026 — PWA (local)

- Instalável (manifest + ícones provisórios) e shell offline via service worker (vite-plugin-pwa, autoUpdate). Precache ~8,7 MB (variantes do SQLite wasm). Desligado em desenvolvimento.

## 18/12/2026 — sessão offline (local)

- Sem rede e com o token vencido, o app abre em modo local com a sessão guardada (sem esperar os ~25 s do Supabase) e tenta renovar a cada 20 s / ao voltar a rede. Envios continuam exigindo login válido.

## 19/12/2026 — convites e espaços (local; migration 20261219120000 a aplicar)

- Convite por e-mail SEM envio: o convidado vê e aceita ao entrar; exige e-mail confirmado igual ao convidado; 7 dias. RPCs: create/revoke/list invites, my_pending_invites, accept, list members, leave. `space_members` deixa de aceitar escrita direta.
- Ajustes: espaço atual, participantes, convidar, cancelar, sair, criar espaço. Mural: aviso de convites recebidos.

## 25/12/2026 — Prioridades (local; migration 20261225120000 a aplicar)

- Botão "Prioridade" no cartão; aba Prioridades lista os cartões ativos marcados. O endpoint de envio aceita `is_priority`.

## 26/12/2026 — limpeza automática da Lixeira (local; migration 20261226120000 a aplicar)

- `space_settings` (retenção 30 dias, sem UI ainda) e `private.purge_expired_trash()`, agendada diariamente por pg_cron (03:17 UTC). Se o pg_cron não puder ser ativado pela migration, ativar em Database > Extensions e rodar `select cron.schedule(...)` do arquivo. Arquivados nunca expiram; exclusão gera tombstone.
- Arquivo > Lixeira mostra os dias restantes.

## 27/12/2026 — remover participante (local; migration 20261227120000 a aplicar)

- `remove_space_member`: só o criador remove outros; o criador não é removível; o removido pode ser convidado de novo. Ajustes mostra "Remover" ao criador.
- Pendente: transferência de posse (exige alterar os gatilhos que protegem `spaces.created_by` e `space_members.role`).

## 28/12/2026 — convite por link (local; migration 20261228120000 a aplicar)

- Token de 244 bits mostrado uma vez; servidor guarda só o hash; uso único, 7 dias, até 5 ativos por espaço; exige login com e-mail confirmado. Rota `/convite/:token` (volta após login). Ajustes: gerar, copiar, cancelar.
