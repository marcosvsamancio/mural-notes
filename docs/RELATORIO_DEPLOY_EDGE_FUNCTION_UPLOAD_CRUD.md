# Relatório — Implantação da Edge Function `upload-crud` no `Mural-teste` (continuação da 7.9.9)

**Data:** 14/12/2026
**Destino:** Supabase `Mural-teste`, ref `pkqhhrguvmvuszwkyakh` (vinculado no CLI) — único ambiente tocado.
**Resultado: função implantada e verificada sem enviar operações.**

## 1. Configuração criada

- Novo arquivo `supabase/config.toml` (mínimo, sem sobrescrever nada — o arquivo não existia):
  `project_id = "pkqhhrguvmvuszwkyakh"` e `[functions.upload-crud] verify_jwt = false`, com comentário justificando: a função valida o JWT internamente via `auth.getUser()` e rejeita com 401 quem não está autenticado; `verify_jwt=false` evita que o gateway rejeite o preflight CORS (`OPTIONS` sem `Authorization`) antes da função responder.
- Sintaxe validada (`tomllib`): `{'project_id': 'pkqh…', 'functions': {'upload-crud': {'verify_jwt': False}}}`.

## 2. Projeto e migration confirmados antes do deploy

- CLI 3.6.0 (binário já presente no cache npx local; nada foi instalado), autenticado na conta do responsável.
- `supabase projects list`: `Mural-teste` com `linked: true` e status `ACTIVE_HEALTHY` — ref conferida caractere a caractere com a autorizada.
- `supabase migration list --remote`: duas migrations no histórico — a da POC (`20261211234814`, versão registrada quando foi aplicada) e **`20261214210000` (uploader) aplicada**, como informado. Nenhuma migration foi executada nesta etapa.

## 3. Deploy

- 1ª tentativa (`functions deploy upload-crud`): o CLI exigiu confirmação explícita em modo agente — reexecutado com `--yes` ao amparo da autorização expressa desta tarefa.
- O bundling local em container falhou (`entrypoint path does not exist` no runtime local; nenhuma alteração remota ocorreu nessa tentativa).
- Retentativa com **`--use-api`** (bundle server-side, sem Docker local): sucesso — assets enviados `upload-crud/index.ts` e `_shared/operationIdentity.ts`, resposta `{"message":"Deployed Functions."}` para o projeto `pkqhhrguvmvuszwkyakh`.
- `supabase functions list` confirma: **`upload-crud` ACTIVE, version 1, `verify_jwt: false`**, bundle `ezbr_sha256 d934e1a1…1d63`.
- Nenhum secret foi alterado; nenhuma outra função foi implantada.

## 4. Verificação (sem operações de teste)

| Teste | Resultado |
|---|---|
| `POST /functions/v1/upload-crud` sem `Authorization`, corpo `{}` | **401** `{"error":"unauthorized"}` ✅ conforme esperado |
| `OPTIONS` preflight (`Origin` + `Access-Control-Request-*`) | **200** com `access-control-allow-origin: *`, `allow-headers: authorization, x-client-info, apikey, content-type`, `allow-methods: POST, OPTIONS` ✅ |

Nenhuma operação CRUD foi enviada nesta etapa.

## 5. Pendências para a validação integrada (próxima etapa controlada)

1. Matriz HTTP real (Etapa E da 7.9.9): sem JWT, JWT inválido, PUT/PATCH/DELETE, repetição, divergência de derivação, não-membro, troca de `space_id`, tombstone e concorrência — conferindo recibos/atividades/tombstones no PostgreSQL.
2. Fluxo no aplicativo autenticado (Etapa F): online, offline→online, rejeição registrada em Ajustes e reprocessamento.
3. Dois usuários e duas abas (Etapa G).
4. Inspeção remota das Sync Streams no painel PowerSync (bloqueio de acesso registrado em `RELATORIO_INSPECAO_POWERSYNC_DESENVOLVIMENTO.md`; a exportação manual pelo usuário segue o caminho mais curto).

## 6. Arquivos e confirmações

**Criados:** `supabase/config.toml` (configuração desta implantação) e este relatório. **Alterado:** `docs/STATUS_IMPLEMENTACAO.md` (linha do uploader). Nenhuma outra alteração local ou remota: sem migrations executadas, sem secrets tocados, sem commits, sem acesso ao projeto `Nós` ou a produção.
