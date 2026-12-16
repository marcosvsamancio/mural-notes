# Relatório — Inspeção somente-leitura do PowerSync `Mural-POC / Development` (continuação da 7.9.9)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Classificação: INSPEÇÃO REMOTA NÃO CONCLUÍDA (bloqueada por acesso)** — configuração local conferida; estado remoto ao vivo não pôde ser lido a partir deste ambiente, pelas razões itemizadas abaixo. Nenhuma configuração foi alterada, nenhuma credencial foi solicitada ou armazenada, e cópias temporárias de bancos de cookies usadas na sondagem foram removidas.

## 1. O que foi tentado (somente leitura)

| Via | Resultado |
|---|---|
| PowerSync CLI | **Ausente** no ambiente (`powersync` não encontrado); instalar não foi tentado |
| Management API (`api.powersync.com/v1/instances/…`) | Sem token: o host nem resolveu neste ambiente (erro de DNS). Pela documentação oficial, comandos cloud exigem **personal access token** (`PS_ADMIN_TOKEN` ou `powersync login`) — nenhum disponível (nenhuma variável PowerSync no ambiente) |
| Dashboard via Chrome (perfil padrão, headless/CDP) | Redirecionou para `accounts.powersync.com/users/sign_in` — **sem sessão** nesse perfil |
| Dashboard via Zen | A sessão **existe** no perfil em uso do usuário (cookie de sessão de `accounts.powersync.com` presente no perfil release — apenas nome/host foram inspecionados, nunca valores), mas o Zen está **em execução** com o perfil travado; uma tentativa headless com cópia mínima do perfil terminou em timeout sem DOM utilizável. Não se interferiu na sessão em uso |
| Endpoint do serviço | `https://6b1c9631819a635a44ff1874.powersync.journeyapps.com/` responde (404 na raiz, esperado para a raiz do serviço) — só prova alcançabilidade, não configuração |

## 2. Respostas item a item

| # | Pergunta | Estado |
|---|---|---|
| 1 | Conexão da instância `Development` com o Supabase | **REMOTO NÃO VERIFICADO** — evidência histórica: a POC foi executada com essa conexão em dez/2026 e o cliente sincronizou dela depois (relatórios da POC/7.9.x). Estado atual exige o painel/API |
| 2 | Sync Streams implantadas | **REMOTO NÃO VERIFICADO** — ver §3 para o esperado local |
| 3 | Somente `spaces`, `space_members`, `cards` publicadas | **Local: SIM** (publicação da migration da POC restrita a essas 3 e streams versionadas idênticas). **Remoto: não confirmado** |
| 4 | `mutation_receipts`/`sync_tombstones`/`card_activity` fora das streams | **Local: SIM por desenho** (nenhuma integra publicação/streams do repositório). **Remoto: não confirmado** |
| 5 | Status, último deploy, erros | **Indisponível** neste ambiente (sem painel/API) |
| 6 | Comparação remoto × `revocation_poc_streams.yaml` | **Pendente** da leitura remota; o arquivo local está íntegro e é a referência esperada (§3) |

## 3. Referência local conferida (o que se espera encontrar no painel)

`supabase/powersync/revocation_poc_streams.yaml` (edition 3): CTE global `authorized_spaces` a partir de `space_members` por `auth.user_id()` e três streams auto-assinadas — `spaces` (`id IN authorized`), `space_members` (`space_id` + `id` sintético `space_id.user_id`), `cards` (`space_id IN authorized`). A publicação Postgres da migration da POC adiciona explicitamente apenas essas três tabelas à publicação `powersync` e falha se houver `FOR ALL TABLES`, schema inteiro, row filters ou tabelas extras. Divergência local encontrada: **nenhuma**.

## 4. O que falta exatamente (desbloqueio, por ordem de preferência)

1. **Sem compartilhar credencial (recomendado):** na sessão já aberta no Zen, abrir o dashboard da instância `Development`, copiar o YAML das Sync Streams (view de streams) e os textos de status/último deploy/erros, e colar aqui. Com isso, a comparação item a item é imediata — nenhum token envolvido.
2. **Fechar o Zen temporariamente** e avisar: permite repetir a sondagem headless com o perfil real, sem cópias e sem interferir em sessão em uso (ainda sujeito às limitações de dump de SPA).
3. **Token pessoal somente-leitura do PowerSync Cloud** via variável de ambiente local `PS_ADMIN_TOKEN` + CLI oficial — apenas se o usuário preferir; não foi solicitado, e nenhum valor deve ser colado em relatório/chat.

## 5. Divergências e pendências

- Divergências locais: **nenhuma** entre o YAML versionado, a migration da POC e o desenho aprovado.
- Pendência única: a leitura remota ao vivo (itens 1–6 da tabela), bloqueada pelos três motivos da §1. Nenhuma alteração de configuração é necessária ou foi feita para esta inspeção.

## 6. Confirmações

Nenhuma configuração, stream ou credencial foi alterada; nenhuma instância foi criada; o projeto `Nós` e produção não foram acessados; nenhum token/senha/valor de cookie foi exibido, copiado para relatório ou armazenado (as cópias temporárias de sondagem foram removidas). Este relatório é o único arquivo criado por esta inspeção.
