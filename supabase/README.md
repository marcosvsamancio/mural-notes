# Supabase — banco, função de envio e testes

Referências: contrato em `../docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md`; lista e propósito das migrations em `../docs/ESTADO_E_ROTEIRO.md` §3; como aplicar em `../docs/OPERACAO.md` §3.

## Conteúdo
- `migrations/` — SQL versionado, aplicado com `supabase db push`; nunca editar uma migration já aplicada (criar outra).
- `functions/upload-crud/` — Edge Function que valida o JWT, recalcula o `operation_id` e chama `upload_crud_transaction` com `service_role`. `functions/_shared/operationIdentity.ts` é a cópia, para o servidor, do algoritmo do cliente (`src/sync/operationIdentity.ts`); os dois devem permanecer idênticos (vetores de teste de paridade).
- `powersync/revocation_poc_streams.yaml` — Sync Streams de referência (edition 3); a versão que vale é a publicada no painel do PowerSync.
- `config.toml` — `verify_jwt = false` para `upload-crud`.
- `tests/` — testes SQL com harness próprio (`ROLLBACK` no fim): `revocation_poc_security.sql` (segurança da POC, 82 verificações), `space_invites.sql`, `space_link_invites.sql`, `trash_purge.sql`, `upload_hardening.sql`.

## Convenções
- Funções `SECURITY DEFINER`: `SET search_path = ''`, nomes totalmente qualificados, `REVOKE ALL … FROM PUBLIC, anon` e `GRANT EXECUTE` só a quem precisa. Funções de gatilho não recebem `EXECUTE` para os papéis do cliente.
- Tabelas de apoio (`mutation_receipts`, `sync_tombstones`, `space_invites`, `space_link_invites`) são privadas: RLS ligada, sem grants a `anon`/`authenticated`, fora da publicação do PowerSync.
- O cliente não escreve direto em `cards` nem em `space_members`; escrita de dados sincronizados passa pelo endpoint de envio, e o resto por RPC.
- `CHECK` e gatilhos sempre null-safe (`IS NOT DISTINCT FROM`).
- Publicação `powersync`: sempre nominal por tabela.

## Testar uma migration
Subir um PostgreSQL descartável, aplicar todas as migrations em ordem e rodar os arquivos de `tests/` (a suíte da POC pressupõe `auth.users` e `auth.uid()` simulados com `request.jwt.claim.sub`). Para novos testes, seguir o modelo de `space_link_invites.sql`.
