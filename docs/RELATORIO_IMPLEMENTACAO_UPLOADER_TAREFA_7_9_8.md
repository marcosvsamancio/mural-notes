# Relatório — Implementação integrada do uploader em ambiente de desenvolvimento (Tarefa 7.9.8)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Classificações:** `[IMPLEMENTADA]` = código + evidência de teste correspondente · `[COMPROVADO]` = executado e observado · `[PENDENTE]` = bloqueado/não executado (motivo explícito).

## 1. Resumo executivo

A primeira fatia funcional completa do upload foi implementada e validada **localmente de ponta a ponta até a fronteira do endpoint**: loop do cliente sobre o SDK real (memória e OPFS em navegador), quarentena T1–T4, recorder com conteúdo, reprocessamento explícito, UX mínima em Ajustes, Edge Function TypeScript/Deno e rotina transacional PostgreSQL com idempotência — esta última validada em PostgreSQL 16 real descartável (9 cenários + concorrência + grants) e a derivação com paridade total cliente×TypeScript×PL/pgSQL.

**Bloqueio externo isolado [PENDENTE]:** a aplicação/deploy nos ambientes autorizados **não foi executado** — o projeto foi identificado inequivocamente como `Mural-teste` (host `pkqhhrguvmvuszwkyakh.supabase.co` confere com o JWKS documentado na POC), mas neste ambiente não há Supabase CLI, Deno nem token de acesso (verificado; `.env.local` só tem chaves públicas do cliente). Nenhum contorno foi tentado; migrations e função estão prontas para aplicação assim que a credencial existir (§15).

## 2. Arquitetura implementada

```
Cliente (PowerSync 2.7.2)
  getNextCrudTransaction()
  -> processCrudTransaction (snapshot profundo, espaço único, op estrito)
  -> handler HTTP: POST {operationId, powersyncClientId, crudClientIds,
                         routingSpaceId, entries} + Bearer JWT da sessão
       |
Edge Function upload-crud (Deno): valida JWT (auth.getUser) -> actor=sub
  -> recalcula operation_id (Alternativa A, _shared) e compara
  -> rpc upload_crud_transaction (service_role)
       |
PostgreSQL: BEGIN
  -> INSERT receipt primeiro (serialização) -> locks/aplicação/atividade
  -> COMMIT -> {status: accepted|permanent-rejection, operationId, ...}
Cliente: accepted -> complete(); permanent -> recorder local -> complete();
         transitório/401/malformada -> lança (SDK retenta)
         estrutural local -> quarentena T1/T2/T3/T4 -> complete só em T1/T2
```

## 3. Migrations e objetos criados

Arquivo versionado `supabase/migrations/20261214210000_uploader_receipts.sql` **[IMPLEMENTADA, validada localmente; não aplicada remotamente]**:

- `public.mutation_receipts` — PK `(actor_id, operation_id)`, `result`, `processed_at`; RLS ligada, zero grants a `anon`/`authenticated`; fora da publicação.
- `public.sync_tombstones` — PK `(entity_type, entity_id)`, `space_id`, `deleted_at`, `operation_id` anulável (correlação), CHECK dos 5 tipos do §2.16; idem privada.
- `public.card_activity` mínima — FK composta `(card_id, space_id)→cards`, tipos `created/updated/commented` (só os dois primeiros são gerados nesta fatia; `comments` não existe no schema remoto atual, logo sem `comment_id` — limitação registrada).
- `UNIQUE(id, space_id)` em `cards` (base das FKs compostas).
- `private.derive_operation_id(text, text, bigint[])` — derivação v1 com `pg_catalog.sha256` nativo (sem extensão).
- `public.upload_crud_transaction(actor, operation, clientId, crudIds, routingSpace, entries)` — `SECURITY DEFINER`, `search_path=''`, executável **somente por `service_role`** (revogado de `public/anon/authenticated`): valida estrutura e clientIds declarados, recalcula e compara o id, insere o recibo primeiro (serialização), resolve espaço autoritativo com lock do espaço→card, membership vigente, tombstone, imutabilidade de `space_id`/`created_by`, aplica PUT/PATCH/DELETE **somente em `cards`** sequencialmente na ordem entregue, grava atividade (máx. 1 por card por operação), DELETE grava tombstone na mesma tx; rejeição permanente desfaz recibo+efeitos via subtransação e responde o desfecho genérico `{status:'permanent-rejection', code:'rejected'}`.

## 4. Edge Function e transação PostgreSQL

`supabase/functions/upload-crud/index.ts` **[IMPLEMENTADA, não deployada]**: CORS/OPTIONS; exige Bearer; `auth.getUser(token)` com cliente anon+header (mecanismo oficial) → `actorId = user.id` exclusivamente; payload validado estruturalmente; recalcula o id (Alternativa A) antes da RPC; chama a RPC com cliente `service_role`; erros não classificados da RPC viram 500 genérico (transitório). Segredos só via `Deno.env`.

## 5. Derivação de identidade e vetores

- Cliente: `operationIdentity.ts` (inalterado). Servidor TS: cópia delimitada em `supabase/functions/_shared/operationIdentity.ts` (deploy empacota só `functions/`). PostgreSQL: `private.derive_operation_id`.
- **Paridade [COMPROVADO]:** os 5 vetores da 7.9.2 são idênticos nos três lados — cliente×TS no teste `operationIdentityParity.test.ts` (5 vetores + ordem) e cliente×PL/pgSQL no experimento local (5/5 `true`). Runtime Deno não instalado neste ambiente: a execução Playwright/Deno do módulo não foi feita; o módulo é TS puro sem APIs de runtime.

## 6. Idempotência e concorrência HTTP/SQL

Validado em PG16 local descartável (container Podman removido; scripts em `tools/validation/upload-7_9_7/`):

- PUT aceito → recibo + atividade `created` = 1 (S1); repetição idêntica → `alreadyProcessed: true`, atividade continua 1 (S2).
- Divergência de derivação → rejeição genérica, card não criado (S3).
- PATCH por outro membro aceito; PATCH tentando trocar `space_id` rejeitado, estado intacto (S4/S5).
- Não membro → rejeição genérica idêntica (S6).
- DELETE aceito → card some, tombstone criado, atividades somem em cascata; PUT seguinte sobre o id tombstonado rejeitado (S7/S8).
- Tabela fora de escopo (`space_members`) → rejeição, e recibos permanentes não existem para rejeitados (S9: contagem confere só aceitos).
- **Concorrência real contra a RPC:** duas sessões simultâneas, mesmo `(actor, operation_id)` → uma `alreadyProcessed:false`, outra `true`, exatamente 1 atividade. Grants: `authenticated` recebe *permission denied* ao ler `mutation_receipts` e ao executar a RPC.

HTTP ponta-a-ponta (Edge real) **[PENDENTE]** pelo bloqueio da §1; o contrato HTTP do cliente está testado com fetch simulado (§11).

## 7. Schema local e PowerSync

`src/sync/schema.ts` **[IMPLEMENTADA]**: `trackPrevious:{columns:['space_id']}` em `cards` e `space_members` (7.9.4); novas tabelas `localOnly` `upload_quarantine` e `upload_rejection_records`. Disponibilidade de `space_id` em PATCH/DELETE provada em teste de integração com o schema do app (loop real). Nenhuma alteração foi feita no PowerSync Cloud (sem API/credencial neste ambiente) — as Sync Streams existentes (3 tabelas) permanecem corretas para esta fatia; tabelas privadas fora da publicação. Logout: `disconnectAndClear({soft:false, clearLocal:false})` preserva as tabelas `localOnly` no arquivo do próprio usuário (arquivos separados por usuário).

## 8. Loop do uploader

`src/sync/uploader.ts` **[IMPLEMENTADA]**: `createUploadHandler` (serializa Alternativa A, mapeia o formato wire `{status}` → contrato `{kind}`, classifica 401/5xx/malformada/divergente como transitório) e `runUploadLoop`/`createMutationUploader` sobre `getNextCrudTransaction()` + `processCrudTransaction` + recorder/quarentena, sem `getCrudBatch`. Fiação no serviço: `PowerSyncService` aceita `createUploader` opcional e passa `upload` ao `connect()` do SDK (`UploadOptions`); o serviço padrão monta o uploader real somente com Supabase configurado — sem configuração, permanece download-only como antes.

## 9. Quarentena e recorder

`src/sync/uploadProblems.ts` **[IMPLEMENTADA]**: serializador canônico próprio (chaves ordenadas; tags para `undefined`/`bigint`/não finitos/`-0`; rejeita ciclos, `Date`, funções, esparsos, acessores), captura T1/T2 com dedupe por `operation_id` ou hash SHA-256 do conteúdo (colisão com conteúdo divergente preserva ambas — testado), read-back com comparação profunda antes de `complete()`, diagnóstico T3 sem conteúdo e sem `complete()`, falha de persistência T4 sem `complete()`. Recorder de rejeições grava conteúdo integral, código, entidade/espaço e status, dedupe por operação, read-back verificado; falha do recorder ⇒ transitório sem `complete()`. Reprocessamento explícito de quarentena e de rejeições reconstrói a transação da cópia e a submete ao caminho normal; estruturalmente inválidas voltam `still-invalid` sem envio fingido.

## 10. UX implementada

`UploadProblemsSection` em Ajustes **[IMPLEMENTADA]**: indicador com contagens (incl. bloqueadas não preserváveis), lista com motivo/data/entidade/espaço/estado, selo "dependente de operação em quarentena" por correlação de entidade, detalhes do conteúdo preservado, ações **Reprocessar** e **Descartar** com confirmação; em T3 o botão é "Dispensar diagnóstico" com texto explícito de que a fila continua bloqueada. Sem dados sensíveis além das próprias operações locais do usuário.

## 11. Testes e resultados

Baseline antes da tarefa: **246 testes**. Final: **287 testes aprovados** (26 arquivos), typecheck/lint/build aprovados.

| Área | Evidência |
|---|---|
| Identidade/paridade | `operationIdentityParity.test.ts` (cliente×TS servidor, 5 vetores + ordem) + PG (5/5, §6) |
| Backend (PG local) | Cenários S1–S9 da §6 + concorrência na RPC real + grants |
| Contrato/loop | `uploader.test.ts`: aceito/complete; PATCH+DELETE com `space_id` rastreado; transitório preserva fila e repete o mesmo `operation_id`; permanente registrada antes do complete; recorder falho não completa; multi-espaço em quarentena e fila avança; troca de `space_id` quarentenada e reprocesso `still-invalid`; T4 preserva fila; T3 diagnostica sem completar; cadeia dependente PUT→PATCH rejeitado→reprocessos aceitos; classificação HTTP (200 accepted/already/permanent, 401, 500, divergente, malformada, rede) |
| Quarentena/serializador | `uploadProblems.test.ts`: ordenação canônica, tags (undefined/bigint/NaN/-0), rejeição de Date/função/ciclo/esparso, T1 dedupe, T2 por hash, colisão preserva ambas, recorder com read-back |
| Schema/serviço/UX | `schema.test.ts` (trackPrevious + localOnly), `powerSyncService.test.ts` (fiação `upload`, `clearLocal:false`), `UploadProblemsSection.test.tsx` |

## 12. Validação no navegador

**[COMPROVADO parcialmente]** Chrome real (159, Flatpak) via CDP, OPFS com o schema do aplicativo e o loop real (`src/opfs-harness/main.ts` etapa `upload-persist`, driver `tools/validation/opfs-793/uploader-driver.mjs`): create processou 1 e quarentenou 1 (multi-espaço) com `handlerCalls=1`, fila drenada; após **encerrar e reabrir o navegador** no mesmo perfil: mesmo `getClientId()`, quarentena persistida (1, `multiple-spaces`), fila vazia. Handler em página foi um dublê em memória — **não** a Edge Function real.

**Não executados [PENDENTE]:** itens 1–16 do §14 com usuários reais do `Mural-teste` (login, distribuição a outro usuário, endpoint HTTP real, duas abas com loop). Nada disso é declarado validado.

## 13. Arquivos criados e modificados

**Criados:** `supabase/migrations/20261214210000_uploader_receipts.sql`, `supabase/functions/_shared/operationIdentity.ts`, `supabase/functions/upload-crud/index.ts`, `src/sync/uploadProblems.ts`, `src/sync/uploader.ts`, `src/sync/UploadProblemsSection.tsx` (+`.module.css`), testes `src/sync/{uploadProblems,uploader,operationIdentityParity,UploadProblemsSection}.test.*`, `tools/validation/upload-7_9_7/{local-pg-stub,rpc-scenarios}.sql`, `tools/validation/opfs-793/uploader-driver.mjs`, este relatório.
**Modificados:** `src/sync/schema.ts` (+teste), `src/sync/powerSyncDatabase.ts`, `src/sync/powerSyncService.ts` (+teste), `src/sync/PowerSyncProvider.test.tsx`, `src/test/fakePowerSyncDatabase.ts`, `src/pages/SettingsPage.tsx`, `src/opfs-harness/main.ts` (harness experimental), `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` (novas §§7.2–7.4 aditivas), `docs/STATUS_IMPLEMENTACAO.md` (linha do uploader).
Experimental temporário removido: perfil descartável do Chrome e servidor Vite da validação; container PG dos testes §6 removido.

## 14. Pendências e limitações

- **[PENDENTE — bloqueio externo]** Aplicar migration e deployar a Edge Function no `Mural-teste`, configurar/validações no PowerSync Development e rodar o §14 completo: faltam Supabase CLI, Deno e token de acesso neste ambiente. A função e a migration estão prontas e validadas localmente contra o schema da POC.
- Fatia de tabelas: só `cards` na fila (demais tabelas do schema definitivo ainda não existem no remoto); `card_activity` sem `comment_id`; DELETE de card aceito nesta fatia grava tombstone na mesma tx (fluxo definitivo completo do §4 — calendário etc. — fica para a fatia de exclusão definitiva).
- Multiabas: loop em duas abas simultâneas não foi exercitado (risco mitigado por recibo; ver 7.9.7 §7.3).
- Resolver de reprocessamento usa o `powersyncClientId` atual do banco — correto para reprocessar no mesmo dispositivo; reprocessar quarentena de outro dispositivo não é suportado (cópias são locais por desenho).

## 15. Instruções de operação no ambiente de desenvolvimento

Quando houver credencial/CLI do projeto `Mural-teste` (ref. já conferida):
1. `supabase link --project-ref <ref-do-Mural-teste>` e `supabase db push` (aplica `20261214210000_…`); conferir com `supabase migration list`.
2. `supabase functions deploy upload-crud` (segredos padrão da plataforma; `SUPABASE_SERVICE_ROLE_KEY` nunca no cliente).
3. Confirmar no painel PowerSync `Mural-POC / Development` que as streams seguem só com `spaces/space_members/cards` (nada novo a publicar para esta fatia).
4. Rodar o app (`npm run dev`), autenticar, criar/editar cartão, conferir recibo/atividade via SQL Editor e a seção de problemas em Ajustes; repetir edição offline→reconexão.
5. Reexecutar: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` e, com PG local, `tools/validation/upload-7_9_7/rpc-scenarios.sql`.

Nenhum commit foi realizado. `Nós`/produção não foram acessados. Os ambientes declarados como não executados acima permanecem pendentes de credencial específica, fora deste ambiente.
