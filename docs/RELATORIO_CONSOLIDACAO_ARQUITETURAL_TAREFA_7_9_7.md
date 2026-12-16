# Relatório — Consolidação arquitetural e validação dos mecanismos críticos do uploader (Tarefa 7.9.7)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Natureza:** investigação, validação experimental e consolidação. Nenhum uploader foi implementado; nenhum schema, migration ou infraestrutura foi alterado.
**Convenções:** `[APROVADA]` decisão vigente · `[COMPROVADO]` observado experimentalmente nesta ou em tarefas anteriores com o SDK/PG instalados · `[DOCUMENTADO]` tipos/documentação da versão instalada · `[RECOMENDAÇÃO]` proposta não aprovada · `[PENDENTE]` exige decisão, aprovação ou experimento futuro.

## 1. Resumo executivo

As decisões 7.9.1–7.9.6 são mutuamente consistentes; esta tarefa fecha as quatro questões que elas deixavam em aberto:

1. **Quarentena (§4):** a proposta da 7.9.6 pressupunha `operation_id` sempre calculável — falso para identidades inválidas. Nova arquitetura em camadas: preservação por **snapshot/toJSON validado** com dedupe por hash de conteúdo independente do `operation_id`; corrupção da fila (`getNextCrudTransaction` lançando) é **não preservável** e não deve ser completada. O SDK inclusive altera o `JSON.stringify` global (bigint→string) — achado [COMPROVADO] que veda serialização ingênua na cópia.
2. **Idempotência/concorrência (§5):** experimento em PostgreSQL 16 descartável comprovou o padrão **inserir-recibo-primeiro**: exatamente-uma-aplicação sob concorrência, recuperação do resultado anterior, e recuperação correta após rollback da vencedora. O padrão ingênuo (SELECT→aplica→insere) devolve **erro** à perdedora. A derivação da Alternativa A foi reproduzida em PL/pgSQL com **5/5 vetores idênticos ao cliente**.
3. **Dependências (§6):** PUT em quarentena + PATCH/DELETE posterior enviados normalmente são julgados pelo servidor (rejeição permanente registrada quando o pai inexiste) — sem corrupção server-side graças às âncoras; a política recomendada é independência com visibilidade (vínculo por entidade na UI), não bloqueio em cascata.
4. **Pendências (§7):** `profiles` fora da fila CRUD (fluxo de conta, já na matriz §5 da especificação); `space_members` por RPC; `space_settings` por RPC recomendado; recibos com retenção indefinida **mantida** (nenhuma expiração aprovável sem prova de quitação); multiabas: o SDK documenta três mecanismos de coordenação — risco residual ao uploader é baixo e mitigado por recibo+`complete()` idempotente, sem mutex adicional até evidência em contrário.

O plano de implementação integrado está na §9; as alterações textuais propostas para a especificação estão listadas na §8 — **nenhuma foi aplicada** (são recomendações, não requisitos).

## 2. Fontes consultadas

Documentos: `CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`, `ESPECIFICACAO_TECNICA_CONSOLIDADA.md` (v1.1.0, §§2.1–2.16, 3, 5, 7, 7.1, 8), `STATUS_IMPLEMENTACAO.md`, `AGENTS.md`, relatórios 7.2, 7.6, 7.7, 7.8, POC de revogação, 7.9.1, 7.9.2 (+revisão corretiva), 7.9.3, 7.9.4/decisão de roteamento, 7.9.5 e 7.9.6.
Código/tipos verificados (não só relatórios): `src/sync/{operationIdentity,uploaderContract,schema,powerSyncDatabase,powerSyncService}.ts`, POC de revogação, `node_modules/@powersync/common/lib/client/CommonPowerSyncDatabase.d.ts`, `.../connection/PowerSyncBackendConnector.d.ts`, `.../sync/options.d.ts`, `node_modules/@powersync/shared-internals/lib/.../CrudEntry.js`, `node_modules/@powersync/web/lib/db/adapters/wa-sqlite/vfs.d.ts` (SDK 2.7.2/common 2.5.1/shared-internals 1.6.1).

## 3. Estado das decisões anteriores

Sem contradições encontradas entre 7.9.1–7.9.6 e a especificação nos pontos cobertos (§8 detalha lacunas textuais, não contradições). Herda-se como vigente: identidade composta + UUID v8 versionado; contrato do cliente com snapshot profundo, espaço único, recorder obrigatório e `op` estrito; formatos reais medidos (7.9.3); `trackPrevious:['space_id']` sem `onlyWhenChanged` e imutabilidade (7.9.4); persistência OPFS entre reinicializações (7.9.5, Chrome desktop); fluxo/recebidas/desfechos do §7.1.

## 4. Arquitetura proposta para quarentena (fecha a inconsistência da 7.9.6)

### 4.1 O que o SDK entrega antes de `complete()` [COMPROVADO]

Inspeção do código instalado (`CrudEntryImpl.fromRow`, shared-internals 1.6.1): **cada** leitura reconstrói a entrada via `new CrudEntryImpl(parseInt(ps_crud.id), data.op, data.type, data.id, tx_id, data.data, data.old, data.metadata)` sobre `JSON.parse(ps_crud.data)`. Consequências medidas em `src/sync/quarantine-preservation.integration.test.ts` (8/8):

- `entry.toJSON()` devolve a forma persistida completa `{op_id, op, type, id, tx_id, data, old, metadata}` — é a representação mais fiel disponível sem tocar tabelas internas.
- `opData`/`previousValues` reais são **sempre valores JSON** (string/number/null/bool/objeto/array), porque nasceram de `JSON.parse`: round-trip `stringify→parse` é lossless para entradas de caminhos públicos (PUT com `NULL` omitido na escrita da fila; PATCH→`NULL` como `null` explícito).
- Adulterar os objetos em memória (incl. função/ciclo) **não contamina a fila**: reler com `getNextCrudTransaction()` reconstrói objetos íntegros do `ps_crud`. Logo, "conteúdo não copiável" de objetos vivos é recuperável por **releitura**, não um beco sem saída.
- `JSON.stringify` ingênuo **não serve** como serializador de preservação no processo do app: omite `undefined`, converte `Date` para string ISO e — achado desta tarefa — **importar `@powersync/web` altera o `JSON.stringify` global (bigint vira string `\"10\"` em vez de lançar)**. A cópia deve partir de extração validada campo a campo, nunca de stringify de objeto vivo arbitrário.
- `clientId` entregue é `parseInt(ps_crud.id)`: inteiro positivo; na prática, os caminhos públicos sempre produzem identidade válida quanto a `clientId`s — identidade inválida realista vem do **contexto** (usuário/clientId ausentes ou malformados), não das entradas.

### 4.2 Arquitetura em camadas [RECOMENDAÇÃO]

Unidade de quarentena = **a transação inteira** (é sobre ela que `complete()` age; fatiar quebraria atomicidade, ordem e identidade, que são da transação). Captura em camadas, pela ordem:

| Camada | Condição | O que persiste | `operation_id` | Dedupe |
|---|---|---|---|---|
| **T1** | Identidade derivável **e** snapshot validado (caminho normal) | Snapshot profundo campo a campo (`clientId,id,op,table,opData,previousValues` + `transactionId`/`metadata` da extração) | Presente (calculado) | `UNIQUE(operation_id)` |
| **T2** | Identidade **não** derivável (contexto inválido, `clientId` inválido), mas extração completa disponível | Mesma extração de T1, serializada por serializador próprio campo a campo (só subconjunto JSON-seguro: string/number finito/bool/null/array/objeto simples; qualquer outro valor ⇒ cai para T3) | Ausente (`NULL`) | `UNIQUE(dedupe_hash)` — SHA-256 da extração serializada (algoritmo público já existente no projeto, `sha256Hex`), independente do `operation_id` |
| **T3** | `getNextCrudTransaction()` **lança** (ex.: JSON corrompido em `ps_crud` — [COMPROVADO]: nenhuma entrada é obtível) **ou** extração contém valor não serializável com segurança | Apenas metadados: `id` local, timestamp do dispositivo, resumo do erro, `count` da fila (`getUploadQueueStats`) | Ausente | Sem hash de conteúdo disponível: ocorrência por `id` local (duplicidade tolerada neste caso patológico e raro) |
| **T4** | A própria escrita na quarentena falha (disco/quota OPFS) | Nada | — | — |

Regras por camada:

- **T1/T2:** verificar a cópia relendo a linha persistida e comparando profundamente com a extração (e, em T1, recomputar o `operation_id` a partir dos componentes persistidos) → só então `complete()`. Crash entre persistir e completar deixa cópia+fila: na releitura, o `dedupe_hash`/`operation_id` já existe ⇒ não duplica; completa-se sem recapturar.
- **T3:** **nunca** `complete()` (não há objeto-transação para completar). A transação permanece na cabeça da fila, bloqueando o FIFO por impossibilidade material de capturá-la — estado distinto e visível ("bloqueada, não preservável"), não um descarte. Recuperação exigiria reparo em nível de banco/SDK, fora do alcance do app [PENDENTE — nenhuma promessa de preservação integral].
- **T4:** nunca `complete()`; a fila permanece como hoje; repetir na próxima oportunidade de sync; erro persistido de quota deve aparecer como diagnóstico (não como sucesso silencioso).
- **IDs:** `id` local de quarentena = UUID gerado no dispositivo (`crypto.randomUUID()`), em toda camada. **Estados:** `quarantined` (T1/T2, já completada na fila), `blocked-unpreservable` (T3), `discarded` (decisão explícita do usuário sobre T1/T2; em T3 significa apenas dispensar o diagnóstico — a entrada segue bloqueada, o que a UI deve deixar claro).

Isso resolve a inconsistência: `operation_id`, componentes e `entries_json` da proposta anterior viram **campos opcionais por camada**, não pré-requisitos; a chave de dedupe primária passa a ser o hash da extração (sempre que há extração), e T3 admite honestamente não preservar.

### 4.3 Reprocessamento e descarte

Reprocessar = reconstruir uma transação processável a partir da cópia (T1/T2) e submetê-la ao caminho normal — só faz sentido se a causa desapareceu (ex.: schema com `trackPrevious` aplicado, contexto de autenticação corrigido). Troca de `space_id` e `multiple-spaces`, porém, são **permanentemente** inválidas por desenho (7.9.4): para elas o destino honesto é o descarte explícito informado, nunca o `complete()` silencioso. Retenção: indefinida até decisão do usuário; nenhum descarte automático.

## 5. Resultados dos experimentos de idempotência

Ambiente: PostgreSQL **16-alpine** em container descartável local (Podman, imagem em cache, sem rede externa), scripts em `tools/validation/upload-7_9_7/receipt-experiment.sql`; container removido ao fim. Tabelas de brinquedo `mutation_receipts/cards/card_activity` com o mesmo desenho do §2.15.

### 5.1 Paridade de derivação no servidor (Alternativa A)

Função PL/pgSQL `mural_operation_id(user, client, ids[])` (forma canônica com `octet_length`, `digest(...,'sha256')` via pgcrypto, mesmos ajustes de versão/variante): **5/5 vetores da 7.9.2 idênticos** ao cliente (incl. o caso UTF-8 `usuário/cliente-✓`). Conclusão [COMPROVADO]: a Alternativa A é implementável em PL/pgSQL sem custo proibitivo — remove o principal risco alegado contra ela; em TypeScript é ainda mais direta (mesmo algoritmo). Os vetores passam a ser o contrato de paridade cliente×servidor.

### 5.2 Concorrência, timeout e rollback (padrão inserir-recibo-primeiro)

Duas sessões `psql` verdadeiramente simultâneas executando `apply_op(actor, op, card, sleep, fail)`:

- **Vencedora commita:** saídas `applied` + `already:applied`; `apply_count=1`, atividades=1 — a perdedora bloqueou na inserção do recibo e recuperou o resultado anterior **sem aplicar efeito e sem erro**.
- **Vencedora rollbacka** (largada escalonada para forçar a ordem): vencedora `ERROR: simulated rollback`; a outra, bloqueada na PK, prosseguiu e `applied`; contadores 1/1/1 recibo; retentativa posterior: `already:applied`.
- **Timeout pós-commit (sequencial):** 1ª `applied`, repetição (resposta "perdida") `already:applied`, contadores 1/1.

### 5.3 Contraexemplo: padrão ingênuo SELECT→aplica→insere

Duas sessões simultâneas: uma `applied`, a outra **`ERROR: duplicate key … mutation_receipts_pkey`**. A atomicidade transacional preservou a integridade final (contadores 1/1 — os efeitos da perdedora rollbackaram junto), mas a perdedora não recupera o resultado anterior na mesma chamada: receberia um erro que o cliente classificaria como transitório e precisaria retentar para obter `already`. **Recomendação [RECOMENDAÇÃO]: inserir o recibo primeiro** (com `ON CONFLICT DO NOTHING` + leitura do resultado existente), transformando a corrida em caminho feliz para ambas. Mecanismo final no endpoint (ordem de locks §3.6 × ponto de inserção) segue **[PENDENTE]** de protótipo no endpoint real, mas o resultado contratado está demonstrado.

Distinção mantida: tombstones não participam deste experimento (são checados em outra etapa do §7.1); idempotência aqui cobre apenas reenvio **da mesma** operação.

## 6. Análise de dependências entre operações

Cenário: `PUT card` em quarentena (T1/T2, fila avançou) e, depois, `PATCH`/`DELETE` do mesmo card enviados normalmente.

- **Servidor:** sem o `PUT`, o ancestral inexiste → `PATCH`/`DELETE` dependente é rejeição permanente genérica (âncoras/falta de linha), registrada no cliente como tal — **nenhum estado inconsistente é produzido no servidor**: ele nunca aplica filha/patch sem pai (§§2.7-, 7.1).
- **Cliente:** a réplica local continua exibindo o card (a fila completada não apaga linhas locais; a reconciliação é por download) — divergência visível até o usuário reprocessar a quarentena ou descartá-la. Por isso a UI deve **vincular por entidade**: cada rejeição permanente cujo `id` (ou ancestral `card_id`) coincida com entradas em quarentena aparece como "dependente de operação em quarentena #N", com ação sugerida (reprocessar a quarentena primeiro). Correlação objetiva por `id`/`card_id` extraídos das entradas persistidas — sem inferência silenciosa.
- **Política [RECOMENDAÇÃO]:** independência por padrão (não bloquear dependentes em cascata — operações de outros cartões/espaços seguem; só as do mesmo agregado são afetadas, e essas o servidor rejeita com honestidade registrada). Bloqueio em cascata foi considerado e rejeitado: espalharia o bloqueio, exigiria grafo de dependências cliente que o servidor já resolve por âncoras, e adiaria detecção de erros reais. Mitigação do custo (perder o efeito do PATCH dependente) — reter o conteúdo também nas **rejeições permanentes** para permitir reprocessamento posterior junto da quarentena [RECOMENDAÇÃO; hoje `PermanentRejectionRecord` guarda só metadados — estender o recorder para guardar as entradas é decisão de implementação futura, com o mesmo serializador validado da §4].
- **Dentro da mesma transação:** atomicidade já garantida pelo contrato (ordem de aplicação sequencial no servidor, uma chamada, uma resposta).
- **Reprocessar a quarentena depois** que dependentes foram rejeitados: o `PUT` pode então aplicar; os dependentes só voltam se os seus conteúdos retidos (acima) forem reprocessados — nunca automaticamente.

## 7. Decisões sobre as pendências arquiteturais

### 7.1 `profiles` — fora da fila CRUD [RECOMENDAÇÃO, alinhada à especificação]

A matriz de autorização (§5, linha `profiles`: escrita "Backend/fluxo de conta… Só o próprio, só campos de exibição") já destina a escrita a fluxo de conta, não à fila. `profiles` não tem `space_id` nem pertencimento a espaço; forçá-lo no funil de espaço único seria um pseudo-espaço artificial. **Decisão proposta:** escrita de perfil via API autenticada direta com RLS `id = auth.uid()` (online); edição de perfil offline **não** entra no MVP da fila do mural (se um dia for necessária, fila própria do app fora do PowerSync — decisão de produto **[PENDENTE]**). O download continua pela Sync Stream especial (§8).

### 7.2 `space_members` e `space_settings`

- **`space_members` — RPC/operação de domínio, nunca fila** [APROVADA na especificação §7/§3.1]: transferência de propriedade é atômica (membro owner + `created_by`), remoção/saída têm invariantes sob lock da linha do espaço; enfileirar tornaria revogação e corrida de proprietário dependentes de ordem de chegada de dispositivos. A tabela entra no cliente **só por download**.
- **`space_settings`:** criação já é RPC (§7). Para **atualizações** (ex.: retenção da Lixeira), [RECOMENDAÇÃO] também RPC online no MVP — valor administrativo, baixa frequência, sem necessidade de offline, e evita a questão do `space_id`-como-PK no roteamento. Se telemetria/produto um dia exigir edição offline de settings, a fila é viável (`space_id` direto + trackPrevious + lock da linha do espaço no endpoint, padrão O1), mas isso é decisão futura, não premissa. Nenhuma das duas precisa do mesmo mecanismo dos cartões — uniformidade de fila para todo o schema foi explicitamente rejeitada como premissa.

### 7.3 Coordenação entre abas

**Comprovado (7.9.5):** mesmo arquivo reaberto nas duas abas; `getClientId()` idêntico; escrita de uma visível à outra; fila sem duplicação/perda observada; persistência entre fechamentos/reinicializações. **Documentado nos tipos instalados** (`vfs.d.ts` do `SimpleOpfsVFS`, três configurações por capacidade do navegador): *shared worker* (todas as abas no mesmo worker, sem depender de navigator locks), `readwrite-unsafe` no Chromium **com navigator locks** do SDK contra escrita concorrente, e fallback fecha-abre nos demais. **Inconclusivo:** qual configuração o Chrome headless da 7.9.5 efetivamente usou, se dois loops de uploader simultâneos leriam a mesma transação, e a re-consulta pela aba sobrevivente.

Risco ao uploader e mitigação já existente: mesmo que duas abas enviem a mesma transação, o servidor deduplica (recibo, §5) e o segundo `complete()` é inócuo na prática (corte `<= último clientId`, 7.9.1). **Conclusão [RECOMENDAÇÃO]: nenhum mecanismo adicional de exclusão mútua agora** (Web Locks próprio seria redundante sem evidência de necessidade — e o próprio SDK já os usa no modo Chromium); o experimento que encerra a questão é rodar o loop de processamento nas duas abas do harness da 7.9.5 e observar entrega única/dupla e o comportamento dos `complete()`s. Até lá, tratar coordenação interna como hipótese [DOCUMENTADO], não como garantia medida.

### 7.4 Retenção de recibos

A retenção indefinida [APROVADA §2.15] permanece **a política** — nenhuma expiração é aprovável hoje: (i) crescimento é linear e previsível (~uma linha por operação aceita), monitorável; (ii) privacidade: o recibo guarda só `(actor, operation_id, result, processed_at)` — metadado de frequência temporal que o servidor já possui em forma mais rica (atividades); (iii) a remoção prematura reabre duplicidade exatamente no efeito mais sensível (atividade duplicada — `card_activity` não tem chave natural por operação fora o recibo), inclusive para dispositivo offline há meses, simétrico ao argumento dos tombstones (§2.16, retenção proibida de expirar por idade sem prova de quitação). Diferença para tombstones: purgar tombstone ressuscita **entidade**; purgar recibo repete **efeitos** de operação ainda válida. Critério futuro admissível [PENDENTE]: watermark de quitação por dispositivo provado (nenhuma fila local anterior ao corte pode voltar) — mecanismo inexistente hoje, portanto **nenhuma política de expiração é proposta**.

## 8. Revisão da especificação técnica consolidada

Comparação decisões × especificação: nenhuma contradição material encontrada; lacunas textuais (a formalizar em revisão futura **com aprovação**, sem alteração de schema):

| # | Lacuna na especificação | Proposta (não aplicada) |
|---|---|---|
| 1 | Derivação do `operation_id` (§2.15 só o declara `uuid`) | Registrar Alt. A + por que o servidor recalcula com `sub`; vetores como anexo de paridade |
| 2 | Serialização de concorrência do recibo (passo 7 não detalha o mecanismo) | Registrar o resultado contratado (§5) e o padrão inserir-primeiro como recomendação |
| 3 | Quarentena local e its camadas | Nova seção pós-7.9.6/7.9.7, após aprovação da proposta |
| 4 | `profiles` fora da fila (só implícito na matriz §5) | Explicitar na tabela do §7: escrita por fluxo de conta |
| 5 | `space_settings` atualização: fila × RPC indefinido | Registrar a recomendação RPC no MVP (§7.2) |
| 6 | `labels.space_id` sem o termo "imutável" (7.9.4 já a decidiu) | Ajuste de uma palavra na regra do §2.10 |
| 7 | Mapeamento HTTP dos desfechos (§5) só implícito | Tabela status→desfecho no §7.1 |

**Nenhuma alteração documental foi feita na especificação nesta tarefa**: promovê-la unilateralmente converteria recomendações em requisitos. Todos os itens acima são propostas para a revisão aprovada seguinte.

## 9. Plano integrado de implementação do uploader

Ordem com dependências (→ = depende de):

1. **Identidade no servidor** — implementar recalculação v1 no runtime escolhido do endpoint + suíte de vetores de paridade (5 vetores aqui + suíte do cliente). *Depende de:* escolha do runtime. *Critério:* vetores idênticos nos dois lados; divergência ⇒ rejeição permanente genérica testada.
2. **Receipts e atomicidade** — tabelas do §2.15 em ambiente de desenvolvimento aprovado; endpoint com o fluxo completo da §5 do relatório 7.9.6 (recibo-primeiro, resultado anterior mínimo, rollback da perdedora). *Critério:* repetir os três cenários da §5.2 deste relatório contra o endpoint real (HTTP), não só SQL direto.
3. **Autorização/espaço autoritativo** — membership vigente, âncoras/FKs compostas, imutabilidade, tombstones, locks §3.6. *Critério:* matriz de desfechos §5 coberta por testes com dois usuários e dois espaços.
4. **Schema local futuro** [aprovação prévia] — tabelas sincronizadas com `space_id` + `trackPrevious:['space_id']`, tabela de quarentena (§4) e reflexo no recorder de rejeições (conteúdo retido, §6). *Critério:* asserções de disponibilidade de `space_id` em PATCH/DELETE reais (padrão 7.9.3) sobre o schema do app.
5. **Loop do uploader no cliente** — `MutationUploader`/`uploadData` chamando `getNextCrudTransaction()` + `processCrudTransaction` por transação; lançar = transitório, resolver-após-`complete()` = definitivo; serialização do payload da Alt. A. *Depende de:* 1–4. *Critério:* sem `completeData`/`getCrudBatch`.
6. **Classificação e quarentena** — fiação handler→endpoint (matriz §5), `onPermanentRejection` persistente, quarentena T1–T4 com dedupe/read-back, crashes simulados entre persistir-e-completar.
7. **Dependências** — vínculo quarentena↔rejeições por entidade na camada de diagnóstico; reprocessamento manual ordenado.
8. **Falhas/retries/crashes** — matriz de injeção: rede, 401/expiração, 5xx, resposta malformada, `complete()` falhando, crash entre quarentena e `complete()`, duas abas processando.
9. **Observabilidade** — dead-letter server-side (aprovado §7.1, sem UI MVP), logs correlacionáveis por `operation_id`, contador de quarentena, métricas de duplicidade detectada.
10. **Testes automatizados** — contrato do cliente (existentes), endpoint (integração PG real em ambiente aprovado), paridade de vetores em CI nos dois lados.
11. **Validação em navegador** — repetir a matriz 7.9.3/7.9.5 sobre o schema do app; experimento multiabas com loop de uploader nas duas abas (§7.3).
12. **Rollout** — ambientes já estratificados (desenvolvimento antes de produção, AGENTS §19.2); nenhuma decisão desta tarefa autoriza tocar `Nós`/produção.

Riscos principais: paridade de derivação em runtime não-TS (mitigado: PL/pgSQL provado); janela de crash da quarentena (mitigada por dedupe/read-back); dependentes rejeitados perdendo efeito se o recorder não retiver conteúdo (mitigado no item 4/7); coordenação multiabas não demonstrada no loop (mitigado por recibo; experimento no item 11).

## 10. Pendências que realmente exigem nova decisão ou autorização

- **Aprovações pendentes:** Alt. A como decisão (runtime do endpoint); quarentena e schema local (trackPrevious + tabela); UX mínima de quarentena/rejeições; `profiles` online-only e `space_settings` por RPC; retenção de conteúdo nas rejeições permanentes.
- **Autorizações de ambiente:** qualquer experimento/migration em Supabase de desenvolvimento (`Mural-Desenvolvimento`, quando criado) e instância PowerSync correspondente — inexistentes/ociosos nesta tarefa; o projeto `Nós` está fora de alcance por instrução expressa.
- **Experimentos futuros:** endpoint HTTP real (concorrência ponta-a-ponta), crash na quarentena, loop multiabas, paridade contínua em CI.

## 11. Arquivos, experimentos e verificações desta tarefa

**Criados:** este relatório; `src/sync/quarantine-preservation.integration.test.ts` (8 testes); `tools/validation/upload-7_9_7/receipt-experiment.sql`. **Alterados:** nenhum arquivo existente (especificação intacta — propostas na §8). Experimentos temporários removidos: container PostgreSQL descartável e sondagens avulsas (`zz-debug.test.ts`).

| Verificação | Resultado |
|---|---|
| `quarantine-preservation.integration.test.ts` | **8/8 aprovados** (toJSON, round-trip JSON, releitura íntegra após adulteração, aninhado aceito pelo snapshot, identidade inválida com conteúdo preservável, snapshot rejeita adulterado mas fila relida íntegra, `ps_crud` corrompido ⇒ `getNext` lança, limites do stringify) |
| PostgreSQL descartável (Podman, 16-alpine) | Paridade **5/5** vetores; sequencial `applied→already:applied` (1/1); concorrência vencedora-comita (1/1); vencedora-rollbacka → outra aplica (1/1/1); ingênuo ⇒ `duplicate key` na perdedora, contadores íntegros após rollback |
| `npm test` | **246/246 aprovados** (22 arquivos; +8 desta tarefa) |
| `npm run typecheck` / `npm run lint` / `npm run build` | Aprovados |

**Questões encerradas:** preservação em quarentena por camadas (incl. limites reais do SDK); mecanismo de concorrência/readback do recibo (resultado contratado); paridade de derivação também em PL/pgSQL; destino de `profiles` e de `space_members` (recomendado, alinhado à spec); risco multiabas delimitado e mitigação existente.
**Questões ainda pendentes:** aprovações listadas na §10; coordenação interna multiabas no loop; purga de recibos (sem critério de quitação, nenhuma expiração); escrita offline de `profiles` (produto).

Nenhum uploader foi implementado, nenhum dado real foi usado, nenhuma infraestrutura externa foi acessada (o PostgreSQL foi um container local descartável, removido ao fim) e nenhum commit foi feito.
