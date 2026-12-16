# Relatório — Validação real de persistência e identidade PowerSync em OPFS (Tarefa 7.9.5)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Conclusão objetiva:** a hipótese de identidade composta da 7.9.1 está **validada também após reabertura real do mesmo arquivo OPFS** — `getClientId()`, sequências de `clientId`, ordem e conteúdo da fila CRUD preservados após fechar a instância, recarregar a página e **encerrar/reabrir o navegador**. O compartilhamento multiabas foi comprovado; a coordenação interna entre abas ficou **inconclusiva** nos itens não observáveis diretamente (§6E).

## 1. Objetivo e escopo

Validar empiricamente, em navegador real, se o mesmo arquivo OPFS reaberto em outra instância preserva `getClientId()`, os `clientId`s e as operações pendentes — lacuna deixada pela 7.9.1 (que usou `InMemoryVfs`). Escopo respeitado: nenhum `uploadData`, uploader, Supabase/PowerSync Cloud, migration, schema produtivo, autenticação ou arquivo existente foi tocado; banco experimental exclusivo, dados sintéticos.

## 2. Versões verificadas

| Componente | Versão |
|---|---|
| `@powersync/web` | 2.7.2 |
| `@powersync/common` | 2.5.1 |
| `@powersync/shared-internals` | 1.6.1 |
| Navegador | Google Chrome **159.0.8154.58** (Flatpak `com.google.Chrome`, prioridade 1 da tarefa) |
| Sistema operacional | Fedora Linux 45 (Workstation), kernel 7.3.8-300.fc45.x86_64 |
| Automação | DevTools Protocol via Node 22 (fetch/WebSocket globais) — nenhuma dependência instalada |
| Servidor local do harness | Vite (dev, porta 5195, `http://127.0.0.1:5195`) |

Zen Browser (prioridade 2) está instalado via Flatpak (`app.zen_browser.zen`, 1.26b) e executou `--version`, mas **não foi usado** para os cenários — não se afirma teste nele. Chrome Android: sem dispositivo acessível.

## 3. Configuração de VFS, multiabas e seleção de banco (produção × experimento)

Configuração real do aplicativo (`src/sync/powerSyncDatabase.ts`, lida nesta tarefa): arquivo `mural-user-<uuid do usuário sanitizado>.db`, `WASQLiteVFS.SimpleOpfsVFS`, `useWebWorker: true`, `enableMultiTabs: true`, abertura (`init`) e conexão a cargo do serviço; troca de usuário/logout via `disconnectAndClear` + `close` (`powerSyncService.ts`). O aplicativo não chama `getClientId()` hoje.

| Aspecto | Produtivo | Experimental (este relatório) |
|---|---|---|
| Arquivo | `mural-user-<uuid>.db` | `task793-opfs-main.db` (e `-second`, `-multitab`) — exclusivo, sintético |
| VFS | `SimpleOpfsVFS` | **Idêntico** |
| Worker | `true` | **Idêntico** (o SDK inclusive rejeita `false` com OPFS — confirmado em execução) |
| Multiabas | `true` | **Idêntico** |
| Schema | 3 tabelas da POC, sem `trackPrevious` | Descartável `probe_items(space_id, title, quantity)` com `trackPrevious:['space_id']` (diferença registrada; irrelevante para persistência de identidade) |
| Conexão | Download-only via serviço | Nunca chama `connect()` — apenas `init()`/operações locais |
| Origem | HTTPS do app | `http://127.0.0.1:5195` (loopback é contexto seguro: `isSecureContext=true` registrado em todas as etapas) |
| Perfil do navegador | Perfil do usuário | Diretório descartável criado e **removido** ao fim (em `~/Downloads`, único caminho visível ao Chrome Flatpak) |

Mesma garantia de reabertura: o **nome exato** do arquivo foi constante entre etapas e o perfil do navegador foi o mesmo diretório entre processos — portanto o mesmo arquivo OPFS, sem apagar/recriar. A comparação de identidade foi feita sobre valores reais retornando do armazenamento, não sobre constantes embutidas: o `clientId` esperado foi extraído da etapa `create` e injetado na URL das etapas seguintes pelo driver externo.

## 4. Metodologia e ferramentas

- **Harness isolado** (`opfs-harness.html` + `src/opfs-harness/main.ts`, arquivos novos, fora de qualquer rota produtiva): máquina de etapas por query string (`create`, `reopen`, `reload`, `final`, `mtab-a`, `mtab-b`, `diag-worker`), cada uma abrindo o banco com a configuração acima, registrando `getClientId()`/fila e escrevendo o resultado em `#result` como `RESULT_JSON:{...}`.
- **Driver CDP** (`tools/validation/opfs-793/cdp-driver.mjs`, Node puro): lança o Chrome Flatpak headless com `--remote-debugging-port`, navega, aguarda o sinal de conclusão da página (título `DONE793`), encerra o navegador via `Browser.close` entre `create` e `reopen` (reinicialização completa), cria a segunda aba via `Target.createTarget` no cenário E, e persiste todos os resultados em JSON. `complete()` só foi chamado na etapa `final`, depois de registrada a verificação da primeira transação (necessário para revelar a segunda — cenário F).
- Sem Playwright/WebDriver disponível no ambiente (verificado) — nada foi instalado; o CDP é o protocolo nativo do próprio Chrome.

## 5. Resultados por cenário

Valores centrais da execução (logs do driver, JSON integral preservado no artefato da tarefa): banco principal `clientId = 3b7ed513-…-b23f85`; fila com 3 entradas (`clientId`s 1, 2, 3); `navigator.storage.persisted() = false` em todas as etapas (registrado; nenhuma afirmação de imunidade a remoção pelo navegador decorre daqui).

| Cenário | Classificação | Evidência |
|---|---|---|
| **A** — mesma instância | **APROVADO** | `create`: duas leituras sem `complete()` idênticas (`rereadIdentical: true`, mesmo `transactionId`). |
| **B** — fechar/reabrir mesmo arquivo | **APROVADO** | Nova instância sobre o mesmo arquivo/perfil: `sameClientId: true`, `sameTransactionId: true`, `sameEntries: true` (ordem, `op`, `table`, `id`, `opData`, `previousValues` iguais), fila recuperável com 3 entradas. |
| **C** — recarga da página | **APROVADO** | Etapa `reload` (a página recarrega a si mesma uma vez, via `location.reload()`): mesmos `clientId` e transação após a recarga. |
| **D** — encerramento completo do navegador | **APROVADO** | Entre `create` e `reopen` o driver executou `Browser.close` e relançou o Chrome com o mesmo perfil: banco e fila recuperados idênticos. Fechar **aba** isolada sem encerrar o processo não foi testado como processo separado (ver E). |
| **E** — duas abas simultâneas | **INCONCLUSIVO** (parcial) | Provado: ambas abriram o mesmo arquivo com `enableMultiTabs`, `getClientId()` idêntico nas duas (`4b26bc33-…-025361`), escrita da aba B visível à A (`from-b`), fila final com exatamente 2 entradas (sem duplicação), nenhuma perda/confirmação (nenhum `complete()`). Não observado diretamente: a coordenação interna de fila do SDK (sem API para inspecionar o lock) e a requisição do banco pela aba sobrevivente após o fechamento da outra — por isso não se declara aprovação plena (§9 da tarefa). |
| **F** — duas transações distintas | **APROVADO** | Após reabertura: 1ª transação (`transactionId` 1, `clientId` 1) entregue primeiro; após seu `complete()`, a 2ª (`transactionId` 2, `clientId`s 2–3, `PUT`+`PATCH` agrupados) — FIFO preservado, identidades distintas. |
| **G** — banco novo × reaberto | **APROVADO** | Segundo arquivo no mesmo perfil: `clientId` distinto (`9209b344-…-55821`), sequência reiniciada (`clientId` 1), `deriveOperationId` distinto do banco principal (`1ece9ee3-…` × `b12e8b7b-…`) — mesmo `userId` sintético nos dois cálculos. |

Diagnóstico auxiliar (`diag-worker`): `Worker` respondeu (`pong`); a micro-sondagem manual de OPFS dentro do worker retornou erro de API da própria sondagem (`access.write is not a function` no Chrome 159) — resultado da sondagem, não do PowerSync: o `init()` completo do SDK com escrita/leitura persistente subsequente é a evidência válida de OPFS funcional.

## 6. Limitações e cenários não executados

- **E inconclusivo** nos itens 5–7 do cenário: coordenação interna não observável pela API pública; sobrevivente não re-consultou o banco após o fechamento da parceira.
- **Zen Browser e Chrome Android não executados** (Zen instalado via Flatpak, mas não usado; sem dispositivo Android acessível). Chrome testado é o de desktop Fedora via Flatpak, headless, com `--no-sandbox --disable-gpu` (exigências do ambiente containerizado; não afetam a semântica OPFS/SQLite, mas são diferenças registradas).
- Origem HTTP em loopback (contexto seguro) em vez de HTTPS com certificado: nenhum certificado foi criado/alterado.
- `persisted=false`: o navegador pode descartar o armazenamento sob pressão — persistência aqui significa sobrevivência a fechamento/reabertura normais, não imunidade à remoção.
- Sem sincronização/download: apenas abertura local, escrita local e fila CRUD (o escopo da pergunta).
- Recarregar **o aplicativo instalado/PWA** e fechar apenas a aba em navegador interativo não foram executados como gestos manuais separados; C/D cobrem recarga de página e reinicialização de processo.

## 7. Conclusão objetiva

O mesmo arquivo OPFS, reaberto em outra instância — inclusive após o encerramento completo do Chrome — preservou `getClientId()` (`3b7ed513-…` no banco principal), as sequências de `clientId`, a ordem e o conteúdo da fila. **A hipótese de identidade composta da 7.9.1 pode ser considerada validada também após reabertura real do OPFS** (cenários A, B, C, D, F, G aprovados). O compartilhamento multiabas é real; sua coordenação interna permanece inconclusiva por não observabilidade direta.

## 8. Arquivos criados/alterados e verificações

**Criados:** `opfs-harness.html`, `src/opfs-harness/main.ts`, `tools/validation/opfs-793/cdp-driver.mjs`, este relatório. **Alterados:** nenhum arquivo existente. Artefatos temporários removidos: perfil descartável do Chrome (`~/Downloads/chrome793-profile`, criado e apagado nesta tarefa) e servidor Vite de experimento encerrado. O banco OPFS produtivo e dados do usuário não foram tocados.

| Comando | Resultado |
|---|---|
| Driver CDP (Chrome real, OPFS) | Etapas `diag-worker/create/reopen/reload/mtab-a/mtab-b/final` concluídas com os resultados da §5 |
| `npm test` | **238/238 aprovados** (21 arquivos) — nenhum teste novo em jsdom (a evidência é o experimento em navegador real); sem regressão |
| `npm run typecheck` | Aprovado |
| `npm run lint` | Aprovado (após corrigir um `no-useless-assignment` no próprio harness) |
| `npm run build` | Aprovado (`dist/` ignorado pelo git; harness não entra no app) |

## 9. Confirmação expressa

Nenhuma infraestrutura remota (Supabase, PowerSync Cloud, rede, autenticação, migrations, RLS, RPCs, Sync Streams) e nenhum dado produtivo do aplicativo/usuário foram acessados ou alterados. Todos os dados da validação são sintéticos e estavam em bancos experimentais descartáveis, já removidos. Nenhum `uploadData` foi registrado, nenhum uploader foi implementado ou conectado, nenhuma dependência foi instalada e nenhum commit foi feito.
