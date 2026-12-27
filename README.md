# Mural Compartilhado

PWA para organizar informações práticas compartilhadas entre pessoas: um mural digital de cartões (texto, lista, link), com espaços independentes, funcionamento offline e sincronização entre dispositivos. Não é um mensageiro: a interação acontece nos cartões.

Em uso por duas pessoas, publicado na Vercel (`https://mural-notes.vercel.app`). Para o estado detalhado, o que falta e as divergências em relação à especificação, leia **`docs/ESTADO_E_ROTEIRO.md`**.

## Tecnologias
React, TypeScript e Vite · Supabase (Auth e PostgreSQL) · PowerSync (SQLite local em OPFS, fila de envio e Sync Streams) · Edge Function do Supabase para o envio · PWA com `vite-plugin-pwa` · testes com Vitest e Testing Library · arrastar e soltar com `@dnd-kit`.

## Começando
```bash
npm install
cp .env.example .env.local      # preencher as três variáveis VITE_*
npm run dev                      # http://localhost:5180/
npm test
```
Comandos, variáveis, publicação, migrations e backup: **`docs/OPERACAO.md`**.

## Estrutura
```
src/
  app/            rotas, AppShell, roteamento (BASENAME)
  auth/           Supabase Auth, sessão (inclui modo local sem rede)
  cards/          cartões: consultas, mutações, estados, itens de lista, busca, links
  spaces/         espaços, convites, participantes
  sync/           PowerSync: schema local, serviço, uploader, quarentena
  pages/          Mural, Prioridades, Arquivo (Lixeira), Ajustes, Convite, Entrar
  components/     interface compartilhada
  styles/         tokens e temas (claro/escuro)
  persistence-poc/, powersync-revocation-poc/, opfs-harness/   provas técnicas antigas (a remover; ver roteiro)
supabase/
  migrations/     migrations em ordem (ver docs/ESTADO_E_ROTEIRO.md §3)
  functions/      Edge Function upload-crud
  powersync/      Sync Streams de referência
  tests/          testes SQL
tools/validation/ experimentos de validação das tarefas 7.x/8.x
docs/             documentação (abaixo)
```
Rotas: `/` Mural · `/prioridades` · `/arquivo` (arquivados e Lixeira) · `/ajustes` · `/entrar` · `/convite/:token`.

## Documentação
| Arquivo | Para quê |
|---|---|
| `AGENTS.md` | Produto e regras de trabalho: o que o app deve ser, decisões aprovadas, escopo, segurança, política de conflitos |
| `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` | Contrato técnico-alvo: tabelas, integridade, autorização, upload, Sync Streams |
| `docs/ESTADO_E_ROTEIRO.md` | O que existe hoje, divergências da especificação, próximos passos e riscos |
| `docs/REGISTRO_TECNICO.md` | Decisões e validações das tarefas anteriores (resumo dos relatórios) e armadilhas conhecidas |
| `docs/OPERACAO.md` | Rodar, testar, aplicar migrations, publicar, backup, solução de problemas |
| `supabase/README.md` | Banco: convenções e como testar |

Regra: **não criar um relatório por tarefa.** Ao concluir uma entrega, atualizar `ESTADO_E_ROTEIRO.md` (§2 e §3). Decisões técnicas duradouras e armadilhas novas entram no `REGISTRO_TECNICO.md`; mudanças de contrato entram na especificação.
