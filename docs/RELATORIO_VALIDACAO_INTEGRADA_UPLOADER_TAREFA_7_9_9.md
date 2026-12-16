# Relatório — Implantação controlada e validação integrada do uploader (Tarefa 7.9.9)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Classificação da tarefa: PARCIALMENTE CONCLUÍDA** — tudo que é verificável localmente foi reverificado; a implantação remota (Etapas C/E/F/G) está **BLOCKED** por ausência de credencial/ferramenta de deploy neste ambiente, sem contornos tentados.

## 1. Ambientes e identificadores confirmados

| Item | Verificado | Como |
|---|---|---|
| Supabase autorizado | `pkqhhrguvmvuszwkyakh.supabase.co` = projeto `Mural-teste` | Host de `VITE_SUPABASE_URL` em `.env.local` confere com o JWKS URL documentado no relatório da POC de revogação; `GET /auth/v1/health` com a chave pública retornou **200** |
| PowerSync autorizado | `6b1c9631819a635a44ff1874.powersync.journeyapps.com` (instância do `Mural-POC / Development`, conforme config local) | Host de `VITE_POWERSYNC_URL`; raiz responde (404 em `/v1/` é o comportamento esperado de uma URL de serviço sem a rota) |
| Projeto `Nós` | **Não acessado** | Nenhuma operação executada contra ele; ref `oohskxhhhibtyffnuoly` apenas registrada como proibida |

## 2. Etapa A — Diagnóstico de acesso (BLOCKED)

Verificado neste ambiente (somente leitura):

- **Supabase CLI: ausente** (`command -v`, `node_modules/.bin`, `~/.supabase`, imagens locais) — e instalar ferramenta globalmente está fora do permitido.
- **Deno: ausente.**
- **Credenciais de deploy/admin: nenhuma** — sem `SUPABASE_ACCESS_TOKEN` ou equivalente no ambiente; `.env.local` contém apenas chaves públicas do cliente (`VITE_SUPABASE_URL`, chave publicável/anon, `VITE_POWERSYNC_URL`), insuficientes para DDL/deploy por desenho.
- **PowerSync painel/API: sem token** conhecido — inspeção do painel não foi possível.

Consequência exata: não é possível vincular a CLI, aplicar migration nem deployar a Edge Function **a partir deste ambiente**. Nenhuma credencial foi improvisada e nenhum projeto alternativo foi usado.

## 3. Etapa B — Revisão pré-implantação (PASS local)

Revisados `20261214210000_uploader_receipts.sql`, `upload-crud/index.ts` e `_shared/operationIdentity.ts`:

- **Segurança:** RPC `SECURITY DEFINER` com `search_path=''`; `EXECUTE` revogado de `public/anon/authenticated` e concedido apenas a `service_role` (comprovado por negação a `authenticated` no PG local, 7.9.8); tabelas privadas com RLS ligada e revoke total do cliente; nenhum segredo no código do cliente (a chave `service_role` só é lida de `Deno.env` no servidor).
- **Identidade:** actor exclusivamente do JWT validado (`auth.getUser`); o `userId` do payload não é lido como autoridade; derivação v1 idêntica nos três lados (5/5 vetores — §6).
- **Atomicidade:** recibo (inserido primeiro, ponto de serialização) + mutação + atividade na mesma transação; rejeição desfaz recibo e efeitos em subtransação antes de responder.
- **Aplicação sem destruir dados:** a migration é aditiva (`create table if not exists`, constraint nova sobre PK já única, funções `or replace`, índices `if not exists`) e não toca a publicação PowerSync; se o schema da POC não estiver presente no remoto (o que não pôde ser conferido sem credencial), a criação de `card_activity` com FK falha de forma atômica — sem perda silenciosa. **Ressalva registrada:** o estado remoto atual (se a POC está aplicada como nos relatórios) só é confirmável com acesso administrativo.
- Nenhum risco de perda de dados identificado na revisão; nenhum requisito de alteração de secrets (a plataforma injeta `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` nas Edge Functions).

## 4. Etapa C — Aplicação e deploy (BLOCKED)

| Item | Resultado |
|---|---|
| Vincular CLI ao projeto | BLOCKED — CLI ausente |
| Aplicar migration `20261214210000` | BLOCKED — sem CLI/token; nenhuma migration paralela/manual foi tentada |
| Conferir histórico/objetos remotos | BLOCKED — idem |
| Deploy `upload-crud` | BLOCKED — idem (Deno também ausente) |
| Endpoint disponível | BLOCKED — não implantado; nenhuma resposta pode ser coletada |

## 5. Etapa D — PowerSync (parcial)

- **PASS (configuração local):** streams versionadas em `supabase/powersync/revocation_poc_streams.yaml` publicam somente `spaces`, `space_members`, `cards`; `mutation_receipts`, `sync_tombstones` e `card_activity` estão fora da publicação e das streams; o schema local do app (`trackPrevious` em `cards`/`space_members`) é compatível com esse desenho.
- **BLOCKED (painel remoto):** sem token de API do PowerSync Cloud não foi possível confirmar ao vivo a conexão da instância com o Supabase nem o estado atual das streams no `Mural-POC / Development`. Nenhuma alteração é necessária para esta fatia se o painel estiver como documentado na POC — a confirmar no desbloqueio.

## 6. Evidências locais reexecutadas nesta tarefa (não substituem as Etapas E–G)

Reexecução completa e reproduzível em PostgreSQL 16 descartável (Podman, removido ao fim): stub `auth` + migration da POC + migration do uploader aplicados com `ON_ERROR_STOP` (todos exit 0) e cenários S1–S9 íntegros — PUT aceito com recibo/atividade, repetição `alreadyProcessed` sem duplicar, divergência de derivação rejeitada sem aplicar, PATCH de membro aceito, troca de `space_id` rejeitada com estado intacto, não-membro rejeitado, DELETE com tombstone e cascata de atividades, ressurreição bloqueada, tabela fora de escopo rejeitada sem recibo (total de recibos do ator = apenas os aceitos). Scripts: `tools/validation/upload-7_9_7/`. Isso comprova o backend **local equivalente**, não o endpoint HTTP real.

## 7. Matriz de testes (Etapas E–G + regressão)

| Item | Resultado | Nota |
|---|---|---|
| E1 sem JWT | BLOCKED | Endpoint não implantado |
| E2 JWT inválido/expirado | BLOCKED | Idem (401 do handler testado em unidade na 7.9.8) |
| E3/E4/E5 PUT/PATCH/DELETE válidos | BLOCKED (remoto) | Equivalentes locais S1/S4/S7: PASS em PG descartável |
| E6 repetição da mesma operação | BLOCKED (remoto) | Equivalente local S2: PASS |
| E7 divergência de `operation_id` | BLOCKED (remoto) | Equivalente local S3: PASS |
| E8 sem membership | BLOCKED (remoto) | Equivalente local S6: PASS |
| E9 alteração de `space_id` | BLOCKED (remoto) | Equivalente local S5: PASS |
| E10 ressurreição/tombstone | BLOCKED (remoto) | Equivalente local S7+S8: PASS |
| E11 transitório/retry | BLOCKED (remoto) | Classificação testada no cliente (7.9.8) |
| E12 concorrência HTTP real | BLOCKED (remoto) | Concorrência SQL direta comprovada na 7.9.7/7.9.8; HTTP não |
| F online/offline/rejeição/recuperação no app | BLOCKED | Depende do endpoint real |
| G dois usuários + revogação + duas abas | BLOCKED | Depende do endpoint real e de contas de teste |
| H regressão `npm test` | **PASS** | 287/287 (26 arquivos) |
| H typecheck / lint / build | **PASS** | — |
| H scripts PG locais | **PASS** | §6 (reexecutados nesta tarefa) |

Nenhum item BLOCKED é declarado validado por equivalência local.

## 8. Problemas, riscos residuais e limitações

1. **Bloqueio de credencial/ferramenta** (causa única dos BLOCKED): sem CLI/token não há como aplicar migration, deployar função nem inspecionar o painel PowerSync a partir daqui.
2. Estado remoto presumido da POC (tabelas/roles/publicação) não pôde ser reconferido ao vivo; se divergir, a migration falha de forma segura (transação), mas a causa só aparecerá na aplicação.
3. Flags headless/container do Chrome (§7.9.5) e coordenação multiabas interna continuam como registrados nas tarefas anteriores.
4. Nenhuma evidência §14 da 7.9.8 foi produzida nesta tarefa (sem backend real, o fluxo online/offline com usuários não é executável).

## 9. Instruções para repetir/desbloquear a validação

Pré-requisitos (a prover fora deste ambiente): binário do Supabase CLI e um access token com permissão sobre o projeto `pkqhhrguvmvuszwkyakh` (ou executar os comandos a partir de uma máquina já autenticada), e acesso de leitura ao painel `Mural-POC / Development`.

```bash
supabase link --project-ref pkqhhrguvmvuszwkyakh   # conferir o ref exibido
supabase migration list                            # estado atual
supabase db push                                   # aplica 20261214210000_uploader_receipts.sql
supabase functions deploy upload-crud              # endpoint disponível
# Etapa E: PUT/PATCH/DELETE + repetição + divergência + não-membro +
# troca de space_id + tombstone + concorrência (2 HTTP simultâneos),
# conferindo recibos/atividades/tombstones via SQL Editor (leitura).
# Etapa F/G: app autenticado no navegador (online, offline->online,
# rejeição em Ajustes, segundo usuário e duas abas).
npm test && npm run typecheck && npm run lint && npm run build
```

## 10. Arquivos e confirmações

**Criado:** este relatório. **Modificados:** `AGENTS.md` (bullet de pendência do uploader na §20) e `docs/STATUS_IMPLEMENTACAO.md` (linha do uploader) — apenas para refletir o bloqueio revalidado; nenhuma especificação foi alterada por não haver decisão nova aprovada. **Não tocados:** código do aplicativo, migrations aplicadas remotamente (nenhuma), Edge Functions deployadas (nenhuma), PowerSync Cloud, secrets e o projeto `Nós`. Nenhum commit foi realizado; nenhuma credencial, JWT ou segredo consta deste relatório ou dos logs citados.

**Classificação final da tarefa: PARCIALMENTE CONCLUÍDA** — critérios de aceite remotos (§12) pendentes por bloqueio de credencial; critérios locais (revisão, backend equivalente, regressão) comprovados.
