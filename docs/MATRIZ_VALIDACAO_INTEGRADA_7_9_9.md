# Matriz de validação integrada do uploader — preparo (Tarefa 7.9.9, etapa controlada 1)

**Ambientes:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`), PowerSync `Mural-POC / Development`. Fora de escopo: projeto `Nós`, produção.
**Natureza desta etapa:** preparação somente — **nenhuma requisição que altere dados foi enviada**; nenhum usuário/espaço foi criado; nenhum SQL de escrita foi executado.

## 1. Contrato sob teste (conferido no código)

- **Endpoint:** `POST https://pkqhhrguvmvuszwkyakh.supabase.co/functions/v1/upload-crud` (implantada, ACTIVE v1, `verify_jwt=false` no gateway).
- **Headers:** `Authorization: Bearer <JWT do usuário>`, `apikey: <chave pública>`, `Content-Type: application/json`.
- **Corpo (Alternativa A):**
  ```json
  {
    "operationId": "<uuid v8 derivado no cliente>",
    "powersyncClientId": "cliente-<expansão de teste>",
    "crudClientIds": [101],
    "routingSpaceId": "<uuid do espaço de roteamento>",
    "entries": [{ "clientId": 101, "id": "<uuid do card>", "op": "PUT|PATCH|DELETE",
                  "table": "cards", "opData": {…}, "previousValues": {"space_id": "…"} }]
  }
  ```
- **Identidade:** o servidor deriva `actor` exclusivamente do `sub` do JWT (`auth.getUser`) e recalcula o `operation_id` com `(sub, powersyncClientId, crudClientIds)`; divergência ⇒ rejeição permanente genérica.
- **Respostas:** aceita/já-processada/permanente ⇒ **200** com `{status, operationId, alreadyProcessed?, code?}`; JWT inválido/ausente ⇒ **401**; erro interno ⇒ **500**.
- **RPC:** `public.upload_crud_transaction` (só `service_role`), inserção do recibo primeiro, PK `(actor_id, operation_id)`; rejeição permanente desfaz recibo+efeitos (sem recibo).

## 2. O que já existe (instrumentos reutilizáveis)

| Existente | Uso na execução |
|---|---|
| `operationIdentity.test.ts` (28) | Vetores e validações do cliente que a matriz HTTP deve repetir contra o servidor |
| `operationIdentityParity.test.ts` | Paridade cliente×`_shared` (os mesmos 5 vetores da RPC) |
| `uploaderContract.test.ts` (52) | Semântica de `complete()`/snapshot/espaço no cliente |
| `uploader.test.ts` — bloco `createUploadHandler` | Classificação HTTP esperada (200 accepted/already/permanent, 401, 500, malformada, divergente, rede) — a matriz confirma cada linha contra o endpoint real |
| `uploader.test.ts` — loop/quarentena/dependências | Comportamento esperado do app em cada desfecho |
| `tools/validation/upload-7_9_7/` (SQL PG local) | Equivalentes locais S1–S9 já executados; os SQLs de conferência da matriz reusam as mesmas consultas |
| Usuários de teste da POC (A/B) | Existem em `Mural-teste` (relatório da POC); credenciais ficam com o operador — ver §5. Nenhuma credencial está (ou deve ir) para o repositório |
| `supabase/tests/revocation_poc_security.sql` | Fixtures de usuários dentro de transação c/ rollback e JWT **simulado** — **não serve** para HTTP real (não produz JWTs); serve só como referência de isolamento |

## 3. Preparação necessária e isolamento dos dados

**Pré-condições (a cumprir na etapa de execução, com o operador):**

1. **Duas contas de teste autenticáveis** em `Mural-teste` (A e B da POC, se as senhas estiverem disponíveis ao operador; JWTs obtidos em tempo de execução via API de auth — nunca gravados em arquivo/log).
2. **Espaço de teste dedicado** `S_TEST`, criado por A via RPC existente `create_space('TESTE 7.9.9 — <data>')`; registrar o `space_id` retornado na folha de execução.
3. **Espaço privado de A** `S_PRIV` (só A membro), criado da mesma forma — usado no cenário de não-membro (B).
4. **Membro B em `S_TEST`** (cenários de dois usuários): inserção da linha em `space_members` pela política existente do criador (REST autenticado como A) ou pelo SQL Editor do operador.
5. **`powersyncClientId` fixo por ator** (ex.: `cliente-teste-a` / `cliente-teste-b`) e **faixas de `crudClientIds` únicas por cenário** (101+ sequenciais, sem reaproveitar o par ator+cliente+ids entre operações distintas — reaproveitar **só** no cenário de repetição/concorrência, onde é o objeto do teste).
6. IDs de cards gerados por cenário e registrados; títulos com prefixo `TESTE 7.9.9` (identificáveis para limpeza).

**Isolamento e limpeza (sem atingir dados legítimos):**
- Tudo acontece dentro de `S_TEST`/`S_PRIV` e cards com o prefixo acima; consultas de conferência filtram por esses `space_id`/ids.
- Recibos e tombstones **não** são apagados pela rotina (retenção indefinida por desenho); se o operador quiser limpar o projeto de teste ao final, isso é uma operação SQL separada, com autorização própria, restrita às linhas dos `operation_id`s registrados na folha de execução.
- O espaço de teste pode ser excluído ao final pela política existente do criador (cascata de cards/membros); tombstones/recibos remanescentes ficam como resíduo inofensivo e auditável do experimento. Nenhuma limpeza automática está prevista na matriz.

## 4. Matriz de cenários (ordem de execução)

Convenções: **A** = usuário membro/owner do espaço; **B** = segundo usuário; `S_TEST`, `S_PRIV` da §3; `OP(n)` = `operation_id` derivado pelo cliente com o ator correspondente, o `powersyncClientId` fixo dele e `crudClientIds` da faixa do cenário. "Cliente" = comportamento esperado quando a mesma operação trafega pelo loop do app (`processCrudTransaction`).

### T01 — JWT ausente
- **Prep:** nenhuma. **Requisição:** POST com `apikey`+JSON válido de PUT, **sem** `Authorization`.
- **HTTP:** `401 {"error":"unauthorized"}`.
- **DB:** sem alterações (`cards`, `mutation_receipts`, `card_activity`, `sync_tombstones`).
- **Cliente:** transitório — sem `complete()`, fila preservada.

### T02 — JWT inválido (2 subcasos: token adulterado; token expirado)
- **Prep:** JWT expirado gerado pelo operador (sessão expirada de conta de teste) ou assinatura adulterada.
- **Requisição:** idêntica a T01 com `Authorization: Bearer <inválido/expirado>`.
- **HTTP:** `401` (gateway/`auth.getUser`).
- **DB:** inalterado. **Cliente:** transitório, sem `complete()`.

### T03 — PUT válido
- **Prep:** ids `[101]`, card `C1` novo. **Requisição (A):** PUT `{space_id:S_TEST, type:'text', title:'TESTE 7.9.9 cartão 1', body:'fixture'}`.
- **HTTP:** `200 {status:'accepted', alreadyProcessed:false}`.
- **DB:** `cards[C1]` criado com `created_by=A`; **1** recibo `(A, OP(101), 'applied')`; **1** atividade `created`; tombstones inalterados.
- **Cliente:** `complete()`; fila avança.

### T04 — Repetição idêntica (idempotência sequencial)
- **Prep:** repetir **byte a byte** a requisição de T03 (mesmo `operationId`/payload), ainda antes do PATCH.
- **HTTP:** `200 {status:'accepted', alreadyProcessed:true, result:'applied'}`.
- **DB:** contadores inalterados (1 card, 1 recibo, 1 atividade).
- **Cliente:** `complete()` (já-processada é definitiva).

### T05 — PATCH válido
- **Prep:** ids `[102]`, C1 existente. **Requisição (A):** PATCH `{title:'TESTE 7.9.9 cartão 1 editado'}`, `previousValues:{space_id:S_TEST}`, `routingSpaceId:S_TEST`.
- **HTTP:** `200 accepted`. **DB:** título atualizado; +1 recibo; **1** atividade `updated` (total created=1/updated=1).
- **Cliente:** `complete()`.

### T06 — Divergência de `operationId`
- **Prep:** ids `[103]`, card `C2` novo; `operationId` = UUID v8 arbitrário.
- **Requisição (A):** PUT válido em tudo, exceto o id divergente.
- **HTTP:** `200 {status:'permanent-rejection', code:'rejected'}` (genérico).
- **DB:** C2 **não** criado; **sem** recibo para esse id; sem atividade.
- **Cliente:** recorder persiste o conteúdo → `complete()`; status local `permanent-rejection` (não sucesso).

### T07 — Não membro do espaço
- **Prep:** B **não** é membro de `S_PRIV`; ids `[201]` do B. **[2 usuários]**
- **Requisição (B):** PUT em `S_PRIV` com derivação correta para B.
- **HTTP:** `200 permanent-rejection/rejected` (indistinguível de outras rejeições).
- **DB:** nenhum card/recibo/atividade para essa operação.
- **Cliente (como B):** recorder + `complete()`.

### T08 — Tentativa de alterar `space_id`
- **Prep:** C1 existe em `S_TEST`; ids `[104]`. **Requisição (A):** PATCH `{space_id:S_PRIV, title:'movido'}` com `previousValues:{space_id:S_TEST}`.
- **HTTP:** `200 permanent-rejection/rejected`.
- **DB:** C1 continua em `S_TEST` com título anterior; sem recibo/atividade novos.
- **Cliente:** pelo app real, nem chega ao servidor (conflito opData×previousValues → quarentena); via HTTP direto, permanente registrada + `complete()`.

### T09 — DELETE válido
- **Prep:** ids `[105]`, C1 existente. **Requisição (A):** DELETE (sem `opData`), `previousValues:{space_id:S_TEST}`.
- **HTTP:** `200 accepted`. **DB:** C1 removido; **tombstone** `(cards, C1, S_TEST)` criado; atividades de C1 removidas em cascata; +1 recibo (o da operação de exclusão).
- **Cliente:** `complete()`.

### T10 — Ressurreição de tombstonado
- **Prep:** ids `[106]`, mesmo `id` de C1. **Requisição (A):** PUT completo em `S_TEST`.
- **HTTP:** `200 permanent-rejection/rejected`. **DB:** C1 continua ausente; tombstone intacto; sem recibo/atividade novos.
- **Cliente:** recorder + `complete()`.

### T11 — Concorrência: mesma operação, duas requisições simultâneas
- **Prep:** ids `[107]`, card `C3` novo; dois POSTs **idênticos** disparados em paralelo (scripts/shell com `&`).
- **HTTP:** ambos `200 accepted`; exatamente um `alreadyProcessed:false`, o outro `true` (ordem não importa).
- **DB:** 1 card, **1** recibo, **1** atividade `created`.
- **Cliente:** ambos os envios convergem; `complete()` idempotente na prática.

### T12 — Duas operações diferentes sobre o mesmo registro
- **Prep:** card `C4` novo; OP-A `[108]` PUT, OP-B `[109]` PATCH sequenciais (A).
- **HTTP:** ambos `200 accepted` (nenhum `alreadyProcessed`).
- **DB:** título final = o do PATCH; **2** recibos; atividades `created`+`updated` = 2.
- **Cliente:** dois `complete()`s independentes, fila drena nas duas.

## 5. Recursos humanos/dados por cenário

| Cenário | 2 usuários? | Dados prévios |
|---|---|---|
| T01/T02 | Não | Nenhum (JWT de teste p/ T02) |
| T03 | Não (A) | `S_TEST` criado por A |
| T04 | Não | Resultado de T03 |
| T05 | Não (A membro basta; variante opcional com B membro) | C1 de T03 |
| T06 | Não | Nenhum (card novo apenas na requisição) |
| T07 | **Sim (B não membro)** | `S_PRIV` só de A; JWT de B |
| T08 | Não | C1 de T03/T05 |
| T09/T10 | Não | C1 + tombstone criado em T09 |
| T11/T12 | Não | Nenhum (cards novos) |

## 6. Condições necessárias para executar com segurança (checklist)

1. JWTs de A e B obtidos em tempo de execução pelo operador (contas de teste do projeto `Mural-teste`); nenhum JWT/senha em arquivos do repositório nem nos logs — a folha de execução registra apenas `operation_id`s e resultados.
2. `S_TEST`/`S_PRIV` criados e registrados; B membro apenas de `S_TEST` (se a variante membro for executada).
3. Script executor único (reutilizando `deriveOperationId` do cliente para derivar cada `operationId` com o `sub` correspondente) — a derivação com o ator errado é ela mesma um caso fora da matriz (divergência coberta por T06).
4. Consultas de conferência **somente leitura** no SQL Editor/CLI: contagens por `space_id`/ids e existência de recibos/tombstones (a RPC e as tabelas privadas não concedem leitura a `authenticated` — a conferência usa sessão administrativa do operador no projeto de teste).
5. Nenhuma limpeza automática ao final: cards/recibos/tombstones dos testes permanecem identificados (espaço `TESTE 7.9.9 …`) até decisão expressa do operador.
6. Ordem de execução fixa: T01→T12 como numerada (dependências: T04←T03, T08/T09/T10←T03/T05).

## 7. Estado desta etapa

Somente preparação: nenhum item acima foi executado contra o ambiente real nesta etapa, e nenhuma requisição de escrita foi enviada. Os equivalentes locais (PG descartável e testes do cliente) já passaram nas tarefas 7.9.7/7.9.8, mas **não** contam como evidência desta matriz até a execução HTTP real.
