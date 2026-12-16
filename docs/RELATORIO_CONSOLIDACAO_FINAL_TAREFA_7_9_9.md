# Relatório final — Consolidação da validação integrada 7.9.9

**Data:** 15/12/2026
**Classificação de evidência:** `[COMPROVADO]` executado e registrado · `[DOCUMENTADO]` tipos/docs da versão instalada · `[PARCIAL]` evidência indireta/local · `[PENDENTE]` não validado no ambiente real. Nenhuma credencial, JWT ou segredo consta deste relatório.

## 1. Resumo executivo

A fatia de upload da POC (somente `cards`) está **funcionando de ponta a ponta pelo HTTP real** no ambiente de desenvolvimento autorizado: a Edge Function `upload-crud` v1 está implantada no `Mural-teste`, a migration `20261214210000` está aplicada, e os 12 cenários da matriz (T01–T12) passaram contra o endpoint real, com verificações persistidas em PostgreSQL. A derivação de identidade, a idempotência por recibo, a concorrência, as rejeições genéricas e os tombstones comportaram-se conforme o contrato.

O que **não** foi validado é o fluxo completo dentro do PWA autenticado (loop real do app + download de retorno + offline) — os cenários T01–T12 foram HTTP direto, conforme o desenho das etapas. A próxima tarefa recomendada (§12) é exatamente essa validação no aplicativo real, antes de expandir o schema.

## 2. Escopo e ambientes utilizados

- Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`) e PowerSync `Mural-POC / Development` — únicos ambientes tocados. `Nós` e produção não foram acessados.
- Dados exclusivamente sintéticos em espaços dedicados de teste (§6). Nenhum commit foi feito.

## 3. Arquitetura efetivamente validada

- **Edge Function `upload-crud`** (TypeScript/Deno, ACTIVE v1, `verify_jwt=false` no gateway): valida o JWT via `auth.getUser()` e responde 401 sem/inválido; preflight CORS responde 200.
- **Identificação do ator:** exclusivamente o `sub` do JWT validado (T07 provou com o `sub` de B; divergências de ator são impossíveis por construção no caminho real).
- **Derivação de `operation_id`:** algoritmo v1 (domínio versionado, SHA-256, UUID v8) idêntico nos três lados — cliente, `_shared` da função (paridade testada) e PL/pgSQL (5/5 vetores na 7.9.7). T06 provou a rejeição de id divergente.
- **RPC transacional:** `public.upload_crud_transaction` (só `service_role`) aplica a transação inteira de `cards` numa única transação PG: recibo inserido primeiro (serialização), locks espaço→card, membership vigente, tombstone, imutabilidade de `space_id`, aplicação sequencial PUT/PATCH/DELETE.
- **Recibos e idempotência:** PK `(actor_id, operation_id)`; repetição e concorrência (T04/T11) aplicaram efeito uma única vez, com `alreadyProcessed` correto e resultado mínimo devolvido.
- **Tombstones:** DELETE grava a marca na mesma transação (T09); ressurreição posterior é rejeitada (T10).
- **Atividades:** `created` no PUT novo, `updated` no PATCH (máx. 1 por card/operação), removidas em cascata na exclusão definitiva — contagens conferidas em todos os cenários.
- **Respostas HTTP/semântica de rejeição:** definitivos em 2xx com corpo de desfecho; rejeições permanentes genéricas (`code:'rejected'`, sem recibo); 401 sem autenticação válida. O cliente distingue aceitação de rejeição pelo corpo validado (testes do handler, 7.9.8).

## 4. Preparação dos usuários e espaços de teste

- Contas A/B da POC confirmadas existentes e autenticáveis (JWTs apenas em tempo de execução, via `.env.test.local` gitignored do operador).
- Espaços dedicados criados por A: **CRUD** `d0571d2f-143b-46db-a451-8e4410410ab1` (A owner, B member) e **PRIVADO** `cb842164-2089-4e40-8c05-0f14e77ce616` (só A) — associações conferidas por leitura.

## 5. Matriz T01–T12 (resultados individuais)

| # | Cenário | HTTP | Evidência-chave | Resultado |
|---|---|---|---|---|
| T01 | Sem JWT | 401 `unauthorized` | nenhum efeito | **PASSOU** |
| T02 | JWT inválido | 401 `unauthorized` | nenhum efeito | **PASSOU** |
| T03 | PUT C1 (A) | 200 accepted | recibo+`created` = 1 | **PASSOU** |
| T04 | Repetição de T03 | 200 `alreadyProcessed:true` | contadores inalterados | **PASSOU** |
| T05 | PATCH C1 | 200 accepted | título novo; `updated`=1; recibos T03+T05=2 | **PASSOU** |
| T06 | `operationId` divergente | 200 permanent-rejection | C2 não criado; 0 recibos/atividades/tombstone | **PASSOU** |
| T07 | Não membro (B → PRIVADO) | 200 permanent-rejection | nenhum efeito; B segue não-membro | **PASSOU** |
| T08 | Troca de `space_id` | 200 permanent-rejection | C1 intacto no CRUD; sem recibo novo | **PASSOU** |
| T09 | DELETE C1 | 200 accepted | tombstone criado; recibo `applied`; atividades zeradas em cascata | **PASSOU** |
| T10 | Ressurreição de C1 | 200 permanent-rejection | C1 ausente; tombstone intacto; sem recibo novo | **PASSOU** |
| T11 | Concorrência (2 HTTP idênticos) | 200 ×2 accepted (um `alreadyProcessed:false`, outro `true`) | 1 card, 1 recibo, 1 `created` | **PASSOU** |
| T12 | PUT+PATCH no mesmo card | 200 ×2 accepted (ambos `false`) | 2 recibos; `created`+`updated`; título final correto | **PASSOU** |

Detalhes por cenário nos relatórios `RELATORIO_VALIDACAO_T03_T04`, `_T05`, `_T06`, `_T07`, `_T08_T10` e `_T11_T12` (7.9.9). Resultados negativos (T06–T08, T10) são **sucessos do contrato**: rejeitar genericamente sem efeitos é o comportamento esperado.

## 6. Identificadores relevantes

| Item | Valor |
|---|---|
| Espaço CRUD / PRIVADO | `d0571d2f-…-8e4410410ab1` / `cb842164-…-0f14e77ce616` |
| C1 (criado T03, editado T05, excluído T09) | `af170dd6-0ee5-4ea6-baca-0ce41226a60a` |
| Operações C1 | T03 `985a76fa-…`, T05 `b20f716d-…`, T08 `87f2968b-…`, T09 `59cd1182-…`, T10 `402e46b4-…` (prefixos) |
| C2 pretendido (T06, não criado) | `2d3520db-…`; id enviado divergente `27ae41a0-…` |
| C5 pretendido (T07, não criado) | `eb0e82bb-…`; operação `d66e8e8e-…` |
| C3 (T11) | `cf3579d5-…`; operação `d2a54926-…` |
| C4 (T12) | `9755a03f-…`; operações `d7afcdd5-…` (PUT) e `f5e82f7d-…` (PATCH) |

## 7. Verificações de persistência (resumo)

Estado final conferido por consultas somente-leitura: C1 ausente com tombstone `(cards, C1, CRUD)`; C3 presente com 1 atividade `created`; C4 presente com título editado e atividades `created`+`updated`; recibos de A = T03, T05, T09, T11, T12×2 (**6** — rejeições T06/T07/T08/T10 sem recibo, por desenho); nenhum tombstone além do de C1.

## 8. Verificações de infraestrutura

- **Migration aplicada:** `20261214210000` no histórico remoto (`migration list --remote`, conferido na implantação).
- **Edge Function implantada:** ACTIVE v1, `verify_jwt:false`, bundle com `ezbr_sha256 d934e1a1…1d63`; 401 sem auth e CORS 200 verificados por HTTP real.
- **Streams PowerSync:** inspeção remota concluída pelo operador no painel **sem divergências visíveis** face ao YAML versionado (somente `spaces`/`space_members`/`cards`; privadas fora) — `[PENDENTE]` de confirmação automatizada por API (bloqueio de acesso registrado em `RELATORIO_INSPECAO_POWERSYNC_DESENVOLVIMENTO.md`); nenhuma alteração foi feita no painel.

## 9. Testes locais e regressões

- Suíte completa do repositório: **287/287 aprovados** (26 arquivos), typecheck/lint/build aprovados (reexecutados na consolidação).
- PostgreSQL local descartável (7.9.7/7.9.8/7.9.9): paridade PL/pgSQL 5/5 e cenários S1–S9 + concorrência da RPC — equivalentes locais dos cenários HTTP, **não** substituem a evidência HTTP real da §5.
- Navegador real (7.9.5/7.9.8): persistência OPFS entre reinicializações e loop com handler dublê em página — evidência de cliente, não do app autenticado.

## 10. O que foi validado × o que falta (distinções obrigatórias)

**Implementado localmente** (código no repositório): loop do uploader, quarentena T1–T4, recorder com conteúdo, UX mínima, schema local com `trackPrevious`, Edge Function e migration.
**Aplicado/implantado remotamente:** migration `20261214210000` e função `upload-crud` v1 no `Mural-teste`.
**Validado por testes locais:** contrato do cliente (completo), paridade de derivação, RPC em PG descartável, OPFS em Chrome headless.
**Validado por HTTP real:** autenticação (401), PUT/PATCH/DELETE, idempotência sequencial e concorrente, divergência de identidade, não-membro, imutabilidade, tombstone/ressurreição (T01–T12).
**Inspecionado no painel:** streams do `Mural-POC / Development` pelo operador, sem divergências visíveis relatadas; sem evidência automatizada arquivada.

**Ainda não validado no aplicativo real:**

| Item | Classe | Evidência atual |
|---|---|---|
| `processCrudTransaction` no PWA autenticado | PARCIAL | Testes de integração em memória + loop em harness; nunca a sessão real do app |
| Fila persistente do PowerSync no app | PARCIAL | OPFS provado (7.9.5); fila do app com endpoint real, não |
| `complete()` após respostas definitivas no app | PARCIAL | Ordem provada em testes; não observada na sessão real |
| Fila preservada em transitórias no app | PARCIAL | Testes de loop; offline real não executado |
| Recorder + UX de quarentena no app | PARCIAL | Stores/componente testados; rejeição real via app não exercitada |
| Download de retorno entre dois usuários (upload-driven) | PENDENTE | Download da POC é evidência histórica anterior ao uploader |
| Offline → reconexão no app | PENDENTE | Não executado |
| Coordenação entre abas/dispositivos no loop | PARCIAL/INCONCLUSIVO | Compartilhamento provado (7.9.5); loop em duas abas, não |

## 11. Limitações e riscos residuais

- Fatia somente `cards` sobre o schema da POC; demais tabelas do modelo completo fora do uploader até expansão aprovada.
- `card_activity` mínima (sem `comment_id`); DELETE via fila grava tombstone nesta fatia (fluxo definitivo completo é etapa própria).
- Coordenação multiabas interna do SDK não demonstrada no loop (risco residual baixo: recibo deduplica envios duplicados).
- Inspeção das streams depende de relato do painel, sem evidência automatizada arquivada.
- Dados de teste permanecem no projeto (espaços dedicados, cards C3/C4, recibos/tombstone) — identificados e inofensivos; limpeza é decisão operacional posterior.

## 12. Próxima tarefa recomendada

**Tarefa 7.10 (sugerida) — Validação ponta a ponta do uploader no PWA real, antes de expandir o schema.**

- **Objetivo:** provar o fluxo completo dentro do aplicativo autenticado: criar/editar offline → fila OPFS → upload real ao endpoint implantado → `complete()` → distribuição/download aos participantes → reconexão drena a fila.
- **Justificativa:** é o maior risco residual (§10) e o critério de conclusão da Fase 4 do roadmap (AGENTS §23); custa pouco sobre a fatia atual (3 tabelas) e evita multiplicar modos de falha ao expandir o modelo. As decisões das §§5.1–5.2 da 7.9.7 (profiles/serviço de conta, membresia por RPC) já delimitam o escopo.
- **Escopo sugerido:** app autenticado como A no Chrome (perfil de teste): criar card pela escrita local do app (ou via diagnóstico dev dedicado, se a UI de criação ainda não existir — decisão a explicitar no início da tarefa), aguardar upload e conferir recibo/atividade no PG; repetir offline (rede bloqueada via CDP/devtools) e reconectar; rejeição permanente controlada exibida em Ajustes; B recebe C3/C4 já enviados por HTTP e um card novo criado pelo app de A; duas abas com o loop ativo observadas (envios/duplicações). Sem novas tabelas/funcionalidades.
- **Arquivos prováveis:** harness/diagnóstico dev (se necessário), possivelmente `src/sync/*` apenas se um defeito de integração aparecer — qualquer correção volta precedida de diagnóstico, sem redesign silencioso.
- **Critérios de aceite:** fila drena após upload real; recibos/atividades conferem no PG; B enxerga o card criado pelo app de A e não enxerga o espaço PRIVADO; offline→online sem perda/duplicação; regressão completa verde.
- **Dependências/riscos:** credenciais A/B em tempo de execução (já resolvido); streams confirmadas no painel; UI de criação pode não existir no app (escopar explicitamente); multiplayer de sessões exige cuidado com o perfil OPFS de teste.

## 13. Divergências documentais encontradas (registradas, não resolvidas silenciosamente)

1. `AGENTS.md` §20 ainda listava a implantação como pendente "não aplicadas" — **corrigido nesta consolidação** para o estado real (migration aplicada, função v1 ativa, matriz HTTP validada, E2E de app pendente), preservando o histórico com registro datado ao final do arquivo.
2. `docs/STATUS_IMPLEMENTACAO.md` trazia o uploader como "deploy pendente" — atualizado para o estado pós-matriz.
3. Nenhuma divergência entre a especificação (§§7.2–7.4 adicionadas na 7.9.8) e o comportamento observado; nenhuma alteração à especificação foi necessária.

## 14. Estado final da tarefa 7.9.9

**Concluída no escopo executado:** preparação, implantação e matriz HTTP T01–T12 validadas com evidência; inspeção de streams concluída pelo operador no painel (sem divergências visíveis, sem evidência automatizada). **Não validado** (fora do escopo executado, não como falha): o fluxo completo no PWA autenticado — próxima tarefa recomendada na §12.

Arquivos desta consolidação: este relatório (novo) e as atualizações pontuais em `AGENTS.md`/`STATUS_IMPLEMENTACAO.md`. Nenhuma infraestrutura foi alterada nesta tarefa de consolidação; nenhum commit foi feito.
