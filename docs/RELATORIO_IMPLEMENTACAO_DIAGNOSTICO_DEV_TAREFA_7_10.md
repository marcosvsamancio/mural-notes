# Relatório — Implementação do mecanismo temporário de diagnóstico DEV (Tarefa 7.10, Etapa 2)

**Natureza:** implementação local autorizada. Nenhuma escrita remota foi executada; nenhum usuário foi autenticado para testes remotos; nenhum card foi criado no ambiente; E01–E06 não foram executados.

## 1. Arquivos criados e alterados

| Arquivo | Tipo |
|---|---|
| `src/persistence-poc/DevUploadDiagnostics.tsx` | Novo — componente do mecanismo (leitura, criar/editar/excluir, multi-espaço, observabilidade) |
| `src/persistence-poc/DevUploadDiagnostics.module.css` | Novo — estilos |
| `src/persistence-poc/devUploadDiagnosticsUtils.ts` | Novo — prefixo/validação puros (separados por lint de fast-refresh) |
| `src/persistence-poc/DevUploadDiagnostics.test.tsx` | Novo — 4 testes |
| `src/persistence-poc/PersistenceDiagnosticsPage.tsx` | Alterado — renderiza a seção sob `import.meta.env.DEV` (mesmo gate da seção de diagnóstico existente) |
| Este relatório | Novo |

Nenhum outro arquivo foi alterado (schema, serviços, uploader, rotas de produto e configurações intactos). Nenhuma dependência nova.

## 2. APIs PowerSync utilizadas (assinaturas da versão instalada 2.7.2)

- `PowerSyncDatabase.execute(sql, params)` — escrita local normal em `cards` (INSERT/UPDATE/DELETE), mesma API pública que a futura UI usará; **sem** gerar `operationId` manualmente (o SDK produz a transação CRUD).
- `getAll<T>(sql, params)` — leitura de cartões `T7.10 DEV%`, espaços via contexto existente.
- `writeTransaction(callback)` — apenas no teste multi-espaço (duas inserções em espaços distintos numa única transação local, para quarentena).
- `getUploadQueueStats()` — API pública documentada (`count`/`size`) para observabilidade da fila; indisponível ⇒ exibido como tal, sem consultar tabelas internas.
- Nunca são chamados pelo mecanismo: endpoint HTTP, `getNextCrudTransaction()`, `complete()` ou qualquer API de manipulação da fila.

Campos gravados por cartão de teste: `id` (UUID novo), `space_id` (destino selecionado ou UUID informado), `type='text'`, `title` com prefixo `T7.10 DEV `, `body`, `created_by` (usuário da sessão), `created_at`/`updated_at` (ISO do dispositivo; o servidor ignora/normaliza conforme o contrato).

## 3. Estratégia de isolamento DEV

1. **Rota temporária existente** `/diagnostico-persistencia` (já temporária e fora da navegação de produto).
2. **Gate no pai:** a seção só é montada sob `import.meta.env.DEV` na página.
3. **Gate no componente:** retorna `null` fora de DEV (testado).
4. **Sem flag configurável pelo usuário** e nenhuma rota nova em produção.
5. **Verificação no build:** após `npm run build`, busca por `T7.10 DEV` em `dist/` retorna **nenhum artefato** — o mecanismo não entra no bundle de produção.

## 4. Funcionalidades

- **Leitura:** usuário (id), estado de sincronização, espaços disponíveis, espaço atual, cartões `T7.10 DEV%` do banco local, contagem da fila (quando a API pública responde) e contagem de quarentena+rejeições (stores existentes).
- **Criar:** título (obrigatório; prefixo automático; limite 200 com prefixo), conteúdo opcional, destino por seleção de espaço membro **ou** UUID livre informado (para o teste controlado de não-membro do E04 — nenhuma proteção local é contornada: a recusa, quando aplicável, é do servidor).
- **Editar:** seleção entre os cartões criados pelo mecanismo; título editado (prefixo preservado).
- **Excluir:** somente cartões listados do mecanismo (prefixo), sempre com `confirm()`; DELETE local normal pela fila.
- **Multi-espaço:** botão dedicado com confirmação, criando duas inserções em espaços distintos numa única `writeTransaction` (esperado: quarentena).
- **Observabilidade:** registro em memória por sessão (operação, card, espaço, horário, fila após a escrita) rotulado honestamente como *"Escrita local concluída — upload ainda não confirmado"*; nenhuma tela declara upload concluído pela escrita local.

Segurança dos testes: títulos sempre com prefixo, IDs novos via `crypto.randomUUID()`, nenhuma operação automática ao abrir a página, nenhuma limpeza automática, nenhum descarte de quarentena pelo mecanismo, e cartões anteriores à 7.9.9 (sem o prefixo) nem aparecem nem são tocáveis.

## 5. Testes locais

`src/persistence-poc/DevUploadDiagnostics.test.tsx` (4 testes):

- isolamento DEV: com `import.meta.env.DEV = false`, o componente renderiza `null`;
- validação pura: título vazio/espaço inválido rejeitados antes de escrever; prefixo idempotente;
- criação: usa o `execute` do banco do serviço com `INSERT INTO cards` e título prefixado, **sem** chamar `fetch` (endpoint) e **sem** chamar `getNextCrudTransaction()`;
- observabilidade: contagem da fila exibida a partir de `getUploadQueueStats()`.

Suíte completa e verificações:

| Comando | Resultado |
|---|---|
| `npm test` | **291/291 aprovados** (27 arquivos; baseline 287 + 4 novos) |
| `npm run typecheck` | Aprovado |
| `npm run lint` | Aprovado |
| `npm run build` | Aprovado; `grep` em `dist/` por `T7.10 DEV` → **nenhum artefato** (mecanismo ausente do build de produção) |

## 6. Limitações encontradas

- A seleção de destino por UUID livre é o único modo de exercitar "escrever para espaço sem membership" a partir de uma sessão de não-membro (a lista de espaços vem dos seus memberships); a escrita local não é bloqueada (sem FK local) e a recusa acontece no servidor via uploader — comportamento que o E04 deve observar, não contornar.
- O estado "upload concluído" não é diretamente observável pela UI: infere-se apenas pela drenagem da fila (`getUploadQueueStats` → 0) combinada à ausência de problemas registrados — a prova definitiva continua sendo recibo/atividade no PostgreSQL (Etapa 3).
- Cartões de teste de sessões anteriores aparecem na lista (filtro por prefixo no banco) e podem ser editados/excluídos pelo mecanismo — comportamento intencional e delimitado ao prefixo.
- **Evidência E2E da UI definitiva (Tarefa 8.2, Chrome real via CDP):** login real de A → criar pela tela do Mural produziu o card `28c2e0ba-64e9-4e77-99c8-fd5ce3248a26` no PostgreSQL (confirmado por consulta somente-leitura), provando o caminho UI→fila→uploader→endpoint→PG. Editar/excluir pela tela não foram concluídos nesta sondagem (a sessão nova excedeu o tempo de espera pelo download inicial do card, sem criar nada novo); edição/exclusão estão cobertas pelos testes de integração das mutações e pelos fluxos HTTP/PWA da 7.9.9–7.10.

## 7. Como acessar e roteiro manual (Etapa 3)

1. `npm run dev` e abrir `http://localhost:5173/mural/diagnostico-persistencia` autenticado como A (Chrome).
2. Na seção "Diagnóstico DEV — uploader", criar um cartão `TESTE` no espaço CRUD → conferir fila pendente → aguardar drenagem (botão Atualizar estado) → conferir recibo/atividade no PG (somente leitura).
3. Editar o título → mesmo fluxo (PATCH). Excluir → DELETE com confirmação.
4. Multi-espaço → quarentena em Ajustes; B em perfil separado recebe o CRUD e não o PRIVADO (E05); duas abas (E06).

## 8. Confirmações

Nenhuma escrita remota direta foi executada pelo mecanismo ou por esta etapa; nenhuma chamada direta à Edge Function foi feita pelo diagnóstico; nenhuma dependência foi instalada; nenhum commit foi realizado. **E01–E06 não foram executados** — aguardam a autorização da Etapa 3.
