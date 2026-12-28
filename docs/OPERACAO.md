# Operação — como rodar, aplicar mudanças e publicar

**Última atualização:** 26/12/2026

## 1. Ambientes e contas
| Peça | Valor |
|---|---|
| App publicado | Vercel, projeto `mural-notes` (repositório privado `marcosvsamancio/mural-notes`, branch `main`); cada `git push` publica |
| Supabase | projeto `Mural-teste`, ref `pkqhhrguvmvuszwkyakh` (ambiente de desenvolvimento **e** de uso real por enquanto) |
| PowerSync | Cloud, projeto `Mural-POC`, instância `Development` |
| Fora do escopo | o projeto Supabase `Nós` não deve ser tocado; não existe ambiente de produção separado |
| Custo | meta R$ 0/mês (planos gratuitos); não contratar serviço nem trocar de plano sem decisão explícita |

Segredos: **nunca** colocar `service_role`, senha do banco, segredo JWT, tokens de convite ou chaves privadas no cliente, em logs, commits ou documentos. O cliente usa só a chave `anon`/publicável.

## 2. Desenvolvimento local
Requisitos: Node 22+, npm, Git. Variáveis em `.env.local` (modelo: `.env.example`; **nunca versionar**):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
VITE_POWERSYNC_URL=...
```

| Comando | Para quê |
|---|---|
| `npm install` | dependências (rodar após cada pacote novo) |
| `npm run dev` | servidor em `http://localhost:5180/` (porta fixa; o Ninho usa a 5173) |
| `npm test` | testes (Vitest) |
| `npm run typecheck` / `npm run lint` / `npm run build` | verificações |
| `npm run dev:lan` | HTTPS na rede local para testar no celular (mkcert; certificado em `.cert/`, ignorado pelo Git) |

O service worker só existe no build publicado, não no `npm run dev`. O app fica na raiz do domínio (`BASENAME` vazio em `src/app/routing.ts`).

Se o app mostrar "Erro de sincronização" e o console disser `Attempt … to open database failed`: o navegador não conseguiu abrir o banco local (OPFS), geralmente por outra aba/processo segurando o arquivo. Feche o navegador por completo, suba `npm run dev -- --force` e recarregue. **Não limpe os dados do site sem antes conferir que não há alterações pendentes.**

## 3. Rotina de uma entrega com banco
1. `git add -A && git commit -m "…"` (antes de aplicar qualquer pacote).
2. Aplicar os arquivos (zip/PR) e rodar `npm install && npm test`.
3. Se houver migration nova, **simular**:
   `npx supabase@3.8.0 db push --remote=pkqhhrguvmvuszwkyakh --dry-run`
   Conferir que lista exatamente os arquivos esperados.
4. Aplicar: `npx supabase@3.8.0 db push --remote=pkqhhrguvmvuszwkyakh` (cada arquivo roda em transação; erro no meio = nada daquele arquivo é aplicado). Se pedir autenticação: `npx supabase@3.8.0 login`; se pedir senha do banco, digitar no terminal (nunca colar em conversa).
5. Conferir: `npx supabase@3.8.0 migration list --remote=pkqhhrguvmvuszwkyakh`.
6. **Banco antes do app:** só então `git push` (a Vercel publica o app que já espera o banco novo).
7. Se a mudança criou tabela sincronizada: ver §4.
8. Atualizar `ESTADO_E_ROTEIRO.md` §2–§3.

Sem a CLI instalada, `npx supabase@3.8.0 …` funciona. O CLI 3.x sem `--remote=<ref>` mira o banco **local**.

## 4. Tabela nova sincronizada (checklist)
1. Migration: tabela, RLS (só SELECT para membros), sem grants de escrita para `authenticated`, FK composta com `space_id`, `UNIQUE (id, space_id)` quando for pai.
2. Publicação nominal: `alter publication powersync add table public.<tabela>` (nunca `FOR ALL TABLES`) e `grant select … to powersync_role`.
3. Ampliar `upload_crud_transaction` (lista de tabelas/colunas permitidas) — sem redeploy da Edge Function.
4. **Painel do PowerSync (instância Development):** colar o conteúdo de `supabase/powersync/revocation_poc_streams.yaml` no editor de Sync Streams, validar e **publicar (Deploy)**. Salvar/validar sem publicar não basta; sem isso os registros somem do app logo após o envio.
5. Schema local em `src/sync/schema.ts` (`trackPrevious: { columns: ['space_id'] }` quando houver `space_id`); `trackMetadata` só onde necessário.
6. Esperar 1–2 minutos e recarregar o app.

## 5. Edge Function `upload-crud`
- Deploy (só quando `supabase/functions/**` mudar): `npx supabase@3.8.0 functions deploy upload-crud --use-api --yes` (o empacotamento local em contêiner falhou; `--use-api` empacota no servidor, sem Docker).
- `supabase/config.toml` define `verify_jwt = false` para a função (ela valida o JWT por dentro; o gateway rejeitaria o preflight CORS).
- Verificação rápida: POST sem `Authorization` deve devolver 401 `{"error":"unauthorized"}`; OPTIONS devolve 200 com CORS.

## 6. Autenticação e publicação
- Supabase → Authentication → URL Configuration: **Site URL** = endereço da Vercel; **Redirect URLs** = esse endereço com `/**` e `http://localhost:5180/**`.
- Vercel: variáveis `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_POWERSYNC_URL`; framework Vite; `vercel.json` já faz o rewrite para `index.html`.
- PowerSync: JWKS do Supabase, audience `authenticated`. **Development Tokens** devem ser desabilitados antes de qualquer uso mais amplo.
- Limpeza automática da Lixeira: pg_cron `purge-expired-trash` (`17 3 * * *`). Conferir com `select jobname, schedule from cron.job;`.

## 7. Backup (hoje não há rotina automatizada — fazer pelo menos antes de migrations)
Procedimento definido (manual): retenção 4 semanais + 3 mensais; duas cópias (local e disco externo); criptografar (LUKS e `age`); backup extra antes de migrations; teste de restauração trimestral em ambiente separado; **nunca** guardar senhas, tokens ou sessões; manter fora do backup os segredos administrativos (gerenciador de senhas).
- Dados: `bash tools/backup.sh` (precisa de `age` e Docker ou Podman). Salva os esquemas `public` e `private` em `~/Backups/mural/`, criptografado. Copiar também para o disco externo.
- Conferir um backup: `age -d arquivo.sql.age | head -20`.
- Restauração (ainda **não testada**): somente em projeto **novo e vazio**, com todas as migrations aplicadas e as contas recriadas com os mesmos IDs; então `age -d arquivo.sql.age | psql "<conexão do projeto novo>"`.
- Contas: o `auth` não vem no dump; restaurar exige recriar contas / redefinir senhas / mapear IDs. Manter um inventário criptografado (IDs, e-mails, participações). Não copiar tabelas internas do Auth manualmente.

## 8. Testes de banco (PostgreSQL descartável)
- `supabase/tests/*.sql` rodam contra um PostgreSQL com as migrations aplicadas em ordem; usam harness próprio com `ROLLBACK` (não pgTAP). A suíte de segurança da POC concede temporariamente `INSERT/UPDATE/DELETE` em `cards` e `space_members` a `authenticated` dentro da própria transação para continuar exercitando as políticas RLS.
- `tools/validation/` guarda os experimentos das tarefas 7.x/8.x (locks, normalização, upload, E2E); servem de modelo para novas validações, não rodam no CI.

## 9. Testes em aparelho real (pendentes)
Revogação ao vivo; troca de conta durante sincronização; offline prolongado após revogação; duas abas; Zen Browser; reabertura completa do navegador. Registrar o resultado em `ESTADO_E_ROTEIRO.md` §2.
