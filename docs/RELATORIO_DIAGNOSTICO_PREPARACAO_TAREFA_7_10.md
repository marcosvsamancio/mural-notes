# Relatório — Diagnóstico e preparação da validação E2E do uploader (Tarefa 7.10, Etapa 1)

**Natureza:** somente inspeção e diagnóstico. Nenhuma escrita remota foi executada, nenhuma funcionalidade foi implementada e nenhum arquivo de produto foi alterado por esta etapa (testes/verificações locais ao final).

## 1. Arquitetura efetivamente encontrada (respostas à inspeção)

| # | Pergunta | Resposta (evidência no código) |
|---|---|---|
| 1 | Interface de criar cartões? | **Não.** `MuralPage` é um `EmptyState` com o texto "A criação, a edição e os comentários dos cartões serão implementados nas próximas etapas." Nenhum formulário/lista de cartões existe. |
| 2 | Interface de editar? | **Não** (idem). |
| 3 | Ações gravam no PowerSync local? | **Não há escrita de `cards` no app.** Busca por `INSERT/UPDATE/DELETE` em `src/` (fora testes/POCs/harness) só encontra os `execute()` das tabelas `localOnly` do uploader em `uploadProblems.ts`. `spacesQuery` é somente leitura (`getAll`/`watchWithCallback`). |
| 4 | `MutationUploader` conectado ao banco do app autenticado? | **Sim, por fiação** (não por observação em sessão): `getDefaultPowerSyncService()` monta `createUploader` via `tryCreateDefaultUploadHandler()` (endpoint `…/functions/v1/upload-crud`, token da sessão Supabase a cada envio) e o serviço passa `upload` ao `connect()` do SDK junto do download. Sem config Supabase, o serviço volta ao download-only. |
| 5 | Loop ativo em sessão real? | **Não observado ainda.** O SDK invoca o uploader quando há fila e conexão (comportamento documentado), mas nenhuma sessão autenticada do app foi executada nesta etapa. |
| 6 | `complete()` só em definitivos? | **Por construção do contrato** (`processCrudTransaction` + `runUploadLoop`): aceita/já-processada → complete; permanente → recorder persistido **antes**; estrutural → quarentena persistida e verificada antes; transitória/autenticação/malformada → exceção, sem complete. Provado em testes de integração em memória (7.9.8), não em sessão real. |
| 7 | Transitórias preservam a fila? | **Por construção**: handler/lançamento vira `TransientUploadError`; o loop relança; o SDK retenta após `retryDelayMs` (documentado nos tipos instalados) com o mesmo `operation_id`. Provado em testes; não em sessão real. |
| 8 | Quarentena/recorder em Ajustes? | **Sim**: `UploadProblemsSection` em `SettingsPage` — indicador com contagem, lista (motivo/data/entidade/espaço/estado), detalhes com conteúdo preservado, selo de dependência, **Reprocessar** e **Descartar** com confirmação; T3 sem botão de descarte da operação (só do diagnóstico). |
| 9 | Observar fila/operações sem credenciais? | **Parcial**: Ajustes mostra contadores de problemas (quarentena/rejeições). O diagnóstico dev (`SyncDiagnosticsSection`) mostra contagens de tabelas, mas **não** expõe `getUploadQueueStats()` — lacuna de observabilidade a suprir no mecanismo de diagnóstico (§4). |
| 10 | Duas abas? | `enableMultiTabs: true` + `SimpleOpfsVFS` no banco do app (mecanismos documentados no SDK: shared worker / navigator locks — 7.9.7 §7.3). Cada aba tem seu serviço singleton e seu loop de uploader; a coordenação de fila entre loops **não foi demonstrada** (7.9.5 provou compartilhamento de dados, não de processamento). |

## 2. Verificações locais executadas (sem alterações de arquivos)

| Comando | Resultado |
|---|---|
| `npm test` | **287/287 aprovados** (26 arquivos) — igual à consolidação 7.9.9, sem divergência |
| `npm run typecheck` | Aprovado |
| `npm run lint` | Aprovado |
| `npm run build` | Aprovado |
| Abertura no Chrome (dev server Vite, perfil descartável) | App carrega e, sem sessão, apresenta a tela de login (rota protegida) — configuração de desenvolvimento existente funciona sem alterações |

## 3. Lacunas encontradas

1. **Sem interface de escrita de cartões** — o E2E do app não tem como criar/editar pela UI; é necessária a proposta restrita da §4 (aguardando autorização).
2. **Sem observabilidade de fila na UI**: contagem da fila CRUD não é exibida em lugar algum do app (só contadores de problemas e de tabelas).
3. **Loop real não observado**: toda a evidência do loop é de testes/harness com handler dublê ou direto; a sessão autenticada do PWA nunca foi rodada com o endpoint real.
4. **Mural não lista cartões**: mesmo o download de retorno (E05) não tem onde ser *visto* na UI principal — a evidência terá de vir do diagnóstico dev (contagens/consultas locais) nesta etapa.

## 4. Proposta de mecanismo temporário de diagnóstico (NÃO implementado — aguarda autorização)

Seção **somente desenvolvimento** dentro da página já existente `/diagnostico-persistencia` (temporária por desenho, AGENTS §21.1), renderizada apenas com `import.meta.env.DEV`, reutilizando o **mesmo** banco/serviço do app autenticado:

- **Consultas locais (leitura):** contagens de `cards` do espaço atual, `getUploadQueueStats()`, listas de `upload_quarantine`/`upload_rejection_records` (reusa os stores já existentes).
- **Ações de escrita** (botões explícitos, com título prefixado `TESTE 7.10`): criar card via `database.execute(INSERT …)` no espaço atual; editar título via `UPDATE`; excluir via `DELETE`; agrupar multi-espaço via `writeTransaction` (para quarentena). **Nunca** chama a Edge Function diretamente — exercita exatamente a API pública do PowerSync que uma futura UI usará; quem conversa com o servidor é o loop já fiado.
- **Remoção:** vive só na página de diagnóstico temporária; ao sair a POC de persistência (AGENTS §21.1) ou ao nascer a UI real de cartões, a seção é removida sem tocar o uploader. Nenhuma rota de produto é criada.

## 5. Roteiro E01–E06 proposto

Contexto comum: Chrome via CDP com perfil descartável (sessão A por login com credenciais do operador em tempo de execução); evidência remota por REST de leitura (como A) + SQL somente-leitura via CLI para recibos/atividades/tombstones (tabelas privadas não são legíveis pela API do cliente). IDs novos por cenário, registrados na folha de execução; espaços existentes CRUD/PRIVADO reusados; nenhuma limpeza.

### E01 — Upload real pelo PWA
- **Pré:** A autenticado, espaço CRUD selecionado, fila vazia, rede ligada.
- **Ação:** mecanismo de diagnóstico cria card `TESTE 7.10 E01` no SQLite local.
- **Evidência local:** linha em `cards`; `getUploadQueueStats` sobe e volta a 0; nenhum problema em Ajustes.
- **Evidência remota:** card no PG com `created_by=A`; 1 recibo `applied`; 1 atividade `created`.
- **Interromper se:** fila não drenar em ~30s, recibo ausente/duplicado, ou erro no loop.

### E02 — Edição real
- **Pré:** E01 concluído. **Ação:** editar título pelo diagnóstico.
- **Evidência:** PATCH na fila → drenada; PG com título novo, +1 recibo, +1 atividade `updated`.

### E03 — Offline e reconexão
- **Pré:** E01/E02 ok. **Ação:** bloquear rede (CDP `Network.emulateNetworkConditions` offline), editar/criar card, aguardar ~10s; reconectar.
- **Evidência local durante offline:** alteração visível no SQLite, fila **pendente** (>0), nenhum recibo novo no PG.
- **Evidência após reconectar:** fila drena sozinha; recibo/atividade no PG; sem duplicação (contagens). **Interromper se** a fila drenar offline (impossível por construção) ou não drenar após reconectar em ~60s.

### E04 — Rejeição permanente e quarentena
- **Pré:** E01 ok. **Ações seguras e reversíveis:**
  a) **Quarentena estrutural:** botão multi-espaço do diagnóstico (`writeTransaction` CRUD+PRIVADO) → quarentena T1 aparece em Ajustes com conteúdo; fila avança.
  b) **Rejeição permanente do servidor:** como **B** (perfil separado), diagnosticar escrita no espaço PRIVADO → servidor rejeita → registro com conteúdo em Ajustes **antes** do `complete()` (fila drena só após o registro; provado em teste unitário, aqui observa-se o resultado).
- **Evidência:** itens visíveis em Ajustes (motivo/data/entidade), reprocessar (a) continua `still-invalid` para multi-espaço; descarte de diagnóstico T3 não finge remover a operação (não aplicável aqui — T3 só via corrupção, que **não** será provocada no banco do app).
- **Interromper se:** qualquer item sumir sem registro ou a fila travar.

### E05 — Download por B
- **Pré:** perfil de navegador **separado** (disco/CDP), B autenticado.
- **Ação:** abrir o app; o download sincroniza o espaço CRUD (B membro) e suas linhas `space_members`.
- **Evidência:** diagnóstico dev de B mostra espaço CRUD e contadores incluindo os cards de E01/E02 (contagem local antes/depois), e **ausência** do PRIVADO e de seus cards. Nenhuma associação é alterada.

### E06 — Duas abas
- **Pré:** duas abas do mesmo perfil, autenticado como A, diagnóstico aberto em ambas.
- **Ação:** criar um card pelo diagnóstico da aba 1 com a aba 2 aberta e ociosa; observar fila/recibos.
- **Evidência:** exatamente 1 recibo/atividade no PG para a operação; fila zerada nas duas leituras; nenhuma perda. **Interromper se** houver duplicação de recibo/atividade ou divergência de fila entre as abas.

## 6. Dependências e riscos

- **Autorização pendente:** implementar o mecanismo de diagnóstico (§4) — sem ele, E01–E06 não têm como escrever pelo app.
- Credenciais A/B em tempo de execução (arquivo local já usado na 7.9.9; remover ao fim da validação).
- Sessão do app x perfil descartável: o login deve ser refeito por perfil; OPFS de teste é descartável por desenho.
- Risco principal a observar: o loop real em sessão autenticada nunca foi exercitado — falhas de fiação (token, endpoint, CORS em sessão) apareceriam aqui pela primeira vez; o roteiro as isola por cenário com parada imediata.
- Nenhum item deste diagnóstico executou escrita remota; a infraestrutura permanece intacta.
