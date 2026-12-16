# Experimentos PostgreSQL — Tarefa 7.8 (concorrência de locks × normalização)

**Contrato avaliado:** especificação v1.1.0 (Seções 2.10/2.5, 3.3, 3.5, 3.6).
**Natureza:** experimento descartável. Nenhuma decisão foi aprovada por este
relatório: onde o contrato exige escolha (normalização), há **recomendação**
e o campo “decisão humana” explícito. A especificação **não** foi alterada.

## 1. Ambiente e versões

| Item | Valor |
|---|---|
| PostgreSQL | **16.16** (`postgres:16-alpine`, `server_version_num=160016`), collation do banco `en_US.utf8` |
| Runtime | Podman 6.2.1, container `mural-pg-validation` (criado e **removido** nesta tarefa) |
| SQLite | 3.54.1 (módulo Python 3.15.2; sem `unaccent` nativo) |
| JavaScript | Node v22.23.4 (`String.prototype.toLowerCase`, NFD nativo do V8/ICU) |
| Scripts | `tools/validation/postgres-v1.1.0/` (`run_all.sh`, `sql/`, `normalization/`, `logs/`) — reprodução: `bash run_all.sh` |

## 2. Metodologia

Sessões concorrentes = processos `psql` independentes; a primeira sessão
adquire o lock do protocolo e dorme (`pg_sleep`) com a transação aberta
enquanto a segunda é lançada ~1s depois — os timestamps `clock_timestamp()`
nos logs L1/L2 demonstram sobreposição real (ex.: L1-s2 obteve `KEY SHARE`
e commitou enquanto L1-s1 ainda dormia). Esperado × observado por caso nas
tabelas das Seções 3–4; falhas de harness e correções na Seção 6.

## 3. Matriz de locks (§3.6) — resultados

| Caso | Cenário | Resultado |
|---|---|---|
| L1 | Paralelismo `KEY SHARE`: dois labels no **mesmo** espaço, sessões sobrepostas | **PASS** — s2 obteve o `KEY SHARE` e commitou durante o sleep de s1 (timestamps nos logs); sem bloqueio indevido |
| L2 | Serialização no mesmo cartão (`FOR UPDATE` em `update_title_proto`) | **PASS** — s2 esperou s1; título final = s2 (`title-s2`), sem erro |
| L3a | Criação de cartão **vence** exclusão do espaço | **PASS** — criação commitou (segurando `KEY SHARE`); exclusão esperou e então apagou espaço+cartão em cascata (1 tombstone de espaço) |
| L3b | Exclusão de espaço **vence** criação de cartão | **PASS** — criador esperou, acordou sem pai, encontrou o tombstone ⇒ `ENTITY_DELETED`, nada inserido |
| L4a | Item **vence** exclusão do cartão | **PASS** — item commitou; exclusão esperou no `FOR UPDATE` do cartão e apagou tudo (1 tombstone do cartão) |
| L4b | Exclusão do cartão **vence** item tardio | **PASS** — item rejeitado com `ENTITY_DELETED` pelo tombstone ancestral do cartão |
| L5 | `empty_trash` em massa × item tardio em cartão da lixeira | **PASS** — lote commitou esvaziando (2 tombstones); item rejeitado por tombstone |
| L6a | **Ordem inversa de 7.2/A4:** transferência vence exclusão | **PASS** — transferência commitou; exclusão do antigo criador então falhou (`42501`); espaço vivo com o novo criador |
| L6b | **Ordem inversa de 7.2/A5:** exclusão vence saída voluntária | **PASS** — saída esperou e falhou com `space not found`; nada órfão |
| L7 | Duas exclusões concorrentes do mesmo cartão | **PASS** — uma marca só (PK); perdedor ⇒ `ENTITY_DELETED` tratável; sem deadlock |
| L8 | Rollback da exclusão (explícito e por erro no meio) | **PASS** — cartão presente e **nenhum** tombstone, nos dois casos |

**Deadlock scan: nenhum** `40P01` nos logs. A ordem global provocou
serialização exatamente nos pares conflitantes e paralelismo nos
independentes. A parte “atomicidade marca+delete” já era o formato validado
em 7.2/F; aqui o foco era a matriz de locks, que se comportou conforme o
desenho nas duas ordens testadas de criação×exclusão e nas ordens invertidas
de A4/A5.

## 4. Normalização: PostgreSQL × SQLite × JavaScript

Bateria em `normalization/battery.json` (18 etiquetas, 6 e-mails); resultados
brutos em `results_{pg,sqlite,js}.json` e tabela comparativa em
`normalization/comparison.md`. Candidatos: **A** = só `lower+trim`;
**C** = trim + colapso de espaços + remoção de acentos (`unaccent` no PG;
NFD+strip de marcas em SQLite-UDF/JS) + lower; e-mails: `lower+trim` e uma
variante exploratória “strip” (+tag/pontos).

**Etiquetas — candidato C converge nos casos comuns e diverge em 4:**

- Todos os ambientes concordam em maiúsculas/acentos comuns (`Árvore`→`arvore`),
  `ç`→`c`, decomposto×composto (`e\u0301…` e `é…` → `etude`/`eetude`), espaços
  repetidos/colapsados, `Å`→`a`, sigma final (`Σίσυφος`→`σισυφος`) e no
  `İ`→`i` do candidato C (JS `lower` produz `i`+ponto combinante, removido
  na etapa NFD).
- **Divergência 1 — expansões do `unaccent`:** `ß`→`ss`, `Æ`→`ae`,
  `Œ`→`oe` no PG; NFD-strip (JS/UDF) **não** expande (sem decomposição).
  `ＦＵＬＬ…` fullwidth → ASCII só no PG. Ou seja: **`unaccent` ≠ NFD-strip** —
  um cliente offline calculando C à la JS preveria não-duplicidade onde o
  servidor (unaccent) veria duplicidade (`strasse`×`straße` colidem no PG).
- **Divergência 2 — `lower` do SQLite é ASCII-only:** `Á` não baixa, `İ`
  intacto. SQLite **sozinho não implementa** nem o candidato A para texto
  não-ASCII; precisa de UDF/função registrada (a viabilidade disso no
  SQLite do PowerSync **não** foi testada aqui — só em Python).
- Candidato A falha em todos os ambientes para o requisito (acentos/caixa
  distintos não colidem) — não serve nem como prévia fiel.

**E-mails:**

- `lower+trim` (PG e JS) concordam exceto `İ` (PG `en_US.utf8`: `i` simples;
  JS: `i`+ponto combinante) e SQLite diverge em `İ`/`Î` (não baixa).
  Ou seja: equivalência perfeita não existe nem entre PG e JS para esses
  pontos; a autoridade do servidor resolve por definição.
- A variante “strip” removeria `+tag` e pontos do local — **não recomendada**:
  `user.name@` e `username@` são caixas distintas em geral; agrupá-los é
  decisão de identidade, não de normalização. (Bug do protótipo PG nessa
  variante: esqueceu de remover o `+tag` — irrelevante, pois a variante é
  exploratória e não recomendada.)

**Recomendação (não decisão):** servidor como autoridade única com o
candidato C **baseado em `unaccent`** incorporando suas expansões como
semântica normativa documentada (inclusive `ß→ss` etc.); cliente apenas
prévia otimista, aceitando falsos-negativos de duplicidade que o servidor
rejeita. Para e-mails: `lower(trim(...))` no servidor, sem strip. Confirmar
que a collation/extensão do Supabase (`unaccent` disponível e versão) bate
com a do experimento antes de fixar — **pendente de verificação no ambiente
de desenvolvimento futuro**, não executada aqui.

## 5. PASS/FAIL/INCONCLUSIVO consolidado

| Bloco | PASS | FAIL | INCONCLUSIVO |
|---|---|---|---|
| Locks L1–L8 (11 casos) | 11 | 0 | 0 |
| Normalização etiquetas (18 entradas × candidatos) | — | — | divergências documentadas (não é PASS/FAIL: é evidência p/ decisão) |
| Normalização e-mails (6 entradas) | — | — | idem |

## 6. Falhas encontradas, causas e correções (harness)

1. Nome duplicado de CHECK no schema experimental (`cards_state_check`)
   — corrigido renomeando a de coerência.
2. Espera de prontidão pegou o servidor temporário de init do Postgres —
   trocada por consulta real (`SELECT 1`) em loop.
3. `lc_collate` não é GUC — consulta corrigida para `pg_database`.
4. Erro/rollback do L8b precisou desligar `ON_ERROR_STOP` para o
   `ROLLBACK` explícito constar no script.
Nenhuma foi falha de mecanismo; o único FAIL de desenho continua sendo o já
conhecido O1-ingênuo (fora do escopo 7.8, resolvido pela serialização aprovada).

## 7. Limitações

PostgreSQL puro 16.16 (sem Supabase/`auth.uid()`; ator por parâmetro),
concorrência por sleeps+locks em host único (determinística nos bloqueios,
mas sem carga), SQLite via Python (não o SQLite/WASM do PowerSync — UDFs lá
dentro não foram testadas), collation `en_US.utf8` do container (a do
Supabase pode diferir), `unaccent` da imagem oficial (versões de regras
podem variar), e nenhum teste de upload real (7.9).

## 8. Recomendações técnicas (não são decisões aprovadas)

1. Adotar o candidato C via `unaccent` como normalização **do servidor**,
   documentando as expansões (`ß→ss`, `æ→ae`, `œ→oe`, fullwidth→ASCII) como
   comportamento intencional; cliente só em prévia.
2. E-mails: `lower(btrim())` no servidor, sem remoção de pontos/`+tag`.
3. Manter o protocolo de locks da §3.6 como está — os experimentos não
   revelaram deadlock nem ressurreição nas ordens testadas; repetir a
   matriz já na suíte da primeira migration (PG de desenvolvimento).
4. Não depender de `lower()` do SQLite local para nenhuma checagem.

## 9. Questões que dependem de decisão humana

1. Aprovar o candidato C com `unaccent` (e suas expansões) como regra
   normativa de etiquetas — ou preferir NFD-strip (sem expansões) como
   regra, aceitando o custo de outra implementação no servidor?
2. Confirmar `lower+trim` sem strip para e-mails.
3. Autorizar a verificação de `unaccent`/collation no futuro
   `Mural-Desenvolvimento` antes de fixar o algoritmo (7.9/infra).

## 10. Próximos experimentos na Tarefa 7.9

Identidade global da operação no SDK PowerSync 2.7.2 e seu mapeamento aos
recibos; rejeição 2xx+`complete()` em fila mista com rollback local;
recibo pós-revogação sem vazamento; unicidade do `updated` multi-campo no
upload real; locks §3.6 contra o endpoint real (incl. corrida
criação×exclusão nos dois sentidos); tombstones invisíveis na réplica.

## 11. Resumo do que foi e do que não foi alterado

- **Criado:** `tools/validation/postgres-v1.1.0/` (scripts, logs, resultados
  de normalização) e este relatório.
- **Atualizado:** `docs/STATUS_IMPLEMENTACAO.md` e
  `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md` com resultados/limitações;
  `AGENTS.md` apenas o registro operacional da tarefa.
- **Não alterado:** especificação v1.0.3/1.1.0, código, migrations existentes,
  Supabase, PowerSync, dependências. Nenhum SQL fora do container
  descartável (já removido); nenhum commit.
