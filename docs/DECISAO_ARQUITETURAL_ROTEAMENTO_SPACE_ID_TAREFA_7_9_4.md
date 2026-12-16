# Decisão arquitetural — roteamento por espaço do futuro uploader (Tarefa 7.9.4)

**Projeto:** Mural Compartilhado
**Data:** 14/12/2026
**Natureza:** análise e decisão. Nenhum uploader foi implementado; nenhum schema, migration ou backend foi alterado.
**Fontes:** `AGENTS.md`; `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` (contrato v1.1.0); relatórios das tarefas 7.9.1, 7.9.2, revisão corretiva da 7.9.2 e 7.9.3; `src/sync/uploaderContract.ts`, `src/sync/schema.ts` e `src/powersync-revocation-poc/` (estado lido nesta tarefa).

## Decisão (resumo)

- **Decisão A — origem do `space_id` para roteamento no cliente: Alternativa A (`trackPrevious` apenas de `space_id`)**, nas tabelas sincronizadas enfileiradas que possuem a coluna, **sem** `onlyWhenChanged` e sem rastrear outras colunas. A Alternativa B (lookup local no momento do processamento) é **rejeitada** como mecanismo de roteamento.
- **Decisão B — `space_id` é imutável em todas as tabelas sincronizadas que o possuem.** Alteração direta é inválida; o servidor rejeita permanentemente; não existe transferência implícita entre espaços.
- **Decisão C — metadados do SDK fora do contrato por enquanto:** `metadata` e o `transactionId` por entrada continuam descartados pelo snapshot enquanto `trackMetadata` estiver desligado.
- **Decisão D — o `space_id` do cliente serve apenas para agrupar/rotear; a autoridade é sempre do servidor**, que resolve o espaço a partir das âncoras no banco (§7.1 da especificação), nunca do valor declarado.

## 1. Problema

O contrato da 7.9.2 exige que toda transação CRUD pertença a **um único espaço** antes de qualquer confirmação, porque `complete()` descarta a transação inteira. Para agrupar/rotear, o cliente precisa determinar o `space_id` de cada entrada — sobretudo em `PATCH` e `DELETE`, onde o SDK nem sempre o fornece. A 7.9.3 mediu o comportamento real (SDK 2.7.2):

- `PUT`: `space_id` presente em `opData` (coluna não nula; `NULL`s são omitidos).
- `PATCH`/`DELETE` **sem** `trackPrevious`: nenhuma das duas fontes traz `space_id` (salvo se o próprio `space_id` foi a coluna alterada) — o resolver padrão declara indeterminado e o processador não confirma.
- `PATCH`/`DELETE` **com** `trackPrevious: {columns: [...]}`: `previousValues` traz os valores anteriores de **todas** as colunas rastreadas em toda entrada, alteradas ou não.
- O schema real atual (`src/sync/schema.ts`, 3 tabelas da POC) não declara `trackPrevious` em nenhuma tabela; a POC de revogação precisou dele justamente para identificar `PATCH`/`DELETE` por espaço.

## 2. Evidências das tarefas anteriores

- **7.9.1:** `complete()` remove a transação inteira; uma transação deve conter um único espaço; a POC de revogação demonstrou o bloqueio seguro de transações mistas.
- **7.9.2 + revisão corretiva:** contrato com resolver de espaço injetável, rejeição de transação multi-espaço/indeterminada antes do handler, snapshot profundo das entradas e rejeição permanente só confirmável após registro explícito.
- **7.9.3 (13 cenários reais):** formato de `PUT`/`PATCH`/`DELETE` com e sem rastreamento conforme a tabela da §1; snapshot aceitou todas as entradas reais; `metadata` sempre `undefined` (propriedade presente, `trackMetadata` desligado); mudança do próprio `space_id` gera, com track, `opData` (novo) × `previousValues` (antigo) divergentes.

## 3. Decisão A — alternativas comparadas

### Alternativa A — `trackPrevious` de `space_id`

Declarar, no schema local futuro, `trackPrevious: { columns: ['space_id'] }` nas tabelas sincronizadas enfileiradas que possuem a coluna:

| Tabela | Coluna `space_id` | Roteamento via trackPrevious |
|---|---|---|
| `cards` | Direta (§2.6) | ✅ PATCH/DELETE trazem `previousValues.space_id` |
| `card_list_items`, `card_links`, `card_events`, `comments`, `card_labels` | Direta, repetida por desenho (§§2.7–2.12, FKs compostas) | ✅ idem, sem junção nem consulta ao ancestral |
| `labels` | Direta (§2.10) | ✅ idem |
| `user_activity_state` | Direta (§2.14) | ✅ idem |
| `space_members`, `space_settings` | Direta / PK (§§2.3–2.4) | ✅ se enfileiradas (ver pendências: parte dessas escritas é RPC online, §7) |
| `spaces` | Não existe — o espaço **é** o `id` | Mecanismo próprio já no resolver padrão (`entry.id`); criação é RPC online |
| `profiles` | Não existe | ❌ sem coluna — pendência (§9) |
| `card_activity` | Existe, mas gerada **no servidor** | N/A — nunca entra na fila do cliente |

Vantagens: o valor é capturado pelo SDK **no momento da escrita** e persiste serializado na própria fila (`ps_crud`), sobrevivendo a exclusões locais posteriores, ao processamento tardio e a remoções por checkpoint/revogação; vale igualmente para entradas agrupadas e para entidades cujo ancestral também foi removido; nenhuma consulta, nenhuma lógica por tabela além da configuração; o resolver padrão atual já lê esse campo — **zero mudança no contrato**.

Custos: cada `PATCH`/`DELETE` carrega `previousValues.space_id` (um UUID) mesmo sem mudança de espaço — custo desprezível e proporcional ao payload. Por isso o conjunto mínimo recomendado é **só `space_id`**: rastrear `[space_id]` e nunca a tabela inteira (`trackPrevious: true`) nem colunas extras — o roteamento não precisa de nenhum outro valor anterior, e memorializar conteúdo anterior desnecessário na fila contraria a minimização.

⚠️ **Não usar `onlyWhenChanged`:** a opção existe na 2.7.2, mas faria o oposto do necessário — num `PATCH` comum (espaço inalterado) o `space_id` seria **omitido** justamente quando o roteamento precisa dele. A evidência da 7.9.3 (caso 6: `previousValues` completo mesmo sem mudança nas rastreadas) é exatamente o comportamento desejado.

### Alternativa B — lookup local na réplica

Consultar o SQLite local no processamento para obter o espaço da entidade (ou do ancestral). Falha precisamente nos casos que motivam a decisão:

- **`DELETE`:** a linha já foi removida localmente no instante da escrita — a consulta chega tarde por construção. `PATCH` seguido de exclusão local antes do upload reproduz o mesmo problema para a entrada anterior.
- **Transações agrupadas e dependências:** a consulta vê o estado local **final** (incluindo escritas posteriores e o resultado da própria transação), não o estado no momento de cada entrada; inserir-e-excluir a mesma entidade na mesma transação some do mapa antes do processamento.
- **Entidades filhas e ancestrais:** exigiria uma cadeia de lookup por tabela (comentário→cartão, vínculo→cartão e etiqueta, etc.); se o ancestral foi excluído ou removido por checkpoint de revogação antes do upload, a cadeia quebra — e o caso revogado é justamente o que o upload precisa classificar com segurança.
- **Consistência temporal:** a réplica em tempo de processamento pode estar à frente (edições/exclusões locais ainda não enviadas) ou atrás (remoções por download) em relação ao momento em que a entrada foi enfileirada. O roteamento deixaria de ser uma função da entrada e passaria a depender do acaso do agendamento.

A alternativa B só funcionaria se o valor fosse capturado no momento da escrita — que é exatamente o `trackPrevious`. Como mecanismo de roteamento, fica **rejeitada** (um resolver por lookup continua disponível no contrato para outros usos futuros que tolerem essa semântica, mas não para rotear o upload).

### Recomendação

**Alternativa A, mínima:** `trackPrevious: { columns: ['space_id'] }` (sem `onlyWhenChanged`) nas tabelas enfileiradas com a coluna; `spaces` pelo `id` (já tratado); `profiles` fora do roteamento por espaço até decisão própria (§9). Justificativa: é o único mecanismo cuja evidência (7.9.3) mostra disponibilidade durável do `space_id` em `PUT`, `PATCH` e `DELETE`, com custo mínimo e sem alterar o contrato já testado.

## 4. Decisão B — imutabilidade de `space_id`

A especificação já a define, com abrangências distintas — esta decisão apenas a **uniformiza**:

- **Explícita:** `cards.space_id` "imutável" (§2.6); `space_members` (`space_id`/`user_id`/`joined_at` imutáveis, §2.3); `user_activity_state.space_id` "imutável e preenchido a partir da atividade pelo servidor, nunca como afirmação livre do cliente" (§2.14).
- **Estrutural (PK/FK composta):** `space_settings` (PK); `card_list_items`, `card_links`, `card_events`, `comments`, `card_labels`, `card_activity` — a FK composta `(…, space_id) → pai(id, space_id)` torna um `space_id` divergente do ancestral declarativamente impossível no banco (§§2.7–2.13); `comments` não admite UPDATE algum (§2.12); `card_labels` não tem UPDATE — mudar associação é remover + criar (§2.11).
- **Decisão desta tarefa (estende a regra):** `labels.space_id` também é tratado como imutável no upload — a especificação não usa a palavra "imutável" ali, mas mover uma etiqueta entre espaços quebraria os vínculos (`card_labels` referencia `(label_id, space_id)`) e a autorização por espaço; a regra uniforme é a única coerente. Formalizar o texto na especificação fica como pendência de revisão documental (§9), sem impacto de schema.

**Regra:** alteração direta de `space_id` (qualquer `PATCH` que inclua a coluna com valor diverso do armazenado, ou `PUT` de filha cujo `space_id` divirja do ancestral) é **inválida**. Não é transferência implícita: nenhuma cascata de filhos, atividades ou autorização é reinterpretada. Mover entidades entre espaços, se um dia existir, será uma operação de domínio dedicada, com contrato, locks e efeitos próprios — fora deste escopo.

Coerência: a imutabilidade sustenta as FKs compostas (o par `(id, space_id)` referenciado pelas filhas não muda), a autorização (membership avaliada sobre um espaço estável), a ancestralidade (§3.6/§7.1: locks espaço→cartão) e as Sync Streams filtradas por `space_id` (§8); uma troca de espaço quebraria as quatro ao mesmo tempo.

## 5. Comportamento para operações inválidas

Duas camadas, sem confundi-las:

1. **Detecção no cliente (pré-envio):** com a Alternativa A, um `PATCH` que muda `space_id` chega ao resolver com `opData` (novo) × `previousValues` (antigo) divergentes → indeterminado por conflito → o processador **não** chama o handler nem `complete()` (fila preservada, comportamento atual já testado na 7.9.3/caso 11). Sem track numa tabela qualquer, um `PATCH` do `space_id` seria roteado pelo espaço novo (caso 10) — é exatamente por isso que a Alternativa A é pré-requisito: sem ela, o cliente não detecta a tentativa/movimentação.
2. **Rejeição no servidor (autoritativa):** divergência detectada no servidor segue o desfecho de rejeição permanente do §7.1 — resposta genérica indistinguível, **sem recibo** e sem atividade; no cliente, registro via `onPermanentRejection` e então `complete()` (revisão corretiva da 7.9.2), evitando bloqueio eterno da fila FIFO. O que foi bloqueado no cliente por indeterminação estrutural permanece bloqueado até política futura de quarentena (§9) — não é descartado silenciosamente.

## 6. Decisão D — validação autoritativa no servidor

Fluxo sobre o §7.1 da especificação, sem alterá-lo:

1. **Identidade:** JWT validado (assinatura/issuer/expiração/audience); `actor = sub`. Falha = erro de autenticação, não de domínio.
2. **Recibo:** consulta interna `(actor, operation_id)` sem devolver conteúdo antes da autorização.
3. **Espaço autoritativo por âncoras:** para cada entidade, o servidor lê a linha vigente no banco (sob os locks da §3.6) e dela obtém o `space_id` armazenado; para filhas, confere a âncora do pai (ex.: o cartão de `(card_id, space_id)`); `DELETE` resolve o espaço da própria linha atingida. Membership **vigente** do ator nesse espaço é revalidada a cada operação.
4. **Imutabilidade:** se o payload declarar `space_id` (criação, ou `PATCH` que o inclua), ele deve ser **igual** ao autoritativo/ancestral; divergente ⇒ rejeição permanente (§5). Valor igual em PATCH é tratado como não-violação defensiva (pelo SDK, coluna inalterada nem aparece no `PATCH`).
5. Tombstones, validações de domínio e aplicação com recibo na mesma transação, conforme §7.1 passos 5–7.

Distinção explícita:

| | `space_id` de roteamento (cliente) | `space_id` autoritativo (servidor) |
|---|---|---|
| Origem | `opData` (`PUT`/PATCH alterado) ou `previousValues` (`trackPrevious`) | Linha/âncora no PostgreSQL, sob lock |
| Uso | Agrupar a transação num único espaço, rejeitar cedo o indeterminado | Autorizar, aplicar, gerar atividade/recibo |
| Confiança | **Nenhuma** — declaração do cliente | Total — derivado do banco após revalidação |

## 7. Decisão C — metadados do SDK

O snapshot reconstrói cada entrada apenas com os campos de `CrudEntryInput`; `metadata` e o `transactionId` **por entrada** são descartados porque:

- `metadata` só é populado com `trackMetadata: true` e uma coluna `_metadata` escrita na operação (documentação da 2.7.2). Nenhum schema do projeto o habilita (verificado: `src/sync/schema.ts` e o schema da POC não o declaram; busca por `trackMetadata` no código-fonte só encontra comentários). Na 7.9.3 ele foi `undefined` em todas as entradas reais.
- O `transactionId` por entrada é redundante: o `transactionId` **da transação** já é repassado ao handler como metadado, e a 7.9.1 proibiu usá-lo como identidade; a correlação por entrada é coberta por `clientId` dentro da transação.
- Nenhuma regra atual (roteamento, agrupamento, idempotência por transação) consome esses campos.

**Decisão:** dispensáveis enquanto `trackMetadata` permanecer desligado — **não** estender o contrato. **Condição de revisitação:** ligar `trackMetadata` em qualquer tabela, ou surgir necessidade demonstrada de correlação/consumo por entrada; nesse caso, a extensão de `CrudEntryInput` + snapshot deve vir no mesmo passo, com testes.

## 8. Consequências para a futura implementação

1. O schema local PowerSync futuro declara `space_id` nas tabelas sincronizadas (já previsto no contrato) e `trackPrevious: { columns: ['space_id'] }` nas enfileiradas com a coluna — configuração **somente do cliente**, sem migration remota.
2. Nenhuma mudança é necessária em `uploaderContract.ts` para a Alternativa A: o resolver padrão já consome `opData`/`previousValues`.
3. A camada de escrita do aplicativo deve proibir `UPDATE` de `space_id` localmente (defesa em profundidade; o servidor continua autoritativo).
4. O endpoint futuro implementa a §6 (âncoras, imutabilidade, rejeição genérica sem recibo) e o cliente registra rejeições permanentes pelo gancho já existente.
5. Testes de integração do uploader real devem incluir: PATCH/DELETE comuns, tentativa de troca de `space_id` (com e sem track), e conferência de que o roteamento usa o valor rastreado.

## 9. Pendências que permanecem abertas

- **`profiles`:** sem coluna `space_id`, escritas de perfil não têm roteamento por espaço. Decidir futuramente: operação online, ou exceção de escopo-por-ator (`id = actor`) fora da regra de espaço único — não decidido aqui.
- **Classificação de fila × RPC** para `space_members`/`space_settings` (criação/transferência já são RPC online, §7): define onde o trackPrevious é necessário na prática.
- **Texto da especificação:** formalizar a imutabilidade de `labels.space_id` (e citar esta decisão) numa futura revisão do contrato — documental, sem schema.
- **Recomputação do `operation_id` no servidor** (quem envia `powersyncClientId`/`crudClientIds`): pendência herdada da 7.9.2, inalterada.
- **Quarentena no cliente** para transações estruturalmente indeterminadas (bloqueiam a fila FIFO por desenho atual): política futura, não decidida aqui.
- Validação em navegador real/OPFS (reabertura do mesmo arquivo), herdada da 7.9.1.

## 10. Arquivos e confirmações

**Criado:** apenas este documento. **Alterados:** nenhum (código, schemas, especificação e relatórios anteriores intactos). Nenhum uploader/conexão foi implementado; nenhum serviço externo foi tocado; nenhum commit foi feito.

**Alteração futura de schema:** sim — a Alternativa A exige incluir `trackPrevious` (e as colunas `space_id`) no **schema local** do PowerSync quando as tabelas sincronizadas forem implementadas. Isso **não** é migration remota, mas é uma mudança de schema do cliente e, como tal, **depende de aprovação prévia** antes de ser executada (regras do projeto para mudanças de arquitetura/schema); esta decisão a recomenda e a justifica, sem executá-la.
