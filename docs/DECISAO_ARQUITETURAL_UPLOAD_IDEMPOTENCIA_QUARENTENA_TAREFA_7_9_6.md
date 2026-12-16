# Decisão arquitetural — contrato de upload, idempotência e tratamento da fila (Tarefa 7.9.6)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Natureza:** análise, pesquisa técnica e documentação. Nenhum uploader foi implementado; nenhum código, schema, banco ou serviço externo foi alterado.
**Fontes:** `AGENTS.md`; `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`; `docs/STATUS_IMPLEMENTACAO.md`; `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` (v1.1.0); relatórios das tarefas 7.9.1, 7.9.2, revisão corretiva da 7.9.2, 7.9.3, 7.9.4 e 7.9.5; `src/sync/operationIdentity.ts`, `uploaderContract.ts`, `schema.ts`, POC de revogação; tipos instalados do SDK 2.7.2 (`@powersync/common` 2.5.1).

**Convenções de leitura** — cada afirmação é marcada como uma de:
**[APROVADA]** decisão já tomada (especificação ou tarefas 7.9.1–7.9.5) ·
**[COMPROVADO]** comportamento observado experimentalmente no SDK instalado ·
**[DOCUMENTADO]** comportamento descrito nos tipos/docs da versão instalada ·
**[RECOMENDAÇÃO]** proposta técnica desta tarefa, ainda não aprovada como produto ·
**[PENDENTE]** questão aberta que exige decisão ou experimento futuro.

## 1. Resumo executivo

O contrato de upload fica fechado sobre quatro decisões novas propostas e as herdadas:

1. **Identidade no servidor — Alternativa A [RECOMENDAÇÃO]:** o cliente envia `powersyncClientId` + `crudClientIds` (além do `operation_id` derivado, como conferência); o servidor **recalcula** o UUID v8 com `actor = sub` do JWT validado e só prossegue se coincidir. O `userId` declarado pelo cliente nunca é usado.
2. **Idempotência — `mutation_receipts` [APROVADA na especificação]:** recibo + mutação + atividade na **mesma transação PostgreSQL**, PK `(actor_id, operation_id)`, `result` mínimo, retenção indefinida inicial; concorrência serializada pela PK (mecanismo concreto: §4). Recibos **não** substituem `sync_tombstones`.
3. **Respostas definitivas autorizam `complete()`; todo o resto preserva a fila [APROVADA, herdada]:** aceita e já-processada confirmam; rejeição permanente confirma **somente após registro local bem-sucedido**; falha transitória, erro de autenticação, resposta malformada/incompatível e divergência de derivação **não** confirmam.
4. **Quarentena estrutural local [PROPOSTA]:** transação que o cliente não consegue processar com segurança (espaço indeterminado/múltiplo, entrada inválida, tentativa de troca de `space_id`) é **copiada integralmente para uma tabela local de quarentena (futura, `localOnly`) e só então** `complete()` é chamado para destravar a fila FIFO — nunca descarte sem cópia recuperável. Exige aprovação de schema local e de UX (§7).

O restante deste documento justifica, integra ao fluxo §7.1 da especificação e lista o que ainda depende de experimento.

## 2. Estado anterior e decisões herdadas

| Origem | Decisão | Estado |
|---|---|---|
| 7.9.1 | Identidade = `(user_id, powersync_client_id, clientIds ordenados)`; `transactionId` só metadado; `complete()` remove a transação inteira; uma transação = um espaço | [APROVADA], experimentada em `InMemoryVfs` |
| 7.9.2 | `operation_id` = UUID v8 de SHA-256 sobre forma canônica versionada com separação de domínio; contrato `processCrudTransaction` (snapshot → espaço único → handler único → resposta definitiva validada → `complete()`) | [APROVADA] no contrato do cliente |
| Revisão corretiva 7.9.2 | UTF-16 malformada rejeitada; rejeição permanente **sem recorder não confirma**; snapshot profundo imutável; `op` ∈ {PUT, PATCH, DELETE} | [APROVADA] |
| 7.9.3 | Formato real medido: PUT omite `NULL`s, PATCH só alterados (→`NULL` explícito), DELETE sem `opData`, `previousValues` completo com track; snapshot aceitou 13/13 entradas reais | [COMPROVADO] |
| 7.9.4 | `trackPrevious: {columns:['space_id']}` sem `onlyWhenChanged`; `space_id` imutável em todas as tabelas; servidor autoritativo por âncoras; metadados SDK fora do contrato enquanto `trackMetadata` desligado | [APROVADA] como decisão arquitetural (execução no schema local futuro **[PENDENTE]** de aprovação) |
| 7.9.5 | Mesmo arquivo OPFS reaberto preserva `getClientId()`/fila após fechar instância, recarregar e **encerrar/reabrir o Chrome**; banco novo recebe outra identidade | [COMPROVADO] em Chrome desktop; multiabas: compartilhamento provado, coordenação interna **[PENDENTE]**/inconclusiva |
| Especificação §2.15/§2.16/§7.1 | `mutation_receipts` e `sync_tombstones` aprovadas (backend-only); fluxo transacional do endpoint em 7 passos com desfechos definidos | [APROVADA], não implementada |

Nenhuma decisão herdada é reaberta abaixo sem evidência concreta de inconsistência — nenhuma foi encontrada.

## 3. Identidade e autenticação no servidor

### 3.1 Regra de autoridade [APROVADA]

O ator é **exclusivamente** `sub` do JWT validado (assinatura, issuer, expiração, audience — §7.1 passo 1). Qualquer `userId` declarado pelo cliente é ignorado pelo servidor. Consequência prática para a derivação: o servidor recalcula a forma canônica com `(sub, powersyncClientId, crudClientIds)` — se o cliente derivou com outro usuário (ex.: sessão trocada), o valor não confere e a operação é tratada como incompatível (§5, linha "divergência de derivação").

### 3.2 Alternativas comparadas

**Alternativa A — cliente envia os componentes; servidor recalcula.**
Payload por operação: `operation_id` (conferência), `powersyncClientId`, `crudClientIds[]` (já presentes em `UploadTransactionRequest.identity` no contrato atual — nenhum campo novo no cliente).

**Alternativa B — cliente envia só o `operation_id`; servidor o trata como opaco**, sempre sob a PK `(actor_id, operation_id)`.

| Dimensão | A (recalcular) | B (opaco) |
|---|---|---|
| Integridade/vinculação | O servidor **prende** o `operation_id` ao conjunto de componentes: divergência componente↔id é detectável e rejeitável antes de aplicar | Nenhuma vinculação verificável: um id reutilizado por engano para outra transação é aceito como a mesma operação |
| Colisão/manipulação | Cliente malicioso pode fabricar componentes arbitrários e derivar um id "válido" — mas só dentro do próprio escopo de ator (PK composta), logo o dano é limitado a si mesmo [herdado da 7.9.1 §7.2]. Colisão acidental entre operações distintas do mesmo ator exige quebra do SHA-256 truncado (~2^61, 7.9.2) | Idem quanto à colisão acidental (a derivação no cliente é a mesma); **mas** um bug de derivação que reutilize ids (ex.: `clientId`s reiniciados após perda do arquivo OPFS **sem** trocar o `powersync_clientId`) passaria despercebido pelo servidor, deduplicando indevidamente a segunda operação |
| Compatibilidade UUID v8 atual | Total: o servidor reproduz exatamente o algoritmo v1 (domínio versionado, prefixos de comprimento em bytes, SHA-256, truncatura, bits de versão/variante) | Total no formato; o servidor não precisa implementá-la |
| Reproduzir canonicalização no servidor | Custo único: implementar a forma canônica + SHA-256 na linguagem do endpoint e fixar os **mesmos vetores** da 7.9.2 como teste de paridade. Em endpoint TypeScript é trivial; em PL/pgSQL é trabalhoso (montagem da string canônica + `pgcrypto`) — escolha do runtime do endpoint afeta o custo | Zero |
| Endpoint PowerSync futuro | Compatível: o `MutationUploader` lê a transação e serializa os três campos já coletados pelo contrato | Compatível, com menos campos |
| Depuração/auditoria | Servidor registra componentes + id derivado: dá para reconstruir *qual* transação local gerou um recibo, detectar skew de versão do algoritmo (domínio `/v1`) e diagnosticar divergências em dead-letter | Servidor vê só um UUID opaco; auditoria depende 100% dos logs do cliente |

### 3.3 Recomendação [RECOMENDAÇÃO]

**Alternativa A.** Justificativa: o ganho decisivo não é "segurança contra cliente malicioso" (limitada pelo escopo por ator nas duas alternativas) e sim **integridade de vinculação e detectabilidade de erros**: divergência de derivação, troca de sessão, arquivo perdido com sequência reiniciada e skew de versão do algoritmo tornam-se eventos observáveis e rejeitáveis no servidor, em vez de deduplicações silenciosas erradas (perda de dados do próprio usuário). O custo é finito e testável (vetores fixos compartilhados cliente/servidor viram contrato). A Alternativa B fica como reserva aceitável **somente se** o endpoint for implementado em PL/pgSQL puro e o custo de paridade se mostrar desproporcional — decisão a registrar quando o runtime do endpoint for escolhido **[PENDENTE]**.

Consequências registradas: (i) o algoritmo v1 **não muda**; qualquer mudança futura é v2 com novo domínio, e o servidor deve saber quais versões aceita (hoje: só v1) [APROVADA na 7.9.2]; (ii) `userId` **não** é transmitido como componente confiável — entra na derivação apenas o `sub`; (iii) payload adicional é uma lista de inteiros por operação, desprezível frente às entradas CRUD.

## 4. Idempotência com `mutation_receipts`

Contrato [APROVADA na especificação §2.15/§7.1], aqui fechado operacionalmente:

- **Chave/escopo:** PK `(actor_id, operation_id)`; `actor_id` sempre do JWT. Um recibo só existe para operação **aceita** (aplicada uma vez); rejeições permanentes **não** geram recibo (retentativa após reingresso é reavaliada — §7.1).
- **Atomicidade:** mutação de domínio + `card_activity` (quando aplicável) + recibo na **mesma transação PostgreSQL**; commit ou rollback levam os três juntos. **[COMPROVADO]** no protótipo descartável da tarefa 7.2 (grupo F: aplicação única, timeout pós-commit sem duplicar atividade, rollback+retentativa aplicando uma vez, concorrência serializada na PK) — protótipo em PG descartável, **não** o endpoint real **[PENDENTE]** de integração.
- **Reenvio após commit com resposta perdida:** o endpoint encontra o recibo, **revalida a autorização vigente** (passos 2–3 do §7.1 — o resultado só sai depois), e devolve o `result` mínimo anterior sem reaplicar efeito algum.
- **Concorrência com o mesmo identificador:** as duas sessões podem consultar "ausente" ao mesmo tempo; a serialização acontece na inserção do recibo. [RECOMENDAÇÃO de mecanismo] a inserção do recibo deve ser o **ponto de serialização dentro da transação de aplicação**: a sessão perdedora bloqueia na PK até a vencedora commitar/rollbackar; se commitar, a perdedora **rollbacka a sua transação inteira** (nenhum efeito dela sobrevive) e responde o resultado anterior; se rollbackar, a perdedora reexecuta a aplicação em nova transação, uma única vez. Em termos de implementação, isso corresponde a inserir o recibo (com tratamento de conflito) **antes** de aplicar efeitos, ou a um advisory lock transacional por `(actor, operation_id)` integrado à ordem global de locks do §3.6 — a escolha e sua prova pertencem à prototipação do endpoint **[PENDENTE: experimento]**. O **resultado** contratado independe do mecanismo: exatamente uma aplicação, exatamente um recibo, nenhuma atividade duplicada.
- **Conteúdo mínimo do recibo:** exatamente `(actor_id, operation_id, result, processed_at)`, com `result` = apenas o código mínimo de desfecho devolvível (ex.: aceita), sem payload protegido (§2.15 [APROVADA]). `operation_type` e FK de `actor_id` seguem **[PENDENTES]** na especificação — não inventar.
- **Mesmo identificador, conteúdo divergente:** com a Alternativa A (§3), divergência de *componentes* é impossível por construção (se os componentes diferem, o id recalculado difere) e divergência *id↔componentes* é rejeitada como incompatível (§5). Resta a divergência de **conteúdo das entradas** (`opData`) com os mesmos componentes — não detectável sem armazenar um resumo do conteúdo, o que o contrato mínimo do recibo não prevê. Comportamento contratado: vale o recibo (primeira operação vence; retentativa recebe o resultado anterior), porque reaplicar seria pior. Registrar em dead-letter/diagnóstico **se** o endpoint tiver como comparar (ex.: resumo efêmero em log) é **[RECOMENDAÇÃO]**; incluir digest no recibo mudaria o §2.15 e exigiria decisão de produto **[PENDENTE]**.
- **Retenção:** indefinida inicial [APROVADA §2.15/7.7]. Risco: crescimento sem limite; purgar cedo demais reabre duplicidade em retentativas tardias (inclusive de dispositivo que ficou offline por meses). Critério de revisão futura: prova de quitação (nenhum dispositivo pode reenviar operações anteriores ao corte) — mecanismo **[PENDENTE]**, mesma lógica dos tombstones.
- **Não confundir com `sync_tombstones` [APROVADA §2.16]:** recibo deduplica **a mesma operação** reenviada; tombstone impede que uma operação **distinta** antiga recrie entidade excluída definitivamente (escopo `(entity_type, entity_id)`, 5 tipos, marca do espaço para exclusão de espaço). Uma operação nova e válida sobre entidade tombstonada é rejeitada pelo tombstone; a mesma operação reenviada é deduplicada pelo recibo. Ambos são verificados no fluxo §7.1 (recibo no passo 2; tombstone no passo 5, sob locks).

## 5. Classificação de respostas do endpoint e `complete()`

Base: desfechos do §7.1 [APROVADA] + mecânica do SDK 2.7.2 [DOCUMENTADO nos tipos instalados: `MutationUploader` resolvido sinaliza o ciclo concluído; erro lançado é retentado após `retryDelayMs` (`options.d.ts`)] + contrato do cliente (7.9.2/revisão).

| # | Resultado do endpoint | Recibo? | Cliente: `complete()`? | Semântica final |
|---|---|---|---|---|
| 1 | Aceita (aplicada) | Sim, na mesma tx | ✅ após resposta | `accepted` |
| 2 | Já processada + ator ainda autorizado | já existe | ✅ | `accepted` (`alreadyProcessed`) com o resultado mínimo anterior |
| 3 | Rejeição permanente de domínio/autorização (incl. entidade excluída, violação de imutabilidade, divergência de derivação) | **Não** | ✅ **somente após** o registro local concluir com sucesso; sem recorder/falha ⇒ transitória sem `complete()` | `permanent-rejection` ≠ sucesso; registro obrigatório (correção 7.9.2) |
| 4 | Já processada, mas membership hoje revogada | existe (sem reler resultado) | ✅ idem linha 3 | Rejeição genérica **indistinguível** da linha 3 (§7.1) |
| 5 | Erro de autenticação (JWT inválido/expirado, 401) | Não | ❌ | Transitória de sessão: fila preservada; upload suspenso até reautenticar (AGENTS §16); nunca registrar como rejeição de domínio |
| 6 | Transitório de infraestrutura (rede, timeout, 5xx, indisponibilidade) | Não (rollback preserva a aplicação atômica) | ❌ | `TransientUploadError`; o SDK reentrega a mesma transação com o mesmo `operation_id` |
| 7 | Resposta inválida/incompatível (malformada, `operationId` divergente, corpo fora do contrato) | Não se aplica | ❌ | Transitória do ponto de vista do cliente: sem resposta definitiva válida não há confirmação; preservar para diagnóstico/retry |
| 8 | Divergência de derivação (componentes × `operation_id`, Alt. A) | Não | ✅ via linha 3 (permanente, genérica externamente; diagnóstico interno no servidor) | Bug de cliente determinístico: repetir não o corrige; registrar e avançar a fila, com dead-letter no servidor |

Mapeamento HTTP [RECOMENDAÇÃO, alinhada ao §7.1 "2xx com o motivo + `complete()`; exceção/5xx jamais para rejeição permanente"]: desfechos definitivos (linhas 1–4, 8) = **2xx com corpo de desfecho**; autenticação = 401; transitório = 5xx/rede. O cliente trata **qualquer** corpo fora do contrato como linha 7, independentemente do status.

**Rejeições de segurança genéricas [APROVADA §7.1]:** "nunca membro", "membership revogada (processada ou não)" e "espaço/entidade excluída" compartilham o **mesmo formato/código externo**, sem payload, sem revelar existência de entidade/espaço nem resultado anterior. Internamente o servidor pode distinguir (dead-letter/diagnóstico aprovado no §7.1, sem UI no MVP) e `ENTITY_DELETED` permanece só interno.

## 6. Roteamento por espaço (integração da 7.9.4)

[APROVADA na 7.9.4, incorporada sem alteração] `trackPrevious:{columns:['space_id']}` sem `onlyWhenChanged` nas tabelas enfileiradas com a coluna; `spaces` pelo `id`; `profiles` fora do roteamento até decisão específica; `space_id` imutável (alteração = inválida, nunca transferência); transação de um único espaço.

Integração com as validações: o `space_id` de roteamento (cliente) só **agrupa e pré-filtra**; a autorização real resolve o espaço das **âncoras** (linha da entidade e, para filhas, `(card_id, space_id)→cards(id, space_id)` e demais FKs compostas) sob os locks espaço→cartão→advisory (§3.6), confere membership **vigente** em `space_members`, tombstones de si e ancestrais, e só então valida domínio. Um `PUT` de filha declara um `space_id` pretendido que só é aceito se o ancestral existir **nesse** espaço; um `PATCH` com `space_id` diverso do armazenado é a violação de imutabilidade da linha 3/8 da tabela de respostas.

## 7. Quarentena e bloqueio FIFO

### 7.1 Limitação do SDK 2.7.2 [COMPROVADO/DOCUMENTADO]

Não existe API pública de remoção/skip seletivo de uma transação da fila: os tipos instalados expõem apenas leitura (`getNextCrudTransaction`, `getCrudTransactions`, `getCrudBatch` — este fraciona transações e **não** deve ser usado aqui) e confirmação total da transação (`complete()`, SQL `DELETE … WHERE id <= último clientId`, 7.9.1); o iterador marca como completadas a transação e **todas as anteriores já emitidas** (7.9.1), logo "pular" a cabeça da fila completando uma posterior também a conclui; `disconnectAndClear` apaga fila **e** réplica (tudo-ou-nada, inaceitável para quarentena). Conclusão: sem copiar antes, qualquer desbloqueio é descarte.

### 7.2 Duas falhas distintas que não devem ser misturadas

| | Rejeição permanente do **servidor** (§5) | Quarentena estrutural **local** |
|---|---|---|
| Quem decidiu | Endpoint, com autoridade e âncoras | Cliente, por não conseguir interpretar com segurança |
| Resposta definitiva existe? | Sim (2xx com motivo) | Não — nada foi enviado |
| Recibo/atividade | Não / não | N/A |
| `complete()` | Sim, **após registro** da rejeição | Sim, **após cópia integral recuperável** (§7.3) |
| Recuperação | Reavaliada só por nova operação do usuário | Reprocessável a partir da cópia (§7.5) |

### 7.3 Política proposta [PROPOSTA — exige aprovações de schema e de produto]

**Condições de quarentena** (somente estruturais, detectadas antes de enviar — razões já tipadas em `TransactionNotProcessableError`): `undetermined-space`, `multiple-spaces`, `invalid-entry` (incl. `op` fora de PUT/PATCH/DELETE), `invalid-identity`, `unsnapshotable-entry` e o conflito opData×previousValues na tentativa de troca de `space_id`. Nunca para transitórios, autenticação ou rejeições do servidor.

**Sequência obrigatória:** (1) snapshot imutável da transação (caminho atual); (2) persistir a cópia na tabela local de quarentena e **confirmar a escrita** (relê-la da réplica local); (3) só então `complete()`. A ordem inversa está proibida. Se (2) falhar, não completa — a fila segue bloqueada, como hoje. A janela de crash entre (2) e (3) é segura por construção: restam cópia **e** entrada na fila; na próxima leitura, a mesma `operation_id` é reconhecida e **não** se duplica a cópia (§7.4).

**Persistência (futura; nenhum mecanismo existente é reutilizado em silêncio):** [PROPOSTA] nova tabela `localOnly` no schema local do aplicativo — precedente de *mecanismo* apenas: a POC de revogação já grava `poc_discard_log` (`localOnly`) antes de `complete()`, provando que escrita local-only não gera nova fila e sobrevive no mesmo arquivo. A tabela definitiva não existe e sua criação é mudança de schema local **[PENDENTE de aprovação]**. Campos mínimos propostos:

```
upload_quarantine(
  id                -- PK local (gerado no dispositivo)
  operation_id      -- UUID v8 derivado (identidade original preservada)
  user_id, powersync_client_id, crud_client_ids  -- componentes p/ recomputar
  entries_json      -- snapshot completo (clientId,id,op,table,opData,previousValues)
  transaction_id    -- metadado SDK (nullable), correlação apenas
  reason, detail    -- código da quarentena + contexto (índice da entrada etc.)
  created_at        -- relógio do dispositivo, só ordenação local
  status            -- 'quarantined' | 'discarded' (+ decided_at)
  UNIQUE(operation_id)  -- idempotência da própria quarentena
)
```
Retenção: indefinida até decisão do usuário/sistema (cópias são excepcionais e pequenas; retenção por idade perderia a recuperabilidade que justifica o mecanismo) [RECOMENDAÇÃO].

### 7.4 Dependências, ordem e reinicialização

- **Ordem/identidade:** a ordem histórica fica registrada pelos `crudClientIds` e pela sequência de inserção na quarentena; a identidade é recomputável e conferível contra a cópia.
- **Dependentes:** transações seguintes **não** são retidas em cascata. Elas sobem ao servidor e são julgadas por âncoras — um `PATCH` cujo `PUT` está em quarentena tende a rejeição permanente (pai ausente), registrada como tal. Nada é reaplicado automaticamente em silêncio.
- **Reinicialização:** a tabela vive no mesmo arquivo OPFS cuja persistência foi validada na 7.9.5 (Chrome desktop); no startup, o app varre `status='quarantined'` e expõe o contador (§7.5). Consistência com a fila após crash no meio da sequência: §7.3 (cópia+fila coexistem; dedupe por `operation_id`).

### 7.5 Usuário, reprocessamento e descarte

Superfície mínima proposta para o MVP [PROPOSTA de produto, não aprovada]: contador/indicador de "operações aguardando revisão", lista com data e motivo, e três ações por item — **Reprocessar** (tenta o caminho normal de novo; útil quando a causa era falta de dado resolvível, como schema com `trackPrevious` finalmente aplicado), **Ver conteúdo** (somente leitura do snapshot), **Descartar** (confirmação explícita; marca `discarded` e só então remove a cópia). Reprocessar uma troca de `space_id` continuará falhando por desenho — o texto do motivo deve dizer isso, e o descarte explícito é a saída honesta, nunca um `complete()` silencioso. Critério de descarte automático: **nenhum** nesta proposta.

### 7.6 Alternativas comparadas

| Alternativa | Veredito |
|---|---|
| Bloquear para sempre (status quo) | Íntegro, mas uma única operação estruturalmente inválida trava o usuário inteiro até intervenção técnica — rejeitada como política final, mantida como comportamento até a quarentena existir |
| **Copiar → confirmar (proposta)** | Preserva recuperabilidade e destrava a fila; custo: schema local novo + UI mínima + janela de crash tratada por dedupe |
| Iterador "pulando" a transação | Impossível sem concluí-la (semântica do `complete()` no iterador, 7.9.1) |
| `disconnectAndClear`/reset do banco | Destrói **todas** as pendências e a réplica — rejeitada |
| `complete()` direto com log em console/memória | Descarte sem recuperação — **proibido** por esta decisão |

## 8. Fluxo atômico de ponta a ponta

Cliente = `processCrudTransaction` atual + futuro `MutationUploader`; servidor = endpoint do §7.1.

```
getNextCrudTransaction()
  -> snapshot profundo + validação de forma/op/identidade     [cliente]
  -> resolução de espaço (opData/previousValues/id de spaces) [cliente]
       indeterminado/múltiplo/inválido -> QUARENTENA (§7) ou erro estrutural
  -> derivação operation_id (componentes validados)
  -> envio autenticado {operationId, powersyncClientId, crudClientIds, entries, routingSpace}
SERVIDOR (uma transação PG):
  -> JWT? actor=sub; se inválido: 401 (cliente preserva)
  -> recalcula operation_id(sub, ...) e compara    [Alt. A]
       divergente -> rejeição permanente genérica (sem recibo) + dead-letter
  -> consulta recibo (actor, operation_id); NÃO devolve ainda
  -> locks (espaço -> cartão -> advisory, §3.6)     [espaço AUTORITATIVO das âncoras]
  -> membership vigente? tombstones (si + ancestrais)?
       não -> rejeição permanente GENÉRICA (sem recibo)
  -> validações: FKs compostas, imutabilidade de space_id, domínio
       falha -> rejeição permanente genérica (sem recibo)
  -> aplica mutações + card_activity + INSERT recibo   [serializa concorrência]
       conflito de PK -> rollback total desta tx -> devolve resultado anterior mínimo
  -> COMMIT -> resposta 2xx {accepted | permanent-rejection, operationId, code?}
CLIENTE (conforme §5):
  -> accepted/já-processada: complete()
  -> permanent-rejection: registra (onPermanentRejection) ; falhou -> NÃO completa (transitória)
                          registrou -> complete()
  -> transitória/autenticação/malformada: lança TransientUploadError (SDK retenta)
```

```mermaid
sequenceDiagram
    participant SDK as PowerSync (fila local)
    participant App as App (contrato 7.9.2)
    participant EP as Endpoint de upload
    participant PG as PostgreSQL
    SDK->>App: getNextCrudTransaction()
    App->>App: snapshot + validar forma/op/identidade
    App->>App: espaço único? (opData/previousValues/id)
    alt indeterminado/múltiplo/inválido
        App->>App: QUARENTENA: cópia localOnly -> verifica -> complete()
    else válido
        App->>App: deriveOperationId(componentes)
        App->>EP: POST {operationId, powersyncClientId, crudClientIds, entries}
        EP->>EP: valida JWT (actor=sub) + recalcula operation_id
        EP->>PG: BEGIN; recibo? locks; âncoras/espaço autoritativo; membership; tombstones; domínio
        EP->>PG: aplica + card_activity + INSERT recibo (mesma tx); COMMIT
        PG-->>EP: resultado / conflito de PK (rollback da perdedora)
        EP-->>App: 2xx accepted | permanent-rejection (genérica)
        alt accepted
            App->>SDK: complete()
        else permanent-rejection
            App->>App: onPermanentRejection(record)
            App->>SDK: complete()
        end
    end
```

## 9. Compatibilidade com a arquitetura existente

| Peça | Compatibilidade |
|---|---|
| `operationIdentity.ts` | Alt. A o consome sem mudança: servidor reproduz v1 com os mesmos vetores (7.9.2). Incompatibilidade apenas se o endpoint for PL/pgSQL puro (custo — §3.3) |
| `uploaderContract.ts` | `UploadTransactionRequest` já carrega `identity{userId,powersyncClientId,crudClientIds}` + `operationId` + `spaceId` de roteamento — a Alt. A usa exatamente esses campos (o servidor ignora o `userId` transmitido e usa `sub`). Linhas 5–7 da tabela §5 já estão implementadas no cliente como transitórias |
| SDK 2.7.2 | `getNextCrudTransaction` + `complete()` por transação [DOCUMENTADO]; erro lançado no uploader é retentado após `retryDelayMs` [DOCUMENTADO em `options.d.ts`]; **sem** API de skip/remoção seletiva [COMPROVADO por inspeção dos tipos] |
| OPFS (7.9.5) | Identidade/fila persistem entre instâncias, reload e reinício de navegador [COMPROVADO no Chrome]; quarentena `localOnly` viveria no mesmo arquivo. Coordenação multiabas interna: compartilhamento provado, mecanismo **inconclusivo** — o futuro uploader não deve pressupor exclusão mútua entre abas além do que o SDK oferecer |
| Roteamento (7.9.4) | Incorporado integralmente (§6); depende do schema local futuro com `trackPrevious` — **[PENDENTE]** de aprovação/execução |
| Especificação | Fluxo §7.1, recibos §2.15, tombstones §2.16 e matriz de desfechos cobrem todas as linhas de §5 sem contradição. Textos a formalizar em revisão futura (sem schema): imutabilidade de `labels.space_id` (7.9.4) e esta decisão como um todo |
| Revogação/atividade | Rejeição genérica + revalidação de membership preservam o modelo de revogação; atividade só na aplicação aceita, na mesma tx do recibo — timeout pós-commit não duplica (§4) |

Experimentos **[PENDENTE]** dependentes de código real: paridade de derivação servidor×cliente nos vetores; mecanismo de concorrência do recibo sob o endpoint real; janela de crash cópia→`complete()` da quarentena; comportamento do `MutationUploader` com o loop `getNextCrudTransaction` sob retries (em especial após `complete()` falhar localmente); roteamento de `profiles`.

## 10. Alternativas consideradas (síntese)

| Decisão | Alternativas | Escolha | Motivo nuclear |
|---|---|---|---|
| Identidade no servidor | A recalcular × B opaco | **A** [RECOMENDAÇÃO] | Vinculação verificável + auditoria; B reservada se endpoint for PL/pgSQL puro |
| Concorrência de recibos | PK como serialização × advisory lock prévio × SELECT+INSERT ingênuo | PK como serialização [RECOMENDAÇÃO de resultado; mecanismo a prototipar] | Exatamente-uma-aplicação sem depender de disciplina de leitura prévia |
| Resposta a permanente | 2xx+motivo+`complete()` × 4xx sem completar | 2xx [APROVADA §7.1] | 4xx/exceção bloquearia a FIFO para sempre |
| Quarentena | bloquear × copiar+confirmar × skip do iterador × reset | **Copiar+confirmar** [PROPOSTA] | Única que destrava preservando recuperação |

## 11. Decisões tomadas nesta tarefa

**Já aprovadas (herdadas, sem reabertura):** identidade composta e UUID v8 versionado; snapshot/validação locais e política de `complete()` do cliente; recorder obrigatório para rejeição permanente; roteamento `trackPrevious:['space_id']` e imutabilidade; recibos atômicos com retenção indefinida; rejeições genéricas sem recibo; tombstones separados.

**Propostas novas (aguardando aprovação):** (1) Alternativa A no servidor, com `sub` como componente `userId` da recalculação e divergência classificada como rejeição permanente genérica; (2) serialização de concorrência pela PK do recibo com rollback da perdedora; (3) quarentena local por cópia-em-tabela-`localOnly` + `complete()`, com as ações de §7.5; (4) mapeamento HTTP da §5.

## 12. Pendências e experimentos necessários

1. Escolha do runtime do endpoint (confirma custo da Alt. A) e protótipo de paridade de derivação nos vetores da 7.9.2.
2. Protótipo do caminho quente do recibo sob concorrência real (duas sessões, mesmo `operation_id`, timeout pós-commit) no formato do endpoint futuro.
3. Aprovação e desenho do schema local com `trackPrevious` (7.9.4) **e** tabela de quarentena; experimento da janela cópia→`complete()` com crash simulado.
4. Decisão sobre escrita de `profiles` (roteamento/escopo-por-ator) — bloqueia fechar o roteamento para 100% das tabelas.
5. Classificação fila × RPC para `space_members`/`space_settings`; política futura de purga de recibos (prova de quitação).
6. Coordenação multiabas do SDK além do compartilhamento observado (7.9.5 inconclusivo) antes de afirmar exclusão mútua entre abas no uploader.
7. Revisão textual da especificação incorporando 7.9.4/7.9.6 (documental; sem schema).

## 13. Consequências para as tarefas seguintes

Ordem sugerida de implementação (cada passo com sua aprovação própria): (a) protótipos de servidor — derivação/paridade e recibo concorrente; (b) schema local futuro (`trackPrevious` + quarentena) — **mudança de schema, aprovação prévia**; (c) `MutationUploader` ligando `processCrudTransaction` ao loop do SDK respeitando lançar-vs-completar (§5/§8); (d) endpoint real com o fluxo §8 e a matriz §5; (e) UI mínima de quarentena/rejeições. Nenhum desses passos foi executado aqui.

## 14. Arquivos e confirmações

**Criado:** apenas este documento. **Alterados:** nenhum (código, schemas, especificação, POC e relatórios anteriores intactos). Verificação documental executada: consistência com 7.9.1–7.9.5 e com a especificação (§§2.15, 2.16, 7, 7.1), referências conferidas nos tipos instalados do SDK, e distinção [APROVADA]/[COMPROVADO]/[DOCUMENTADO]/[RECOMENDAÇÃO]/[PROPOSTA]/[PENDENTE] aplicada em cada seção. Nenhum código foi alterado (suíte não reexecutada por isso, conforme a tarefa). Nenhum commit; nenhum serviço externo acessado; o projeto Supabase `Nós` não foi acessado.
