# Supabase + PowerSync — prova de revogação (segunda prova técnica)

> **Atualização (12/12/2026) — POC executada × integração do cliente.**
> Este diretório contém a **POC de revogação**, que **já foi executada** em
> Supabase Cloud (`Mural-teste`) + PowerSync Cloud (`Mural-POC / Development`)
> e aprovada no escopo mínimo de três tabelas — ver
> `docs/RELATORIO_POC_REVOGACAO_POWERSYNC.md`. As seções abaixo preservam o
> roteiro de preparação/execução da POC tal como foi escrito antes da
> execução; onde houver divergência sobre o que já foi executado, prevalece
> o relatório da POC e `docs/STATUS_IMPLEMENTACAO.md`.
>
> Separadamente, a **integração do cliente React com Supabase Auth** foi
> implementada no aplicativo (`src/auth/`, tela `/entrar`, com testes
> automatizados usando cliente Supabase mockado). Ela usa apenas a chave
> pública/anon do projeto em variáveis `VITE_SUPABASE_URL` /
> `VITE_SUPABASE_ANON_KEY` (`.env.example`) e **não** altera migrations, RLS,
> Sync Streams nem a configuração do PowerSync. A integração do cliente com
> o PowerSync Service continua pendente.

Este diretório prepara a **prova técnica 2**: validar, com Supabase e PowerSync
reais, que a remoção de um participante de um espaço revoga o acesso aos dados
daquele espaço sem afetar os demais.

O texto original da preparação afirmava que nada havia sido executado; esse
estado foi superado pela execução registrada no relatório da POC (acima).

## Estado atual

| Item | Estado |
| - | - |
| Migração SQL mínima (`spaces`, `space_members`, `cards`) | Preparada |
| RPC transacional `public.create_space(text)` | Preparada |
| Revisão estática de segurança | Revisada |
| Testes de segurança em SQL (13 grupos) | Preparados |
| Rascunho de Sync Streams | Preparado |
| Sintaxe das Sync Streams (parser oficial, sem instância) | Validada (0 erros) |
| Comandos administrativos (role, grants, verificação de owner/ACL) | Documentados |
| Aplicação da migração no Supabase | Ainda não executado |
| Criação do `powersync_role` | Ainda não executado |
| Configuração do PowerSync Cloud | Ainda não executado |
| Publicação das Sync Streams | Ainda não executado |
| Execução dos testes de segurança | Ainda não executado |
| Testes HTTP pela Data API com sessões reais | Ainda não executado |
| Instalação de `@supabase/supabase-js` e POC 2 no cliente | Pendente de decisão |
| Conexão do PowerSync ao Supabase (IPv6) | Pendente de decisão |

## Arquivos

| Arquivo | Finalidade |
| - | - |
| `migrations/20261211190000_revocation_poc_schema.sql` | Schema mínimo, RPC de criação, RLS, funções, triggers, ownership e publicação `powersync`. |
| `powersync/revocation_poc_streams.yaml` | Rascunho das Sync Streams, filtradas por `auth.user_id()`. |
| `tests/revocation_poc_security.sql` | 13 grupos de testes de RLS/integridade/RPC, com `ROLLBACK` no final. |
| `README.md` | Este documento: ordem de execução, comandos manuais e limitações. |

## Escopo e o que fica de fora

Incluído:

- três tabelas apenas: `spaces`, `space_members`, `cards`;
- criação de espaço exclusivamente pela RPC transacional `create_space`;
- RLS por associação, com `space_members` como fonte de autorização;
- autoria e `space_id` imutáveis após a criação;
- exclusão em cascata de associações e cartões ao excluir o espaço;
- publicação de replicação restrita às três tabelas;
- testes reproduzíveis com dois usuários fictícios e três espaços.

Fora do escopo (não implementar agora):

- convites, perfis, etiquetas, comentários, lixeira e as demais tabelas de
  `AGENTS.md`, seção 22;
- transferência de propriedade ou alteração de papéis;
- tombstones, idempotência de upload, LWW por campo;
- integração com Google Calendar;
- o schema local definitivo do aplicativo.

## Modelo mínimo

- `spaces`: `id`, `name`, `created_by` (default `auth.uid()`), `created_at`.
- `space_members`: `space_id`, `user_id`, `role` (`owner`/`member`),
  `joined_at`; PK composta `(space_id, user_id)`.
- `cards`: `id`, `space_id`, `type`, `title`, `body`, `created_by` (default
  `auth.uid()`), `created_at`, `updated_at`.

Regras relevantes:

- `cards.space_id` e `spaces.id` usam `on delete cascade`;
- `created_by` usa `on delete restrict` (excluir a conta de um autor com
  espaços/cartões exige tratamento futuro);
- `updated_at` é definido por trigger no servidor, não pelo cliente;
- `space_id`, `created_by`, `created_at` e `id` não podem ser alterados por
  `UPDATE` (trigger `enforce_immutable_columns`).

### Criação de espaço (RPC)

A criação de espaço é **somente online** e passa por:

```sql
select public.create_space('Nome do espaço');
```

- a função recebe **apenas o nome**; `created_by` e a associação `owner` são
  derivados de `auth.uid()`, nunca informados pelo cliente;
- espaço e associação são criados na **mesma transação**: se o segundo
  `INSERT` falhar, o primeiro é desfeito;
- a função é `SECURITY DEFINER`, com `set search_path = ''` e nomes
  qualificados, para ignorar RLS nos dois `INSERT`s sem abrir acesso direto;
- `authenticated` recebe `EXECUTE`; `anon` não recebe;
- o nome é normalizado com `btrim` e validado (1 a 120 caracteres; a tabela
  tem a mesma constraint);
- **não existe política de INSERT em `spaces`**: um `INSERT` direto de
  `authenticated` falha com `42501`. A RPC é o único caminho suportado.

A RPC não recebe `space_id`, `user_id` nem `role`; portanto não é possível
usá-la para criar espaço em nome de outra pessoa ou com outro proprietário.

## Segurança aplicada

### RLS e associação

As três tabelas têm RLS habilitada e **não** usam `FORCE ROW LEVEL SECURITY`.

- `spaces`: leitura por membro; `UPDATE` por membro; exclusão apenas pelo
  criador (e ainda assim exigindo associação). Sem política de `INSERT`.
- `space_members`: leitura por membro do espaço. `INSERT` apenas pelo criador,
  e apenas com `role = 'member'` e `user_id <> auth.uid()`. `DELETE` apenas
  pelo criador (removendo outra pessoa) ou pelo próprio usuário (saída).
  **Não existe política de `UPDATE`**: qualquer tentativa de alterar `role`,
  `user_id` ou `space_id` afeta **0 linhas**, sem erro, mesmo para o criador.
- `cards`: leitura, escrita e exclusão apenas por membro do espaço. A autoria
  da inserção precisa ser o próprio usuário autenticado.

Além da RLS, o trigger `space_members_immutable_columns` bloqueia alterações de
`space_id`, `user_id` e `joined_at` mesmo para o owner do banco (defesa em
profundidade contra `service_role` ou políticas futuras). O trigger
`space_members_prevent_creator_removal` impede remover a linha do criador,
exceto durante a exclusão do próprio espaço (cascade).

### Funções e ownership

`private.is_space_member(uuid)`, `private.is_space_creator(uuid)` e
`private.prevent_creator_membership_removal()`:

- não recebem `user_id`; derivam o usuário de `auth.uid()`;
- são `SECURITY DEFINER`;
- usam `set search_path = ''` e nomes qualificados;
- `is_space_member` e `is_space_creator` têm `EXECUTE` revogado de
  `PUBLIC`/`anon` e concedido apenas a `authenticated`;
- ficam no schema `private`, fora dos schemas expostos pela Data API.

As funções de trigger (`enforce_immutable_columns`, `set_updated_at`,
`mark_space_deletion` e `prevent_creator_membership_removal`) **não** recebem
`EXECUTE` para roles do cliente. O PostgreSQL não verifica `EXECUTE` no
disparo do trigger; a permissão só é exigida na criação, feita pelo owner da
tabela. O owner mantém os privilégios implicitamente.

A migração **não assume que o owner se chama `postgres`**. Ela:

1. descobre o owner real de `public.spaces`;
2. falha explicitamente se `FORCE ROW LEVEL SECURITY` estiver habilitado nas
   três tabelas (o owner deixaria de ignorar RLS);
3. concede `USAGE, CREATE` no schema `private` a esse owner;
4. alinha o owner das funções `SECURITY DEFINER` ao owner das tabelas;
5. falha com mensagem clara se não puder executar o `ALTER ... OWNER`.

Sem esse alinhamento, funções `SECURITY DEFINER` pertencentes a um role sem
acesso às tabelas (ou sujeito a RLS) quebrariam as políticas com erro de
permissão ou recursão.

### Privilégios

- `anon`: nenhum privilégio nas tabelas e nas funções. A migração revoga
  `ALL` de `anon` **e** de `authenticated` e devolve a `authenticated` apenas
  `SELECT/INSERT/UPDATE/DELETE` — isso remove `TRUNCATE` e outros privilégios
  herdados dos default privileges do Supabase.
- `authenticated`: as quatro operações nas tabelas, sempre filtradas por RLS,
  e `EXECUTE` apenas em `is_space_member`, `is_space_creator` e
  `create_space`; as funções de trigger não recebem `EXECUTE`.
- `service_role`: não é usada no cliente e não é necessária para esta prova.

### Replicação e publicação

- A publicação criada pela migração se chama `powersync` e contém somente
  `spaces`, `space_members` e `cards`.
- Se a publicação já existir, a migração **não a altera silenciosamente**. Ela
  falha se encontrar:
  - `FOR ALL TABLES`;
  - `FOR TABLES IN SCHEMA` (quando `pg_publication_namespace` existir);
  - tabelas fora das três;
  - row filter (`prqual`) ou lista de colunas (`prattrs`) em qualquer tabela
    publicada (PG 15+). Proteção conservadora: o PowerSync precisa replicar a
    tabela completa; filtros reduziriam silenciosamente os dados no WAL;
  - `INSERT`, `UPDATE` ou `DELETE` desabilitados na publicação.
- `TRUNCATE` publicado gera apenas `WARNING`, porque é o padrão do Postgres e
  o aplicativo não usa `TRUNCATE`.
- No fim, um post-check confirma que existem exatamente as três tabelas.
- As três tabelas têm PK e `REPLICA IDENTITY` padrão (PK), suficiente para
  `UPDATE`/`DELETE`. `REPLICA IDENTITY NOTHING` e `wal_level <> logical` fazem
  a migração falhar.
- O role de replicação precisa de `REPLICATION` e `BYPASSRLS`; sem `BYPASSRLS`
  o PowerSync emite `PSYNC_S1145` quando a tabela tem RLS.
- O role de replicação recebe apenas `SELECT` nas três tabelas.

Limitações da publicação:

- o PowerSync lê **todo o WAL publicado**, mesmo de tabelas fora das Sync
  Streams. Por isso a publicação é restrita e não usa `FOR ALL TABLES`;
- adicionar tabelas no futuro exige `ALTER PUBLICATION ... ADD TABLE` manual
  (a migração atual não descobre tabelas novas);
- alterar a publicação exige ser owner dela (normalmente o role que a criou);
- a prova não cobre replicação de DDL, só de dados.

## Ordem de execução futura (manual)

Nada abaixo deve ser executado sem aprovação explícita. Use o projeto Supabase
de **teste** (São Paulo, plano Free) e uma instância de teste do PowerSync.

### 1. Revisar e aplicar a migração

Opção A — SQL Editor do projeto de teste:

1. abra o arquivo `migrations/20261211190000_revocation_poc_schema.sql`;
2. cole o conteúdo inteiro no SQL Editor e execute uma vez;
3. confirme que não houve erro.

Opção B — CLI do Supabase (não instalada neste ambiente):

```bash
supabase link --project-ref <REF_DO_PROJETO_DE_TESTE>
supabase db push
```

A CLI não está instalada e o projeto não está vinculado. `db push` aplica a
migração no projeto remoto; não execute sem revisar o diff.

Criar ou alterar a publicação exige privilégio elevado (superuser ou
`CREATE` no banco, conforme a versão do Postgres). Rode o arquivo pelo SQL
Editor como owner do projeto/banco; se a sessão não puder criar a publicação, a
migração falha com erro claro e nada é publicado pela metade.

**Importante:** a migração não é re-executável por inteiro. Os `CREATE TABLE`,
triggers, policies e a RPC falham se já existirem (comportamento intencional
para não mascarar diferenças). Os blocos da publicação são idempotentes. Use
um projeto/banco de teste limpo ou uma migração nova para ajustes.

### 2. Verificar schema, owner e ACL

```sql
-- RLS habilitada e não forçada
select relname, pg_get_userbyid(relowner) as owner,
       relrowsecurity, relforcerowsecurity
from pg_class
where relname in ('spaces', 'space_members', 'cards');

-- Políticas criadas
select schemaname, tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('spaces', 'space_members', 'cards')
order by tablename, policyname;

-- Funções: owner, SECURITY DEFINER e search_path
select n.nspname, p.proname, pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef, p.proconfig
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where (n.nspname = 'private' and p.proname in (
         'is_space_member',
         'is_space_creator',
         'enforce_immutable_columns',
         'set_updated_at',
         'mark_space_deletion',
         'prevent_creator_membership_removal'
       ))
   or (n.nspname = 'public' and p.proname = 'create_space')
order by n.nspname, p.proname;

-- ACL efetiva (funções)
select p.oid::regprocedure as funcao,
       pg_catalog.has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname in ('private', 'public')
  and p.proname in (
    'is_space_member', 'is_space_creator', 'create_space',
    'enforce_immutable_columns', 'set_updated_at',
    'mark_space_deletion', 'prevent_creator_membership_removal'
  );

-- ACL de schema e tabelas
select pg_catalog.has_schema_privilege('anon', 'private', 'usage') as anon_usage_private,
       pg_catalog.has_schema_privilege('authenticated', 'private', 'usage') as authenticated_usage_private;

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('spaces', 'space_members', 'cards')
order by table_name, grantee, privilege_type;

-- Publicação e tabelas publicadas
select pubname, puballtables, pubinsert, pubupdate, pubdelete, pubtruncate
from pg_publication
where pubname = 'powersync';

select schemaname, tablename
from pg_publication_tables
where pubname = 'powersync'
order by schemaname, tablename;

-- Row filters e listas de colunas (somente PG 15+; a migração rejeita ambos)
select c.oid::regclass as tabela,
       pr.prqual is not null as tem_row_filter,
       pr.prattrs is not null as tem_lista_de_colunas
from pg_publication_rel as pr
join pg_publication as p on p.oid = pr.prpubid
join pg_class as c on c.oid = pr.prrelid
where p.pubname = 'powersync'
order by 1;

-- RPC exposta no schema cache
select p.oid::regprocedure, p.prosecdef, p.proconfig
from pg_proc as p
where p.oid = 'public.create_space(text)'::regprocedure;
```

Resultado esperado: três tabelas com `relrowsecurity = true` e
`relforcerowsecurity = false`; funções `SECURITY DEFINER` com owner igual ao
owner das tabelas e `search_path` fixo; `anon` sem `EXECUTE`/`USAGE`;
`authenticated` com `EXECUTE` apenas nas funções de autorização e na RPC
(não nas funções de trigger); publicação com exatamente as três tabelas.

### 3. Executar os testes de segurança

Com `psql` (não instalado neste ambiente) ou pelo SQL Editor do projeto de
teste:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/tests/revocation_poc_security.sql
```

O script cria dois usuários fictícios em `auth.users`, executa os 13 grupos de
testes e termina com `ROLLBACK`. Não execute em produção.

O arquivo é SQL puro, com um harness próprio; **não** é um arquivo pgTAP e,
portanto, não é executado por `supabase test db` sem adaptação. Use `psql` ou o
SQL Editor.

Garantias do harness:

- tudo roda em uma única transação e termina com `ROLLBACK`; nenhum usuário,
  espaço ou cartão real é alterado;
- os IDs de fixture são checados antes da inserção; se já existirem, o script
  aborta;
- a sessão precisa poder assumir `authenticated` e `anon`; caso contrário, o
  script interrompe com mensagem clara;
- `expect_error` aceita a lista de SQLSTATE esperados e **falha** se ocorrer
  outro erro (não mascara falhas diferentes);
- os testes distinguem `42501` (RLS/permissão negada) de zero linhas sem erro
  (`SELECT`/`UPDATE`/`DELETE` filtrados pela RLS).

**Estes testes não substituem testes HTTP pela Data API.** Eles simulam o JWT
via `request.jwt.claims`, como o PostgREST faz, mas não validam o caminho HTTP,
o schema cache, CORS, o GoTrue, a exposição da RPC nem o comportamento do
cliente Supabase. A validação real exige sessões de usuários de teste e
requisições HTTP.

### 4. Criar o role de replicação (comando manual)

O role e a senha **não** ficam no Git. Gere uma senha forte, guarde no gestor de
segredos e execute no SQL Editor do projeto de teste:

```sql
create role powersync_role
  with login password '<SENHA_FORTE_GUARDADA_NO_GESTOR_DE_SEGREDOS>'
  replication bypassrls;

grant select
  on table public.spaces, public.space_members, public.cards
  to powersync_role;
```

Se o role já existir, não recrie; ajuste os atributos e a senha:

```sql
alter role powersync_role
  with login password '<NOVA_SENHA>'
  replication bypassrls;

grant select
  on table public.spaces, public.space_members, public.cards
  to powersync_role;
```

Verificação:

```sql
select rolname, rolcanlogin, rolreplication, rolbypassrls
from pg_roles
where rolname = 'powersync_role';
```

Não conceda `service_role`, `anon` ou privilégios de escrita ao
`powersync_role`. Não adicione outras tabelas ao `grant` nem à publicação sem
revisar o escopo.

### 5. Configurar o PowerSync Cloud (manual)

1. Crie uma instância Postgres de teste no PowerSync Dashboard.
2. Informe a conexão direta com o Supabase:

   ```text
   postgresql://powersync_role:<SENHA>@db.<REF>.supabase.co:5432/postgres?sslmode=verify-full
   ```

3. Selecione a opção de autenticação com Supabase Auth.
   - O projeto usa chave assimétrica (JWKS ES256). Configure a URL JWKS:
     `https://<REF>.supabase.co/auth/v1/.well-known/jwks.json`.
   - O segredo legado (HS256) não deve ser inventado; se o campo existir e o
     projeto só usar JWKS, deixe-o vazio conforme a orientação atual do
     dashboard.
   - Nunca informe `service_role` ou a senha do banco em código cliente.
4. Confirme que a publicação replicada é `powersync`.
5. Cole `powersync/revocation_poc_streams.yaml` no editor de Sync Streams e
   publique. Confirme antes que a instância aceita `edition: 3` e a CTE
   global `with:` (`authorized_spaces`). O dashboard valida o arquivo no
   deploy.
6. Use o Sync Test do dashboard com o `id` de um usuário real do projeto para
   conferir os dados sincronizados: antes da revogação e depois de remover a
   linha de `space_members`.

**Bloqueio conhecido de rede:** `db.<REF>.supabase.co` resolve apenas IPv6
neste ambiente. Se a instância do PowerSync Cloud não alcançar o banco, as
opções são contratar o add-on IPv4 do Supabase ou auto-hospedar o PowerSync em
ambiente com IPv6. O pooler do Supabase não serve para replicação lógica.

### 6. Ligar a POC 2 no cliente (pendente de aprovação)

Ainda não implementado. Exige decisão e autorização para:

- instalar `@supabase/supabase-js`;
- adicionar `VITE_POWERSYNC_URL` ao `.env.local` (sem versionar);
- implementar o conector de autenticação/`fetchCredentials`;
- implementar `uploadData` via PostgREST usando o JWT do usuário e as tabelas
  `public.*` (sem `service_role`);
- manter `space_members` somente leitura no cliente nesta prova, porque o
  `id` local é sintético (`space_id.user_id`);
- classificar `42501` (violação de RLS) como falha permanente e visível, sem
  descarte silencioso, reaproveitando a classificação da POC 1.

## Testes preparados (13 grupos)

| Grupo | Cenário |
| - | - |
| T01 | A vê seus espaços e cartões. |
| T02 | A não vê espaço, cartão nem participantes do espaço C. |
| T03 | A não insere cartão no espaço C. |
| T04 | A não muda `space_id`, `created_by` nem `id`; edição de título funciona. |
| T05 | B adiciona A; A lê o espaço B; B revoga; A perde leitura e escrita. |
| T06 | A revogação do espaço B preserva o espaço A. |
| T07 | Anônimo não lê, não escreve e não executa funções. |
| T08 | Funções de autorização derivam o usuário do JWT, são `SECURITY DEFINER`, têm `search_path` fixo e owner alinhado. |
| T09 | A não se matricula nem se promove no espaço C; A não promove B a owner no próprio espaço. |
| T10 | B não escreve no espaço A; criador não sai; exclusão do espaço pelo criador funciona com cascade. |
| T11 | RPC `create_space`: cria espaço + owner atomicamente, rejeita nome inválido, exige JWT, desfaz tudo se a associação falhar, e INSERT direto é negado. |
| T12 | `UPDATE` em `space_members` (`role`, `user_id`, `space_id`, `joined_at`) afeta 0 linhas pela RLS e é bloqueado pelo trigger mesmo para o owner. |
| T13 | Membro não altera papéis alheios nem remove o criador; membro pode sair removendo a própria linha; não se readiciona sozinho. |

T11–T13 usam a RPC para criar os espaços A2/B2. As fixtures iniciais (A, B, C)
são inseridas como owner do banco, **fora** da RLS, apenas para preparar o
cenário; isso não representa o caminho do aplicativo.

### Validação do YAML de Sync Streams

O YAML não foi publicado, mas a sintaxe foi verificada localmente com o parser
oficial do PowerSync, sem instância:

```js
// @powersync/service-sync-rules 0.45.3
import { validateSyncConfig, StaticSchema } from '@powersync/service-sync-rules';

// StaticSchema com public.spaces, public.space_members e public.cards
const errors = validateSyncConfig(yaml, {
  defaultSchema: 'public',
  schema,
  connections: { default: { type: 'postgresql' } },
  throwOnError: false,
});
```

Resultado: **0 erros**. O validador apontou inicialmente que
`auth.user_id()::uuid` era um cast inválido ("Invalid SQLite cast"); o cast
foi removido e a comparação passou a ser direta (`auth.user_id()`). As três
referências à CTE usam subconsulta explícita
`(SELECT space_id FROM authorized_spaces)`.

O comando `powersync validate` do CLI também foi executado: o teste de
`configuration` passou, mas o de `sync-config` exige uma instância vinculada
e em execução, então não substitui a validação real no dashboard.

## Revisão de segurança (estática)

| Ponto | Resultado |
| - | - |
| Recursão de RLS em `space_members` | Evitada: as políticas chamam funções `SECURITY DEFINER` que consultam a tabela como owner, sem `FORCE RLS`. |
| `search_path` das funções | Fixo em `''`, com nomes qualificados. |
| `EXECUTE` das funções | Revogado de `PUBLIC`/`anon`; concedido a `authenticated` apenas em `is_space_member`, `is_space_creator` e `create_space`; funções de trigger sem grant. |
| Owner das funções `SECURITY DEFINER` | Alinhado ao owner real das tabelas; verificado no bloco 8, sem assumir `postgres`. |
| Criação de espaço | Somente pela RPC; sem política de INSERT em `spaces`; criador/proprietário derivados de `auth.uid()`. |
| Atomicidade da criação | Espaço + owner na mesma transação; teste T11 força falha e confirma rollback. |
| Escalada de associação | Sem política de `UPDATE`; `INSERT` só pelo criador e só como `member`; triggers bloqueiam `space_id`/`user_id`/`joined_at`. |
| Escalada de criador | `created_by`/`id` imutáveis por trigger; criador não pode remover a própria associação; só o criador exclui o espaço. |
| Isolamento de `cards` | Todas as operações exigem `is_space_member(space_id)`; `created_by` da inserção precisa ser `auth.uid()`. |
| FKs e cascatas | `cards`/`space_members` em cascade com `spaces`; `created_by` em restrict (tratamento de exclusão de conta fica pendente). |
| Índices | `space_members(user_id)`, `spaces(created_by)`, `cards(space_id, updated_at)` e `cards(space_id, created_by)`. |
| Exposição na Data API | Tabelas expostas apenas a `authenticated`; funções auxiliares em schema `private`; RPC exposta após `notify pgrst`. |
| Publicação | Restrita às três tabelas; falha em publicação pré-existente incompatível (incluindo row filter e lista de colunas); post-check de escopo. |
| Compatibilidade com Sync Streams | As três streams usam a mesma CTE global, com subconsulta explícita; `space_members` recebe `id` sintético. |
| Operações offline antigas | Fora do escopo desta prova; tombstones/idempotência continuam pendentes. |

Riscos residuais conhecidos:

- a atomicidade vale para a RPC; um `INSERT` direto feito por `service_role` ou
  pelo owner do banco ainda pode criar espaço sem associação. Não há constraint
  que garanta "todo espaço tem um owner";
- `space_members` não tem `updated_at` nem política de `UPDATE`; mudanças de
  papel/transferência de propriedade não são suportadas nesta prova;
- o criador pode inserir diretamente qualquer `user_id` como `member` nesta
  prova (simulação de convite; o fluxo definitivo usará convite/RPC);
- `created_by ... on delete restrict` impede excluir uma conta de auth que
  ainda tenha espaços/cartões;
- se alguém habilitar `FORCE ROW LEVEL SECURITY` nas tabelas, as funções
  `SECURITY DEFINER` deixam de ignorar RLS e as políticas passam a falhar;
- o projeto PowerSync ainda não foi validado contra o IPv6 do Supabase;
- a publicação restrita exige manutenção manual quando novas tabelas entrarem
  no escopo.

## Limitações desta entrega

- Nenhum SQL foi executado: não há `psql` nem Supabase CLI instalados, e a
  execução está bloqueada pelas regras atuais.
- Os testes não rodam em CI enquanto não houver um banco de teste acessível.
- Os testes SQL não validam o caminho HTTP da Data API, o schema cache do
  PostgREST, o GoTrue nem o cliente Supabase.
- O YAML de Sync Streams foi validado **localmente** com o parser oficial
  (`@powersync/service-sync-rules` 0.45.3, `validateSyncConfig` +
  `StaticSchema` com as três tabelas): 0 erros. O CLI `powersync validate`
  exige instância vinculada e não pôde rodar aqui. A validação contra uma
  instância real (schema, deploy e Sync Test) continua pendente.
- A remoção de dados locais após revogação depende de um novo checkpoint; a
  POC 1 já registrou esse comportamento como parcial.
- `navigator.storage.persist()` foi negado no Android na POC 1; os dados locais
  podem ser descartados sob pressão de armazenamento.
- A limpeza das POCs e da tabela `test_records` continua pendente para a fase
  final, conforme `AGENTS.md`, seção 21.1.

## Comandos SQL futuros (não executar sem aprovação)

Resumo do que será rodado, em ordem:

1. aplicar `migrations/20261211190000_revocation_poc_schema.sql` no projeto de
   teste;
2. rodar as consultas de verificação de schema/owner/ACL da seção 2;
3. rodar `tests/revocation_poc_security.sql` (transação com `ROLLBACK`);
4. criar/ajustar `powersync_role` e conceder `SELECT` nas três tabelas;
5. configurar o PowerSync Cloud e publicar as Sync Streams;
6. executar o Sync Test com um usuário real, antes e depois da revogação;
7. (etapa posterior) testes HTTP com `supabase-js` e sessões reais.

Nenhum desses passos foi executado.

## Limpeza futura

Quando a persistência e a sincronização reais estiverem validadas, remover:

- `supabase/` desta prova, se o schema definitivo já o substituir;
- `src/powersync-revocation-poc/`;
- `src/persistence-poc/`;
- `prova-revogacao.html` e a rota `/diagnostico-persistencia`;
- a tabela `test_records`.

Não remover nada disso antes da validação da POC 2.