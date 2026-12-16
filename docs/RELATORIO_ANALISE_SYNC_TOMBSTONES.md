# Análise técnica — proteção contra ressurreição (`sync_tombstones`)

**Natureza:** análise e proposta de desenho para decisão posterior. Nada foi
implementado, executado em banco real ou enviado a qualquer serviço.
**Base:** especificação técnica v1.0.2, `AGENTS.md`, contexto mestre e status
(lidos integralmente), relatório da Tarefa 7.2 e documentação oficial citada
na Seção 8. Divergências encontradas estão na Seção 10 — nenhuma foi resolvida
silenciosamente por este relatório.

## 1. O problema: dois mecanismos, dois problemas

`mutation_receipts` (aprovada na v1.0.2) deduplica **operações**: a mesma
operação lógica (mesmo `actor_id` + `operation_id`), reenviada após timeout
ou reconexão, encontra o recibo na mesma transação e não reaplica efeitos
nem duplica atividades. Isso cobre uma classe inteira de ressurreição
acidental — o *reenvio da mesma operação de criação depois que o registro
foi excluído*.

O que ela **não** cobre: uma operação **distinta** (outro `operation_id`),
gerada offline por um dispositivo que ainda não viu a exclusão, tentando
criar/atualizar um registro já excluído definitivamente. Exemplos que
`mutation_receipts` não resolve:

- dispositivo offline cria o cartão `X` às 10h (operação B); às 10h05 outro
  participante exclui definitivamente `X` (que existia de uma criação
  anterior com o mesmo id vindo de outro dispositivo?) — na prática, o
  cenário central é: o cartão **existiu**, foi excluído, e um dispositivo
  atrasado ainda tem na fila operações de **edição/comentário/itens sobre
  ele** geradas antes de ver a exclusão, processadas depois dela;
- o autor exclui o próprio comentário no dispositivo 1; o dispositivo 2,
  offline, sincroniza depois uma operação de criação *independente* (outra
  operação, ex.: recriação local a partir de estado anterior) com o mesmo
  `comment_id`;
- a etiqueta é excluída; um dispositivo atrasado reenvia uma operação
  distinta recriando a etiqueta com o mesmo id, ou editando seus dados.

A defesa contra isso exige uma marca durável **por entidade excluída**,
consultada pelo endpoint em toda operação — um *tombstone*. Sem ela, a
unicidade de PK não ajuda: após o `DELETE` físico, o id volta a ficar livre.

## 2. Cenários de ressurreição e responsável pela defesa

| # | Cenário | `mutation_receipts` basta? | Defesa necessária |
|---|---|---|---|
| 1 | Exclusão individual de cartão (manual definitiva) | Só se a criação tardia for **a mesma operação** já processada | Tombstone do cartão para criações/edições distintas e ops-filhas tardias |
| 2 | Esvaziamento da Lixeira (exclusão em massa) | Não (operações novas de outros dispositivos) | Tombstone por cartão excluído (registrados na operação em massa) |
| 3 | Limpeza automática por expiração (30d padrão) | Não | Idem — o job de limpeza grava os tombstones na mesma transação |
| 4 | Cartão excluído com filhos (itens, link/evento, comentários, vínculos, atividades) | Não | Tombstone do cartão + checagem de ancestralidade no upload bloqueia ops sobre filhos; tombstones próprios só onde o filho pode morrer com o pai vivo (itens/comentários isolados) |
| 5 | Exclusão de etiqueta e suas associações | Não para recriação da etiqueta | Tombstone da etiqueta; associações tardias morrem por ela (label não existe) ou pelo tombstone do cartão |
| 6 | Exclusão de espaço | Não | Tombstone do espaço (âncora) — ver Seção 3; membership já sumiu, mas a marca dá rejeição explícita e cobre caminhos não-upload |
| 7 | Remoção de participante | Não se aplica | **Não é tombstone:** é revalidação de membership no momento do processamento da op; ops do removido são rejeitadas por autorização |
| 8 | Exclusão de comentário pelo autor | Não (recriação por outra operação/dispositivo do autor) | Tombstone do comentário |
| 9 | Dispositivo offline por período prolongado | Não | Tombstones retidos sem prazo presumido (Seção 5) — qualquer retenção fixa reabre a janela |
| 10 | Reenvio após timeout/reconexão (**mesma** operação) | **Sim** — recibo devolve o resultado anterior, sem reaplicar nem ressuscitar | Nenhuma (recibos) |
| 11 | Edição offline atrasada sobre cartão já na lixeira/excluído | Não | Transição validada + tombstone (edição nunca restaura implicitamente) |

Leitura: recibos eliminam a classe “mesma operação”; tombstones são a única
defesa contra “operação distinta sobre entidade morta”. Nenhum dos dois
substitui o outro.

## 3. Escopo por entidade (14 tabelas + `mutation_receipts`)

Critério: tombstone próprio só onde (i) registros nascem de operações de
upload com id do cliente (recriáveis com o mesmo id) **e** (ii) podem ser
excluídos definitivamente enquanto outros dispositivos ainda têm operações
pendentes sobre eles. Ancestralidade cobre o resto quando a checagem no
upload consulta também os tombstones dos pais.

| Tabela | Criável/modificável offline via upload? | Exclusão definitiva? | Tombstone próprio? |
|---|---|---|---|
| `profiles` | Não (fluxo de conta/backend) | Só por procedimento de conta **[PENDENTE]** | **Não** — FKs `RESTRICT` já impedem apagar perfil referenciado; procedimento é separado |
| `spaces` | Criação só online (RPC); edição de nome/fuso não é fila offline típica | Sim (operação dedicada do criador) | **Sim (âncora)** — ver justificativa abaixo |
| `space_members` | Não (só RPCs online) | Revogação/saída (não é “exclusão definitiva de recurso”) | **Não** — a defesa é revalidar membership a cada op |
| `space_settings` | Atualização por membros | Só com o espaço | **Não** — coberto pelo tombstone do espaço |
| `space_invites` | Não (backend-only) | Expira/revoga; some com o espaço | **Não** — aceite tardio falha por espaço inexistente/status |
| `cards` | **Sim** (criar/editar offline, id do cliente) | **Sim** (manual, massa, expiração) | **Sim — núcleo da proteção** |
| `card_list_items` | **Sim** (criar/editar/reordenar) | Sim (item isolado ou via cartão) | **Sim** — item pode morrer com o cartão vivo |
| `card_links` | Só junto do cartão (PK=`card_id`) | Via cartão ou troca de tipo | **Não** — coberto pelo tombstone do cartão + guarda de tipo |
| `card_events` | Idem | Idem | **Não** — idem |
| `labels` | **Sim** (criar/editar offline) | **Sim** (corrente) | **Sim** |
| `card_labels` | Sim (associação via fila) | Associação removida; some com cartão/etiqueta | **Não** — ver nota abaixo |
| `comments` | **Sim** (criar offline) | **Sim** (autor exclui; cartão exclui) | **Sim** |
| `card_activity` | Não (só servidor) | Cascata de cartão/comentário | **Não** — nunca nasce de op do cliente; op tardia que a geraria é barrada nos ancestrais |
| `user_activity_state` | Marcações (seen) via fila do próprio usuário | Só cascata | **Não** — op tardia sobre atividade morta falha na FK composta/atividade inexistente |
| `mutation_receipts` | Servidor apenas | Purga por política própria | **Não** — é o próprio mecanismo de retenção (Seção 5 não se aplica a ela) |

Notas de escopo:

- **`spaces` (âncora):** funcionalmente, ops tardias num espaço excluído já
  falham por membership inexistente. O tombstone do espaço é recomendado
  mesmo assim porque (a) é a âncora de escopo da checagem de ancestralidade
  (uma consulta, sem JOIN), (b) dá rejeição explícita e uniforme
  (`ENTITY_DELETED`) em vez de falhas de FK/autorização dependentes da
  ordem das validações, e (c) protege caminhos futuros que não passem pela
  checagem de membership (ex.: jobs/importações). Custo: uma linha por
  espaço excluído — desprezível.
- **`card_labels` fica de fora deliberadamente:** remover e re-adicionar a
  mesma associação são intenções legítimas repetíveis; um tombstone do par
  (cartão, etiqueta) impediria um re-vínculo futuro intencional. Associação
  tardia sobre etiqueta/cartão mortos já é barrada pelos tombstones deles.
  O conflito remoção×re-adição concomitantes resolve-se pela ordem de
  processamento (LWW por operação), como nas demais associações.
- **Exclusão de espaço inteiro:** gravar **somente** o tombstone do espaço
  (não um por filho): a checagem de ancestralidade consulta o espaço em
  toda op, então filhos não precisam de marcas próprias nesse caso — e
  gravar milhares de linhas numa cascata é custo sem benefício.

## 4. Modelo proposto para `sync_tombstones`

Tabela privada, backend-only, **sem nenhuma FK** (uma FK para `spaces`
apagaria a marca justamente na exclusão do espaço; uma FK para o pai
impediria a própria exclusão). Integridade por construção transacional do
escritor (Seção 5), não por FK.

| Campo | Tipo PG | Nulo | Padrão | Papel |
|---|---|---|---|---|
| `entity_type` | `text` | NÃO | — | PK (1/2). CHECK nos tipos do escopo: `'spaces','cards','card_list_items','labels','comments'` |
| `entity_id` | `uuid` | NÃO | — | PK (2/2). Id do registro excluído (gerado pelo cliente ou servidor — uuid em ambos) |
| `space_id` | `uuid` | NÃO | — | Escopo da exclusão; para `spaces`, igual a `entity_id` por convenção (uniformiza o filtro por espaço). Sem FK |
| `deleted_at` | `timestamptz` | NÃO | `now()` | Servidor — instante da exclusão commitada |
| `deleted_by` | `uuid` | SIM | `NULL` | **Auditoria (opcional):** quem excluiu; nulo em limpeza automática/sistema. Sem FK (sobrevive à exclusão do usuário) |
| `operation_id` | `uuid` | SIM | `NULL` | **Auditoria (opcional):** correlação com a operação/recibo de exclusão, quando houver |

- **PK `(entity_type, entity_id)`**; índice secundário `(space_id, entity_type)`
  (auditoria/purga por espaço) e `(deleted_at)` (rotinas de retenção).
- **Indispensáveis:** os quatro primeiros. `deleted_by`/`operation_id` são
  úteis para diagnóstico, mas a proteção funciona sem eles — incluí-los é
  decisão (minimização de dados pessoais sugere omitir `deleted_by` ou
  aceitá-lo nulo para jobs; ver Seção 9).
- **Compatibilidade com UUIDs do cliente:** total — ids já são `uuid` em
  todas as entidades do escopo; o tombstone nunca precisa “devolver” o
  registro, só casar a tupla `(entity_type, entity_id)`.
- **Acesso:** nenhum grant para `anon`/`authenticated`/cliente; leitura e
  escrita só pelo papel do endpoint/servidor. Fora da publicação
  `powersync` (Seção 6) — não basta “não criar stream”: o serviço lê todo
  o WAL publicado, então a tabela não pode estar na publicação.
- **Purga:** única forma de DELETE — job de retenção (Seção 5), nunca cascata.

## 5. Comportamento transacional (upload e exclusão)

### 5.1 Fluxo do upload (toda operação, dentro de uma transação)

1. **Identidade:** validar o JWT do usuário (assinatura/JWKS, issuer,
   expiração, audience aceita — docs oficiais, Seção 8); `actor = sub`.
2. **Recibo:** consultar `mutation_receipts (actor, operation_id)`; se
   existir, devolver o resultado anterior sem reaplicar nada (mesma
   operação — classe já resolvida, inclusive pós-exclusão).
3. **Autorização atual:** revalidar membership em `space_members` **no
   instante do processamento** (não no da geração offline) — é o que barra
   o removido (cenário 7) e ops de espaços alheios.
4. **Bloqueios, em ordem global fixa** para evitar deadlock:
   (a) linha do espaço (`SELECT … FOR UPDATE` em `spaces`, se existir);
   (b) linha do cartão ancestral, se a op o referencia;
   (c) *advisory lock* transacional por entidade-alvo (§5.2).
5. **Tombstones:** consultar por `(entity_type, entity_id)` do alvo **e**
   dos ancestrais (`spaces`, `cards` quando a op é sobre filho). Qualquer
   marca ⇒ rejeição permanente `ENTITY_DELETED` (caminho 2xx da Seção 6),
   sem aplicar nada.
6. **Validações de domínio:** FKs/tipos/estado atuais (transição validada,
   guarda de tipo, conjunto exato em reordenação etc. — contrato v1.0.2).
7. **Aplicação + recibo + atividade** na mesma transação; commit; só
   então responder sucesso.

### 5.2 A corrida criação×exclusão e o papel do advisory lock

Consultar o tombstone (passo 5) e depois inserir **não basta**: entre a
consulta e o INSERT, uma exclusão concorrente pode commitar a marca e o
`DELETE`, e a criação atrasada ressuscita o registro. Fechamentos
possíveis:

- **Advisory lock transacional por entidade (recomendado):** criador/
  atualizador e removedor adquirem, **antes** de qualquer checagem,
  `pg_advisory_xact_lock(hash(entity_type, entity_id))`. Quem chega
  segundo espera o commit do primeiro: se foi a exclusão, ao adquirir o
  lock encontra o tombstone e rejeita; se foi a criação, o removedor
  então apaga normalmente o registro recém-criado (decisão do removedor,
  info completa). Some-se a ordem de locks da Seção 5.1 (espaço → cartão
  → advisory da entidade) em todos os caminhos para não criar ciclos.
- **Alternativa — `SERIALIZABLE`:** a consulta ao tombstone e a inserção
  conflitam com a inserção da marca; uma das transações aborta com erro
  de serialização, o endpoint retenta e na retentativa enxerga o
  tombstone. Correto, mas transfere complexidade de retry para todo o
  upload e pode abortar transações inocentes sob carga.
- **O que não funciona:** checagem simples sem lock (janela de corrida
  acima); confiar na PK (o id está livre após o DELETE); confiar só nos
  recibos (operação distinta, Seção 1).

Para **atualizações** sobre registro existente, o `FOR UPDATE` da linha
do pai/alvo já serializa com o removedor (que trava a mesma linha antes
de gravar a marca): quem espera acorda com a linha gone/marcada e rejeita.

### 5.3 Fluxo da exclusão definitiva (operação dedicada/backend)

1. Autorizar (criador no espaço; autor no comentário; job para expiração).
2. Adquirir os locks na mesma ordem global (espaço → cartão/pai → advisory
   da entidade).
3. **Inserir o tombstone primeiro**, depois o `DELETE` físico (cascata
   para filhos); se a op de exclusão veio da fila, inserir também o seu
   recibo — tudo na **mesma transação**: ou commita tudo (marca + sumiço
   + recibo) ou nada (rollback restaura; nenhum tombstone órfão sem
   exclusão, nenhuma exclusão sem marca).
4. Esvaziamento em massa e limpeza automática seguem o mesmo passo por
   cartão (a transação em lote pode gravar várias marcas).
5. Exclusão de espaço: uma marca (`spaces`) + DELETE do pai em cascata;
   nenhum tombstone por filho é gravado.

## 6. Compatibilidade com PowerSync e Supabase (docs oficiais)

Fontes consultadas (detalhes na Seção 8):

- **O upload é do backend, não do PowerSync** — uploads vão ao endpoint da
  aplicação, que “applies them to the source database” e controla
  validação/autorização. Logo, o endpoint (Edge Function/servidor com
  acesso ao mesmo Postgres) **pode consultar `sync_tombstones`** antes de
  aplicar cada mutação: nenhuma capacidade nova do PowerSync é necessária;
  é uma consulta comum na própria transação (Seção 5).
- **Rejeição permanente tem contrato oficial:** para erro de validação, o
  backend deve responder **2xx** (com o motivo) e o uploader chama
  `complete()`; a fila segue e o cliente faz rollback ao sincronizar.
  Lançar erro ou não chamar `complete()` **bloqueia a fila inteira** do
  dispositivo (FIFO) — o caminho de rejeição por tombstone **não pode**
  ser por exceção/5xx. Dead-letter queue no servidor é opcional para
  diagnóstico.
- **Aplicar antes de responder:** o endpoint deve gravar no banco fonte
  antes do 2xx/checkpoint de escrita — é o que torna recibo+tombstone+
  mutação atuais na resposta. (Experimentalmente, o protótipo da Tarefa 7.2
  já validou esse formato transacional em PostgreSQL puro.)
- **Nenhum mecanismo nativo anti-ressurreição foi identificado** na
  documentação oficial consultada (streams, upload, resolução de
  conflitos): o tema mais próximo é o tratamento de escritas rejeitadas
  acima. A proteção é responsabilidade da aplicação/backend — inferência
  fundamentada na ausência documentada, não uma afirmação de que o serviço
  “não tem” recurso algum não documentado.
- **Publicação:** o serviço lê **todo** o WAL da publicação `powersync`,
  mesmo de tabelas fora das streams (aviso oficial) — portanto
  `sync_tombstones` (e `mutation_receipts`, `space_invites`) ficam **fora
  da lista explícita da publicação**, não apenas sem stream. O papel de
  replicação não recebe `SELECT` nelas.
- **Streams como fronteira separada:** parâmetros `auth.*` vêm de claims
  assinados do JWT (oficial) — o que sustenta os filtros por usuário já
  desenhados, mas não substitui a checagem transacional de tombstones no
  upload, que roda no banco fonte sob RLS do papel do endpoint.
- **Supabase (oficial):** `service_role`/secret bypassa RLS e deve ficar
  só no servidor; grants são revogados explicitamente por padrão seguro.
  O endpoint pode assim ler/escrever as tabelas privadas com o papel de
  servidor, enquanto `anon`/`authenticated` não têm grant algum nelas —
  somar RLS habilitada sem policies como segunda camada é compatível.

**Precisa de teste real (não validado aqui):** comportamento do SDK web
2.7.2 diante do 2xx-com-motivo (rollback local e desbloqueio da fila),
ordem FIFO com ops mistas (criação válida após uma rejeitada por
tombstone), propagação async do motivo ao cliente e o tamanho/custo de
consultas extras por operação no endpoint real.

## 7. Retenção: recomendação explícita

| Alternativa | Segurança contra ressurreição | Complexidade/custo |
|---|---|---|
| **Indefinida (recomendada agora)** | Total: nenhuma janela | Linhas minúsculas (uuids+timestamp); volume = nº de exclusões definitivas; no perfil de uso pessoal, desprezível. Exige só monitoração de crescimento |
| Fixa (30/90 dias…) | **Insegura**: dispositivo offline além do prazo ressuscita ao reconectar — não existe hoje bound de offline máximo nem relógio confiável do cliente para medi-lo | Baixa, mas compra um bug tardio e silencioso |
| Confirmação por dispositivo | Segura **se** a confirmação for confiável | Exige registro de dispositivos/acks inexistente hoje; o serviço não expõe inventário de clientes por checkpoint nos docs consultados — seria feature nova |
| Baseada em checkpoints do PowerSync | Incerta: checkpoints são por-sessão/cliente no serviço, sem semântica documentada de “todos os clientes passaram da exclusão” | Depende de capacidade não documentada; validar antes de confiar |

**Recomendação: retenção indefinida** das marcas (com apenas
`(entity_type, entity_id, space_id, deleted_at)` e auditoria mínima),
revisitável **somente** quando existir mecanismo comprovado de que
nenhuma operação pré-exclusão pode mais chegar (ack por dispositivo ou
bound de offline imposto pelo produto×servidor). Purgar por idade —
inclusive 30/90 dias, por analogia à Lixeira — **não é seguro** com as
informações atuais e este relatório recomenda explicitamente não fazê-lo.
`mutation_receipts` tem política própria (também pendente na v1.0.2) e não
deve ser purgada “junto” por analogia: recibo e tombstone têm horizontes
distintos.

## 8. Fontes oficiais consultadas

- PowerSync — *Write Path Concepts / Handling Write/Validation Errors*:
  https://docs.powersync.com/handling-writes/handling-write-validation-errors
  (fila FIFO, retry vs. rejeitado 2xx+`complete()`, rollback no cliente,
  aplicar antes de responder, dead-letter opcional).
- PowerSync — *Client-Side Integration / Mutation Uploader*:
  https://docs.powersync.com/configuration/app-backend/client-side-integration
  (loop de upload, erro mantém a fila, uploads vão ao backend da aplicação).
- PowerSync — *Sync Streams / Parameters*:
  https://docs.powersync.com/sync/streams/parameters e
  https://docs.powersync.com/sync/streams/overview
  (`auth.user_id()` de claims assinados; definição das streams).
- PowerSync — *Source Database Setup (Postgres)*:
  https://docs.powersync.com/configuration/source-db/setup
  (publicação explícita recomendada; o serviço lê todo o WAL publicado).
- Supabase — *Row Level Security* e *Securing your API*:
  https://supabase.com/docs/guides/database/postgres/row-level-security e
  https://supabase.com/docs/guides/api/securing-your-api
  (`service_role` bypassa RLS e fica no servidor; grants explícitos).

## 9. Matriz de testes proposta

Ambientes: **U** = unidade do endpoint (mock/transação), **PG** = PostgreSQL
descartável local, **INT** = integração endpoint+PowerSync de teste,
**PWA** = navegador/dispositivo real. Nenhum exige o banco definitivo.

| # | Teste | Esperado | Ambiente |
|---|---|---|---|
| T1 | Excluir, reenviar a **mesma** operação de criação | Recibo responde `already-processed`; nada ressurge | PG |
| T2 | Excluir, criar com **operação diferente**, mesmo id | Rejeitado por tombstone (2xx `ENTITY_DELETED`), fila avança | PG + INT |
| T3 | Excluir cartão, chegar criação atrasada de item/comentário | Rejeitado pelo tombstone do cartão (ancestral) | PG |
| T4 | Excluir espaço, chegar op atrasada em cartão dele | Rejeitado (tombstone do espaço + membership) | PG |
| T5 | Concorrência: exclusão × atualização do mesmo cartão | Serializa no lock; perdedor rejeitado, sem deadlock/órfão | PG |
| T6 | Concorrência: exclusão × criação do mesmo id | Advisory lock serializa; quem chega depois da marca é rejeitado | PG |
| T7 | Reenvio após timeout pós-commit (mesma op) | Recibo devolve resultado; uma só atividade | PG + INT |
| T8 | Dispositivo offline prolongado (> qualquer janela arbitrária) | Tombstone retido ⇒ rejeição; documenta por que purga fixa falharia | PG + INT |
| T9 | Esvaziamento em massa + limpeza automática, com ops atrasadas | Marcas por cartão; todas as ops tardias rejeitadas | PG |
| T10 | Excluir comentário; recriação tardia com outro op id | Rejeitado pelo tombstone do comentário; sem atividade nova | PG |
| T11 | Usuário autenticado tenta ler `sync_tombstones` (Data API) | Sem grant/RLS: zero linhas ou erro de permissão | PG (com papéis) + INT |
| T12 | Réplica local após exclusões | Nenhum tombstone aparece no SQLite do cliente | INT/PWA |
| T13 | Fila mista: op rejeitada por tombstone seguida de op válida | Válida processa após o 2xx; rollback local só do rejeitado | INT/PWA |
| T14 | Exclusão aborta no meio (falha antes do commit) | Nem marca nem sumiço persistem (rollback integral) | PG |
| T15 | Duas exclusões concorrentes do mesmo registro | Uma marca só (PK); segunda é no-op/erro tratável, sem deadlock | PG |

## 10. Contradições e observações registradas (não resolvidas aqui)

1. `AGENTS.md` (§§12/22.3) afirma a **exigência** de mecanismo anti-ressurreição
   (“deve impedir…”, “exige tombstone ou equivalente”), enquanto a
   especificação trata a **tabela** como proposta pendente. Leitura
   compatível: o requisito está aprovado; só o mecanismo proposto não.
   Registrado para a decisão da Seção 11 não confundir os dois planos.
2. A POC implementada de exclusão de espaço usa marcação em transação
   (GUC definida pelo próprio DELETE do pai), mecanismo que a v1.0.1
   substituiu pela existência do pai para a proteção de membership. O
   desenho de tombstones deste relatório **não** depende de GUC alguma;
   a POC é histórica e não deve ser estendida como precedente aqui.
3. A especificação v1.0.2 mantém em aberto a retenção dos recibos enquanto
   este relatório recomenda retenção indefinida para **tombstones** —
   políticas deliberadamente separadas (Seção 7); nenhuma contradição, mas
   a purga de recibos não pode servir de modelo para a de tombstones.

## 11. Decisões que dependem de aprovação humana

1. **Escopo:** adotar os 5 tipos de tombstone próprio (`spaces`, `cards`,
   `card_list_items`, `labels`, `comments`) e a cobertura por ancestralidade
   para os demais — ou reduzir/ampliar (ex.: dispensar o de `spaces`)?
2. **Formato:** PK `(entity_type, entity_id)` + `space_id NOT NULL`
   (com `space_id = id` para espaços) e **nenhuma FK**?
3. **Auditoria:** incluir `deleted_by`/`operation_id` anuláveis ou manter
   só os quatro campos indispensáveis (minimização de dados)?
4. **Mecanismo de corrida:** advisory locks transacionais (recomendado)
   versus `SERIALIZABLE` com retry?
5. **Exclusão de espaço:** somente a marca do espaço (recomendado) ou
   também marcas por filho?
6. **Retenção:** indefinida até existir comprovação de quitação dos
   dispositivos (recomendado) — e qual evento futuro autoriza revisitar?
7. **Contrato de rejeição:** código de erro devolvido ao cliente para
   `ENTITY_DELETED` no corpo 2xx (já previsto na lista de erros estáveis
   da especificação) e eventual dead-letter para diagnóstico.

## 12. Recomendação

**Aprovar `sync_tombstones` com o desenho das Seções 3–5** — escopo de
cinco tipos, PK composta sem FKs, advisory locks com ordem global de
locks, atomicidade marca+exclusão+recibo, retenção indefinida até prova
de quitação, fora da publicação e das streams — **condicionada às decisões
1–7 da Seção 11** e à validação PWA/PowerSync real dos pontos da Seção 6
antes da migration definitiva. Rejeitar a proposta significaria aceitar
explicitamente a ressurreição por operações distintas em dispositivos
offline prolongados, cenário que nem a deduplicação por recibos nem as
FKs atuais fecham.
