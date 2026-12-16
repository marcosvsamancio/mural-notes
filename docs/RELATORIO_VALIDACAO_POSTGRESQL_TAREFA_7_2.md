# Relatório de validação experimental em PostgreSQL — Tarefa 7.2

**Contrato avaliado:** `ESPECIFICACAO_TECNICA_CONSOLIDADA.md` **v1.0.1** (confirmada no cabeçalho do arquivo; sem divergência de versão entre os documentos lidos).
**Natureza:** experimento descartável sobre os mecanismos `[REC-V1]`. **Não** é implementação do banco definitivo, não promove `[REC-V1]` a aprovado e não resolve `[PENDENTE]`.

## 1. Ambiente

| Item | Valor |
|---|---|
| Motor | PostgreSQL **16.16** (`server_version_num=160016`), imagem `docker.io/library/postgres:16-alpine` |
| Runtime | Podman 6.2.1, container `mural-pg-validation` (removido ao final; `podman ps -a` vazio) |
| Banco | `validation` exclusivo, usuário `postgres`, senha fictícia `testonly`, porta host `127.0.0.1:55432` |
| Dados | 100% fictícios, UUIDs fixos determinísticos |
| Scripts | `tools/validation/postgres-v1.0.1/` (`run_all.sh`, `sql/00|10|15|16|20|30`, `logs/`) |
| Reprodução | `bash tools/validation/postgres-v1.0.1/run_all.sh [--keep]` |

Limitações de ambiente: PostgreSQL “puro” 16.16 **sem** o schema `auth`/Supabase — `auth.uid()` foi simulado por parâmetro `p_actor` nas funções do protótipo e por GUC `mural.test_uid` no teste O3. Compatibilidade com a versão exata do Supabase (família PG15/16) não foi exercitada; os mecanismos usam SQL padrão, mas a confirmação em Supabase real continua devida.

## 2. Metodologia

Cada caso foi marcado contra o requisito da Seção correspondente da especificação v1.0.1, com SQL nos arquivos citados e saída em `logs/`. Casos concorrentes usaram **sessões psql independentes** em paralelo (processos separados dentro do container), com a primeira sessão segurando o bloqueio (`SELECT … FOR UPDATE` + `pg_sleep`) enquanto a segunda era lançada ~1s depois — ordem, esperas e resultados registrados nos logs por sessão. Falhas de harness foram corrigidas e reexecutadas do zero; a única falha de mecanismo está detalhada na Seção 5.

**Resumo da execução final:** 51 casos avaliados — **50 PASS, 1 FAIL** (O1 ingênuo, falha demonstrada de propósito ao remover a serialização) e **O2 INCONCLUSIVO** (2 observações, decisão de produto pendente). Houve ainda 1 FAIL histórico de codificação do protótipo já corrigido (D-205, Seção 5).

## 3. Matriz de testes

### A. Proprietário × exclusão do espaço (`00` trigger + `_exp`, `10`, `20`)

| Caso | Esperado | Observado | Resultado |
|---|---|---|---|
| A1 DELETE isolado da associação do owner | Rejeitado | `23514` do gatilho (pai existe) | **PASS** |
| A2 Exclusão do espaço pelo criador (operação dedicada) | Cascata completa | Espaço, settings e membros removidos | **PASS** |
| A3 Exclusão por não-criador | Rejeitado | `42501` na operação dedicada | **PASS** |
| A4 Transferência concorrente × exclusão (exclusão primeiro, segurando o lock) | Serializa sem deadlock nem órfão | Exclusão commitou; transferência então falhou com `space not found` (log `A4_transfer.log`); 0 espaços/0 membros restantes | **PASS** |
| A5 Saída voluntária concorrente × exclusão (saída primeiro) | Ambas aplicadas em ordem, sem órfão | Saída commitou; exclusão removeu o restante; 0/0 | **PASS** |
| A6 Falha/rollback durante exclusão | Restauração integral | Dentro da txn 0 linhas; após `ROLLBACK`, espaço + 2 membros íntegros | **PASS** |

O gatilho distinguiu corretamente remoção isolada de cascata nos dois sentidos testados, **sem** variável de sessão. Ressalva: A4/A5 exercitaram uma ordem de corrida cada (quem segura o lock primeiro); a ordem inversa (transferência vence ⇒ exclusão passa a falhar por `created_by` trocado) é consequência direta do mesmo bloqueio, mas **não foi executada** — fica como teste a repetir na suíte da migration definitiva.

### B. FK composta de `card_activity` (`10`)

B1 válido aceito; B2 outro cartão rejeitado; B3 outro espaço rejeitado; B4 ator≠autor rejeitado — os três pela FK quádrupla; B5 `commented` sem `comment_id` rejeitado pelo CHECK; B6 `created` com `comment_id` rejeitado pelo CHECK; B7 `updated` com `comment_id NULL` aceito (`MATCH SIMPLE` vacuoso, com o CHECK impedindo as combinações inválidas). **7/7 PASS.** A garantia é declarativa; nenhum gatilho foi necessário.

### C. `user_activity_state` (`10`)

C1 mesmo espaço aceito; C2 `space_id` divergente rejeitado pela FK composta; C3 `space_id NULL` rejeitado (`NOT NULL`); C4 duplicidade rejeitada pela PK; C5 segundo usuário na mesma atividade aceito; C6 `seen_at` omitido preenchido pelo servidor; C7 `seen_at NULL` explícito rejeitado. **7/7 PASS.** `dismissed_at` não foi exercitado (sem comportamento aprovado).

### D. Matriz de estados × datas (`10`)

As 4 linhas válidas foram aceitas; 8 combinações inválidas rejeitadas pelo CHECK; o ciclo completo `active→archived→trash→archived→active→trash→active` foi aceito preservando `previous_state`. **10/10 PASS na codificação final.** Ver a falha de codificação ingênua na Seção 5 — ela muda a recomendação de implementação, não a matriz semântica.

### E. Listas concorrentes (`20`, `16`)

| Caso | Observado | Resultado |
|---|---|---|
| E1 Duas inserções simultâneas no mesmo cartão | Posições 3 e 4 distintas, sem erro nem perda | **PASS** |
| E2 Inserções simultâneas em cartões diferentes | Ambas commitam sem erro (sem bloqueio cruzado) | **PASS** |
| E3 Inserção (primeiro) × reordenação | Reordenação esperou o lock, viu o conjunto já com o item novo e aplicou a ordem pretendida (`new3@0,…`) | **PASS** |
| E4 Duas reordenações simultâneas | Serializadas pelo lock do cartão; valeu a segunda (`k2@0,k1@1`); sem deadlock | **PASS** |
| E5 Reordenação com IDs duplicados | Rejeitada | **PASS** |
| E6 IDs ausentes / de outro cartão | Ambos rejeitados | **PASS** |
| E7 Rollback de reordenação | Ordem pré-transação preservada | **PASS** |

O UNIQUE deferido permitiu as trocas dentro de cada transação; a serialização por cartão explica todos os resultados sob READ COMMITTED.

### F. Idempotência — protótipo descartável (`mutation_receipts_exp`, `10` + `20`)

F1 operação aplicada uma vez; F2 repetição ⇒ `already-processed`; F3 retentativa pós-commit (timeout simulado) ⇒ nenhuma atividade nova; F4 rollback + retentativa ⇒ aplicada uma vez; F5 duas sessões concorrentes com o mesmo `operation_id` ⇒ primeira `applied`, segunda bloqueou na PK do recibo e retornou `already-processed`, total de atividades `updated` 3→4 (**uma** nova); F6 operação distinta ⇒ segunda atividade. **6/6 PASS no protótipo.**

Conclusão: o formato “recibo consultado/inserido na mesma transação da operação + efeito colateral (atividade)” se comporta como o contrato recomenda, inclusive sob concorrência e timeout. Isso **exige** um mecanismo equivalente a `mutation_receipts` (ou ajuste arquitetural do upload que prove a mesma unicidade) — a aprovação da estrutura e sua retenção continuam **[PENDENTE]**; nenhuma tabela auxiliar foi criada em banco real.

### O1. `labels.position` sob concorrência

- **Ingênuo (compute→sleep→insert, sem lock): FAIL demonstrado** — `naive1@1, naive2@1`: posições duplicadas aceitas (não há UNIQUE em `labels.position` no protótipo, como no desenho atual).
- **Serializado pela linha do espaço (`FOR UPDATE` antes de computar): PASS** — `ser1@2, ser2@3` distintas.
- **Recomendação:** adotar para etiquetas a mesma serialização por linha-pai testada nas listas (bloqueio da linha de `spaces` ao inserir/reordenar etiquetas), ou um UNIQUE deferido `(space_id, position)` combinado a ela. É recomendação fundamentada no experimento; a decisão cabe à revisão do contrato.

### O2. Edição/exclusão de comentários — **INCONCLUSIVO** (por desenho)

Observado no protótipo (sem gatilhos de efeito colateral): editar o comentário **não** alterou `cards.last_activity_at` nem gerou atividade; excluir o comentário **removeu** a atividade `commented` pela cascata da FK. Alternativas para decisão de produto:

1. *Manter como está:* edição invisível no Mural/Entrada; exclusão apaga o rastro histórico do comentário. Simples; perde o sinal de que houve atividade.
2. *Editar conta como atividade/bump:* cartão ressobe em `last_activity_at` e/ou gera `updated`. Mais ruído; mistura tipos de acontecimento.
3. *Excluir preserva o histórico:* exige `SET NULL`/tombstone da atividade e afrouxa a FK quádrupla/CHECK de coerência — custo de integridade maior.

Nenhuma foi adotada; decisão **[PENDENTE]**.

### O3. Proteção de `seen_at` (papel `client_exp`, RLS + privilégios de coluna)

O3-1 inserção própria omitindo `seen_at` aceita com default do servidor; O3-2 cliente **não consegue** fornecer `seen_at` (privilegio de coluna ausente ⇒ erro de permissão); O3-3 UPDATE de `seen_at` negado (sem grant de UPDATE); O3-4 inserção para outro usuário rejeitada pela RLS (`42501`); O3-5 SELECT enxerga só as próprias linhas. **5/5 PASS.** Mecanismos que realmente impedem: privilégio de coluna no INSERT (com `DEFAULT now()` cobrindo a omissão) + ausência de UPDATE + RLS por `user_id`. (Detalhe prático: o papel também precisou de `USAGE` no schema — sem isso a tabela fica invisível, não “protegida”.)

## 4. Avaliação dos mecanismos `[REC-V1]`

| Mecanismo | Veredito experimental |
|---|---|
| Gatilho anti-proprietário por existência do pai + operação dedicada com lock (A) | Funciona nos cenários testados, inclusive concorrência em uma ordem; repetir a ordem inversa na migration |
| FK quádrupla `card_activity→comments` (B) | Funciona declarativamente em todos os casos, incl. `MATCH SIMPLE` |
| `space_id` + FK composta + `seen_at NOT NULL` em `user_activity_state` (C) | Funciona; custo é a coluna denormalizada travada pela FK |
| Matriz de estados por CHECK (D) | Semântica correta; **codificação exige forma null-safe** (Seção 5) |
| Serialização por linha do cartão + UNIQUE deferido (E) | Funciona sob concorrência real nos 8 casos |
| Idempotência via recibo na mesma transação (F) | Funciona no protótipo, incl. concorrência/timeout/rollback; adoção exige aprovação da estrutura |
| Serialização de `labels.position` pela linha do espaço (O1) | Ingênuo falha; serializado passa — recomendação para o contrato |
| Privilégios de coluna + RLS para `seen_at` (O3) | Funcionam em conjunto; nenhum dos dois sozinho basta |

## 5. Falhas encontradas e análise

1. **D-205 (falha de codificação do protótipo, mecanismo corrigido):** a combinação inválida `state='trash', previous_state=NULL, trashed_at=now(), archived_at=NULL` foi **aceita** pela primeira tradução do CHECK. Causa: lógica trivalente — `previous_state='active'` com `previous_state` nulo avalia `NULL`, a disjunção inteira vira `NULL` e `CHECK` aceita `NULL`. Correção aplicada **no protótipo**: comparações sobre a coluna anulável com `IS NOT DISTINCT FROM`, após o que as 8 combinações inválidas são rejeitadas. **Proposta para a especificação (aguardando revisão, não aplicada aqui):** registrar no contrato que o CHECK de estados deve ser null-safe dessa forma — a matriz semântica da v1.0.1 está certa, a expressão ingênua não.
2. **O1 ingênuo:** duplicidade de `labels.position` sem serialização — falha esperada do desenho atual, já registrada como observação O1; correção recomendada acima.
3. **Defeitos de harness (sem impacto nos mecanismos):** variável de loop não declarada e tipos não inferidos no teste D; `uuid LIKE` no seed; `wait` sobre PIDs de subshell no script concorrente; `search_path`/USAGE ausentes nas sessões concorrentes e no papel O3; E7 apontado ao cartão errado após os testes concorrentes. Todos corrigidos nos scripts e a suíte reexecutada do zero (`ALL DONE`).
4. **Limitações:** sem Supabase/Auth real (ator simulado), sem PowerSync/upload real, sem testar a ordem inversa das corridas A4/A5, concorrência por `sleep`+locks (determinística quanto aos bloqueios, mas em host único), PostgreSQL 16.16 vs. versão do Supabase a confirmar, e nenhuma política de dispensa exercitada.

## 6. Recomendações para a próxima etapa (revisão do contrato)

1. Tornar o CHECK de estados explicitamente null-safe (`IS NOT DISTINCT FROM`) na especificação.
2. Decidir a serialização de `labels.position` (recomendado: lock da linha do espaço, como em E).
3. Aprovar (ou substituir) o mecanismo de idempotência testado em F antes de qualquer migration que crie atividades.
4. Decidir O2 (efeitos de editar/excluir comentários) e a política de dispensa antes de fechar `user_activity_state`.
5. Repetir A4/A5 na ordem inversa e os testes de RLS/atuação com `auth.uid()` real já na suíte da primeira migration — em ambiente descartável análogo, nunca direto no `Mural-teste` sem tarefa própria.

## 7. Integridade do experimento

Container e banco removidos (`podman rm -f mural-pg-validation`); nenhum dado real foi usado. Supabase `Mural-teste`, PowerSync Cloud, Sync Streams remotas, migrations existentes, código em `src/` e o schema da POC **não foram alterados**. Sem commit. A especificação v1.0.1 **não foi reescrita** nesta tarefa — ajustes necessários estão propostos acima para revisão posterior.
