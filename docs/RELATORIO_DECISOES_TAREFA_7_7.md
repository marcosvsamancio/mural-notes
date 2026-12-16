# Decisões da Tarefa 7.7 — aprovação das pendências do contrato v1.0.3

**Natureza:** registro de decisões aprovadas pelo usuário em 13/12/2026, a
partir do inventário da Tarefa 7.6. Nenhuma implementação foi feita.
**Efeito no contrato:** as escolhas alteram constraints, retenções, formatos
e assinaturas — por isso a especificação avança de **1.0.3 → 1.1.0**
(mudança de contrato, não só editorial).

## 1. Decisões aprovadas

### A. Entrada e retenção

1. **Dispensa adiada:** sem comportamento de dispensa no MVP;
   `dismissed_at` permanece coluna reservada anulável, sem UI/regra.
   Se um dia dispensar sem visualizar, rever `seen_at NOT NULL`.
2. **`card_activity` retida enquanto o cartão/espaço existir**, sem purga
   temporal; sai apenas pelas cascatas definitivas já aprovadas.
3. **Convites terminais purgados 30 dias após o estado terminal**
   (aceito/expirado/revogado), por job de backend.
4. **`mutation_receipts` com retenção indefinida inicial**, política
   independente da de tombstones.
5. **`sync_tombstones` mantém retenção indefinida** (já aprovada; ratificada).

### B. Configurações e dados

6. **Lixeira: `trash_retention_days` entre 1 e 365**, padrão 30
   (`CHECK BETWEEN 1 AND 365` — substitui o `> 0` anterior).
7. **Manter `email` + `normalized_email`** em `space_invites` (original
   p/ entrega/auditoria; normalizado p/ unicidade).
8. **Cores em hex `#RRGGBB`** (`cards.color`, `labels.color`), validadas
   no servidor.
9. **Tabela de limites textuais aprovada:** `spaces.name` 120,
   `cards.title` 200, `cards.body` 20.000, `comments.body` 10.000,
   `labels.name` 60, itens/descrição/notas/localização 2.000,
   `profiles.display_name` 120.

### C. Convites e segurança

10. **Hash de convite: HMAC-SHA-256 com segredo exclusivo do servidor**
    sobre token aleatório de 256 bits (32 bytes). Comparação registrada:
    com essa entropia, SHA-256 simples e sal individual são resistentes a
    força bruta offline, mas não protegem o vazamento isolado do banco nem
    impedem correlação; o sal, em particular, não adiciona resistência
    relevante para tokens de alta entropia. O HMAC protege mesmo com o
    banco exposto sem o segredo, ao custo de gerir o segredo — rotação
    simples porque convites vivem 7 dias. **A redação “hash com salt” da
    especificação foi ajustada para HMAC** (não são equivalentes; a troca
    é explícita). O segredo fica só em componentes de servidor
    (Edge Function/backend), nunca no cliente.
11. **Visibilidade de convites:** membros do espaço enxergam e-mail,
    status, validade e criador dos convites do seu espaço; `token_hash`
    e token em claro nunca são expostos.

### D. Escrita e operações

12. **Rejeição no upload:** permanente (validação/tombstone/autorização)
    ⇒ 2xx com motivo + `complete()`; transitório ⇒ exceção/retry;
    dead-letter **somente no servidor** para diagnóstico, sem UI no MVP.
13. **Assinaturas aprovadas:**
    `delete_card_permanently(p_card_id uuid, p_also_delete_calendar_event boolean DEFAULT false)`,
    `empty_trash(p_space_id uuid)`, `delete_space(p_space_id uuid)` —
    todas com ator de `auth.uid()`, tombstone+DELETE atômicos; o parâmetro
    de calendário só terá efeito após a integração com Google Calendar.
14. **Arquivado × Lixeira:** cartão arquivado comporta-se como ativo
    para conteúdo/comentários (só sai de Mural/Prioridades); Lixeira
    rejeita toda mutação exceto restaurar.

### E. Exclusão de conta

Procedimento de exclusão de conta autosserviço **adiado para depois do
MVP**; nenhuma regra de anonimização/transferência/exclusão de espaços
definida nesta tarefa.

## 2. Decisões recusadas/não adotadas

Implementar a dispensa agora; purga temporal de `card_activity` e de
recibos; convites sem purga; cores como texto livre/tokens; SHA-256 simples
e sal individual (superados pelo HMAC); visibilidade só do criador ou de
ninguém; rejeição sem dead-letter; adiar as assinaturas de exclusão;
bloquear mutações em arquivado; permitir comentar na Lixeira; definir a
exclusão de conta agora.

## 3. Decisões adiadas até experimentos (bloqueadas por evidência)

Não aprovadas antecipadamente, conforme o encargo da 7.7:

- **Identidade global da operação no PowerSync** (item 13 da 7.6) — gate
  da Tarefa 7.9; até lá, formato de `result` fica no mínimo aprovado
  (código de desfecho, sem payload) e `operation_type`/FK de ator seguem
  pendentes sem invenção.
- **Equivalência de normalização** PG×SQLite×cliente — Tarefa 7.8
  (algoritmo proposto na 7.6 continua recomendação, não decisão).
- **Matriz de locks e corrida criação×exclusão no upload real** — desenho
  aprovado na 1.0.3, validação experimental nas Tarefas 7.8 (PG) e
  7.9 (integração).
- **Unicidade do `updated` por operação lógica no upload real** — Tarefa
  7.9.

## 4. Recomendações ainda não aprovadas

Nenhuma recomendação da Tarefa 7.6 fora dos itens acima foi promovida:
permanecem apenas como propostas registradas no relatório 7.6 (ex.:
algoritmo de normalização passo a passo, purga de recibos futura,
dead-letter como tabela nomeada, valores de limites além dos aprovados
no item 9).

## 5. Validações experimentais pendentes

7.8 (PG descartável): locks §3.6 nas duas ordens, equivalência de
normalização. 7.9 (integração PowerSync): identidade da operação,
rejeição 2xx em fila mista, recibo pós-revogação, um-`updated`-por-operação.
PWA real: revogação, logout/troca de conta, offline prolongado, multi-aba,
persistência após reabrir.

## 6. Resumo do que foi alterado

Especificação consolidada para a **1.1.0** (Seções 2.1, 2.4–2.16, 4, 5, 6,
7.1, 9, 11, 12, 13 e histórico) e coerência correspondente em `AGENTS.md`,
contexto mestre e status. Nenhum código, SQL, migration, schema, RLS,
publicação, stream ou infraestrutura foi tocado; nenhum commit.
