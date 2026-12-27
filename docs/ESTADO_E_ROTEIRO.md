# Estado e roteiro — Mural Compartilhado

**Última atualização:** 27/12/2026
**Substitui:** `STATUS_IMPLEMENTACAO.md`, `CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md` e `PLANO_EXPANSAO_CARTOES_TAREFA_8_3.md`.
**Regra de ouro:** distinguir sempre *decidido*, *implementado*, *validado* e *pendente*. Nada é "implementado" só porque existe uma migration; nada é "validado" só por revisão estática. Quando este documento divergir do código ou do banco, vale o código e o banco — e este documento deve ser corrigido no mesmo dia.

## 1. Resumo

O Mural já é usado de verdade por duas pessoas (PWA publicado na Vercel, na raiz do domínio, em `https://mural-notes.vercel.app`). O ambiente de dados é o `Mural-teste` do Supabase com a instância `Mural-POC / Development` do PowerSync: decisão do usuário de **não** criar um projeto de produção por enquanto (aceitando que é um ambiente de teste com uso real, no plano gratuito, que pode ser pausado por inatividade).

Fluxo de escrita: tudo grava primeiro no SQLite local (OPFS) → fila do PowerSync → Edge Function `upload-crud` → RPC `upload_crud_transaction` → PostgreSQL → Sync Streams de volta. O que não passa pela fila (espaços, convites, remoção de participantes) usa RPCs online.

Suíte de testes no último registro: **322 testes** (Vitest) + suítes SQL em `supabase/tests/` (segurança da POC: 82 verificações; convites; convite por link; limpeza da Lixeira; endurecimento de `cards`), todos verdes; typecheck, lint e build verdes.

## 2. Funcionalidades

| Área | Estado | Observações |
|---|---|---|
| Login, cadastro, logout, rotas protegidas | Validado | E-mail e senha (Supabase Auth). Cadastro exige confirmação de e-mail. |
| Múltiplos espaços, seletor, isolamento | Validado | Isolamento por RLS + Sync Streams; testado com dois usuários e mais de um espaço. |
| Criar espaço | Implementado | Ajustes → "Novo espaço" (online). Fuso enviado: o do navegador (fallback `America/Sao_Paulo`); **sem campo editável ainda**. |
| Cartão Texto (criar, editar, excluir) | Validado | Limite do conteúdo: 20.000 caracteres. |
| Cartão Lista (itens: criar, editar, marcar, remover, reordenar) | Validado | Reordenar: arrastar pela alça (mouse), segurar ~0,3 s (toque), teclado. Item **não** sobe o cartão na ordem. |
| Cartão Link | Implementado | Um link por cartão (`cards.url` + `cards.link_description`), só `http/https`. Sem prévia, sem provedor. |
| Cartão Evento | **Não implementado** | Depende de `card_events` (spec §2.9) e de editar o fuso do espaço. |
| Comentários | Implementado | No cartão do Mural; só o autor exclui. Autor aparece como "Você"/"Outra pessoa" (sem `profiles`). Não testado no navegador. |
| Fixar, Prioridade, Arquivar | Implementado | Prioridades: aba lista os cartões marcados. Ordem do Mural: fixados primeiro, depois atividade recente. |
| Lixeira | Implementado | "Excluir" move para a Lixeira; restaurar; excluir de vez (só de dentro). Limpeza automática diária (pg_cron, 03:17 UTC) após 30 dias; arquivados nunca expiram. |
| Busca | Implementado | Só no espaço atual, sem acentos/caixa, título/texto/link/observação/itens; **sem filtros por tipo/etiqueta/estado**. |
| Etiquetas | Implementado | Criar, renomear, colorir e excluir em Ajustes; marcar no cartão; filtro no Mural. Falta reordenar. Não testado no navegador. Cartão não tem cor própria. |
| Entrada (acontecimentos de outros participantes) | **Não implementado** | Ver §5. O servidor já grava `card_activity` (`created`/`updated`) para cartões, sem leitura no cliente. |
| Convites por e-mail (sem envio de e-mail) | Validado em teste manual | O convidado, com e-mail confirmado igual ao convidado, vê o convite ao entrar e aceita; vale 7 dias. |
| Convite por link | Implementado | Uso único, 7 dias, até 5 ativos por espaço; token mostrado uma vez; exige conta com e-mail confirmado. Migration aplicada. |
| Remover participante | Implementado | Só o criador. Migration aplicada. Transferência de posse: **fora de prioridade** (decisão do usuário). |
| PWA instalável + interface offline | Validado | `vite-plugin-pwa` (autoUpdate); ícones provisórios; precache de ~9 MB (variantes do SQLite wasm). |
| Offline com login vencido | Implementado | Sem rede, o app abre com a sessão guardada (modo local), cria/edita localmente e renova o login quando a rede volta (tenta a cada 20 s e no evento `online`). Envios continuam exigindo login válido. |
| Quarentena e rejeições (Ajustes) | Validado | `src/sync/UploadProblemsSection.tsx`. |
| Google Calendar, push/e-mail, prévia de links, compartilhar do Android | Fora do escopo atual | Ver `AGENTS.md` §19. |

Testes em aparelho real: PWA no celular do casal (criação e edição de cartões, modo avião, instalação). **Ainda não exercitados em aparelho real:** revogação de acesso ao vivo, troca de conta durante sincronização, offline prolongado depois de uma revogação, duas abas com o laço do uploader, Zen Browser.

## 3. Banco de dados (migrations, em ordem)

Conferir o remoto com: `npx supabase@3.6.0 migration list --remote=pkqhhrguvmvuszwkyakh`.

| Migration | Conteúdo |
|---|---|
| `20261211234814_…poc_schema` | POC: `spaces`, `space_members`, `cards`, RLS, `create_space`, publicação `powersync` |
| `20261214210000_uploader_receipts` | `mutation_receipts`, `sync_tombstones`, `card_activity` mínima, `derive_operation_id`, `upload_crud_transaction` |
| `20261215120000_cards_completion_timezone` | `cards` completa (estado, cor, prioridade…), `spaces.timezone`, `create_space(nome, fuso)` |
| `20261216120000…160000` (5 arquivos) | `card_list_items`, upload de itens, publicação, reordenação (`apply_list_reorder`) integrada ao upload |
| `20261216170000_cards_hardening` | Cliente deixa de escrever direto em `cards` e `space_members`; `last_activity_at` atualiza em toda edição de cartão |
| `20261217120000_card_links` | `cards.url`, `cards.link_description` + CHECK; upload aceita as colunas |
| `20261218120000_card_states` | Upload aceita `state`, `previous_state`, `is_pinned`, `archived_at`, `trashed_at` |
| `20261219120000_space_invites` | Convites por e-mail (tabela privada + RPCs), `leave_space`, `list_space_members` |
| `20261225120000_card_priority` | Upload aceita `is_priority` |
| `20261226120000_trash_purge` | `space_settings` (retenção 1–365 dias, padrão 30), `purge_expired_trash()` e agendamento pg_cron |
| `20261227120000_remove_space_member` | `remove_space_member` (só o criador) |
| `20261228120000_space_link_invites` | Convite por link (tabela privada + RPCs) |
| `20261229120000_labels` | `labels`, `card_labels`, extensão `unaccent`, RLS, publicação, upload de etiquetas |
| `20261230120000_remove_card_color` | Remove `cards.color` |
| `20261231120000_comments` | `comments`, atividade `commented`, upload de comentários |
| `20270101120000_merge_pin_into_priority` | Fixados viram Prioridade |
| `20270102120000_profiles` | Nome de usuário (`profiles` + RPCs) |
| `20270103120000_inbox` | `space_events`, `inbox_seen`, gatilhos, invólucro do upload |

Aplicadas e confirmadas pelo usuário até `20261228120000`. Até `20270102120000` aplicadas; `20270103120000` entregue, ainda não aplicada.

Edge Function: `upload-crud` v1 (não muda ao ampliar a RPC). Sync Streams publicadas: `spaces`, `space_members`, `cards`, `card_list_items`, `labels`, `card_labels` (`comments` a publicar; arquivo de referência: `supabase/powersync/revocation_poc_streams.yaml`).

### Decisões de 27/12/2026: Prioridade e Entrada
**Prioridade (validado pelo usuário):** substitui "Fixar" e a seção Prioridades; fica no topo do Mural, com destaque e filtro "Só prioridades".

**Próximas entregas (decidido, não implementado):** nenhuma da lista abaixo. Nome de usuário: validado. Entrada: implementada, falta validar (a preferência de comportamento é por aparelho).

**Entrada:** seção própria na barra, com badge numerado (conta só avisos dos outros). Em Ajustes, "Comportamento da Entrada":
- "Mostrar as últimas atualizações" (padrão, 7 dias; opções 1, 7, 30): histórico com todas as alterações, destacando as novas dos outros.
- "Mostrar somente as novidades": só o não visto dos outros; somem ao sair da tela; vazio mostra "Nada novo por aqui" e botões para criar cartões.

Deixa de ser novo ao abrir a Entrada; vale para a conta, em todos os aparelhos. Eventos: Prioridade marcada/removida; etiqueta criada/editada/excluída; cartão criado/editado/comentado/arquivado/excluído/restaurado/desarquivado. Marcar item de lista não avisa; acrescentar item é edição. Edições da mesma pessoa no mesmo cartão em 30 min viram uma linha (inclui etiquetas do cartão); comentário, Prioridade, arquivar e excluir têm linha própria. Tocar no aviso leva ao cartão (ou Arquivo/Lixeira).

## 4. Onde o código se afasta da especificação / decisões antigas

A especificação (`ESPECIFICACAO_TECNICA_CONSOLIDADA.md` v1.1.0) continua sendo o contrato-alvo, mas **não foi atualizada** depois de 15/12/2026. Divergências conhecidas:

1. **Link:** em vez da tabela `card_links`, `cards.url` e `cards.link_description` (um link por cartão). Decisão do usuário: vários links → cartão de texto. Sem `provider`.
2. **Convite por e-mail:** sem token, sem HMAC e sem envio de e-mail (decisão do usuário, 19/12/2026). O convidado é identificado pelo e-mail **confirmado** da conta. `space_invites` guarda e-mail original e normalizado; acesso só por RPC.
3. **Convite por link:** não previsto na especificação nem no `AGENTS.md` (§19 "fora do escopo" cita "convites por link **público**"; este não é público: uso único, expira, exige conta). O token tem 244 bits e o servidor guarda **SHA-256 simples**, não o HMAC com segredo do servidor aprovado na 7.7 para convites por e-mail com token. Decidir: aceitar (entropia alta) ou migrar para HMAC.
4. **Exclusão:** "Excluir" = Lixeira; exclusão definitiva e a limpeza automática removem com tombstone, mas as RPCs `delete_card_permanently`, `empty_trash`, `delete_space` **não existem**; o DELETE definitivo sai pela fila.
5. **`last_activity_at`:** um gatilho o atualiza em qualquer UPDATE de `cards` (inclui fixar, prioridade, arquivar), e mudanças em itens de lista **não** o atualizam. A especificação reserva a atividade a conteúdo/comentário.
6. **`space_settings`** existe (criada por gatilho em `spaces`), mas não há RPC nem tela para alterar a retenção da Lixeira; o texto "30 dias" na tela é fixo.
7. **Escrita direta:** `authenticated` não escreve mais em `cards` nem em `space_members` (a especificação previa; as políticas RLS de escrita da POC ficaram como segunda camada).
8. **Mural:** grade de colunas (2 no celular), não masonry (`AGENTS.md` §6).
9. **`profiles`:** não existe; listas de participantes mostram e-mail.
10. **Fuso do espaço:** `create_space` exige fuso; a interface envia o do navegador. O requisito de campo explícito com `America/Sao_Paulo` pré-selecionado (aprovado na Fatia A) **não foi implementado**.
11. `provider` sem uso.
12. A RPC `reorder_list_items` (só `service_role`) coexiste com a reordenação real, que usa PATCHes de `position` + `_metadata` e `private.apply_list_reorder`; a primeira não é usada pelo app.

## 5. Roteiro

Ordem definida pelo usuário: **(1) Etiquetas → (2) Caixa de entrada (Entrada)**; o **design novo** do app está em preparação pelo usuário e será tratado depois (a interface atual segue o design existente). Convite por link foi entregue; transferência de posse está adiada.

### 5.1 Etiquetas (falta reordenar)
- Decidido na especificação: etiquetas por espaço; criar/renomear/colorir/reordenar/excluir por qualquer membro; excluir remove associações, não cartões; nomes únicos por espaço ignorando caixa e acentos; filtro por etiqueta na busca; limite do nome: 60; cor `#RRGGBB`.
- **A decidir antes de construir:** algoritmo de normalização do nome (recomendação do experimento 7.8: servidor como autoridade — `trim` + colapso de espaços + `unaccent` + `lower`; o cliente só pré-visualiza; **verificar se a extensão `unaccent` está disponível no Supabase** e documentar que `ß→ss`, `æ→ae` e `œ→oe` contam como duplicata) e a serialização de `labels.position` (travar a linha do espaço, caso O1).
- Trabalho: migrations `labels` + `card_labels` (FK composta, sem UPDATE em `card_labels`), ampliar a RPC de upload (tombstone `labels` já existe no CHECK), publicação + streams (`labels`, `card_labels`) **no painel do PowerSync**, schema local com `trackPrevious: ['space_id']`, tela de gestão em Ajustes, seletor no formulário do cartão, filtro no Mural, testes SQL (duplicata por acento/caixa, exclusão com vínculos offline, posição concorrente).

### 5.2 Entrada
- Conceito aprovado: histórico compartilhado (`card_activity`) + leitura individual (`user_activity_state`, `seen_at` do servidor); o autor não recebe a própria ação; ver um acontecimento não marca os outros; dispensa adiada (pós-MVP).
- **Dependência:** o tipo `commented` só existe com **comentários**. Sem comentários a Entrada mostraria apenas criado/editado. Recomendação: implementar comentários junto ou antes (spec §2.12; resumo das regras no `REGISTRO_TECNICO.md`, seção "Plano de expansão vertical").
- **A decidir:** onde fica a Entrada na navegação (hoje: Mural, Prioridades, Arquivo, Ajustes) e se mudanças em itens de lista geram atividade.
- Trabalho: completar `card_activity` (`comment_id`, FK quádrupla), `user_activity_state` (privilégio de coluna em `seen_at`, RLS por usuário), streams por espaço e por usuário, tela, contador.

### 5.3 Demais pendências (sem ordem fixada)
- Cartão Evento + edição do fuso do espaço.
- Tela de configurações do espaço (nome, fuso, retenção da Lixeira) e RPC correspondente.
- Remoção definitiva por RPC (`delete_card_permanently`, `empty_trash`, `delete_space`) e ação "Esvaziar Lixeira".
- Purga de convites terminais após 30 dias (decisão 7.7; **não implementada**).
- Reconciliar o convite por link com a decisão de HMAC (§4.3).
- Transferência de posse (exige alterar os gatilhos de `spaces.created_by` e `space_members.role`).
- `profiles` (nome de exibição).
- Design novo (cores, tipografia, ícones, tela inicial, nome do app); trocar o ícone provisório do PWA.
- Limpeza técnica: remover `src/persistence-poc/`, `/diagnostico-persistencia`, `test_records`, `src/powersync-revocation-poc/` e os testes `src/sync/__tmp_*.test.ts` (sobras de experimento); decidir o destino de `prova-revogacao.html`.
- Segurança antes de qualquer uso mais amplo: desabilitar **Development Tokens** no PowerSync; revisar a exposição da rota de diagnóstico; manter apenas a chave `anon` no cliente.
- Backups (ver `OPERACAO.md` §7) — hoje **não há rotina**.
- Validações em aparelho real listadas no fim do §2.

## 6. Riscos conhecidos
- Projeto no plano gratuito: o Supabase pausa por inatividade; o PowerSync Cloud pode ter limites. Reativar pelo painel; manter backup manual.
- O ambiente de testes é também o de uso real; os cartões de teste da POC e das validações (espaços "TESTE 7.9.9 …", cartões "T7.10 DEV …") continuam lá.
- Uma operação estruturalmente inválida na fila bloqueia o envio até ser tratada em Ajustes (quarentena). Texto grande demais já não bloqueia (vira rejeição registrada).
- Sair da conta apaga o banco local, inclusive o que não foi enviado: o app avisa, mas depende de o usuário ler.
- Convites e criação de espaço exigem internet.

## 7. Como retomar o trabalho (novo agente ou nova conversa)
1. Ler `README.md`, este arquivo, `AGENTS.md` (§§1–16, 19, 22) e, para tocar em sincronização, o `REGISTRO_TECNICO.md`.
2. Conferir o estado real: `git status`, `git log --oneline | head`, `npx supabase@3.6.0 migration list --remote=pkqhhrguvmvuszwkyakh`, `npm test`.
3. Um editor por vez; `git commit` antes de aplicar qualquer pacote.
4. Cada entrega: código + testes + (se houver banco) migration testada em PostgreSQL descartável + instruções de aplicação em `OPERACAO.md`. Depois de aplicar: atualizar o §2 e o §3 deste arquivo e **mais nada** (sem relatório por tarefa).
5. Preferência do usuário: decisões técnicas de baixo risco são tomadas pelo agente; perguntar só sobre segurança, privacidade, custo, perda de dados ou mudança de produto.
