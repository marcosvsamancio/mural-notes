# Prova técnica — PowerSync: revogação e limpeza por espaço

Página isolada para validar o comportamento real do SDK `@powersync/web` ao
descartar operações pendentes de um espaço revogado sem afetar os demais
espaços.

Ela **não** faz parte da navegação do Mural, **não** altera rotas, telas ou
componentes existentes e **não** se conecta a Supabase, PowerSync Service ou
qualquer backend real.

## Como abrir

Com o servidor de desenvolvimento:

```bash
npm run dev
```

Acesse:

```
http://localhost:5173/mural/prova-revogacao.html
```

Também funciona no build de produção:

```bash
npm run build
npm run preview
```

```
http://localhost:4173/mural/prova-revogacao.html
```

Requisitos: contexto seguro (HTTPS ou `localhost`), OPFS e Web Worker. O banco
próprio da POC é `mural-revogacao-poc-v1.db`, usando `SimpleOpfsVFS`. Se o OPFS
não estiver disponível, a página falha com mensagem clara; não há fallback para
memória.

## Cenários

| Teste | O que verifica | Status esperado |
|---|---|---|
| 1 | Identificação do espaço por `opData` e `previousValues`, incluindo PATCH e DELETE, e descarte do espaço A com registro prévio | PASSOU |
| 2 | Preservação do espaço B, envio de suas operações e continuidade da fila | PASSOU |
| 3 | Ausência de DELETE de limpeza e remoção das linhas locais pelo Sync Stream | PARCIAL |
| 4 | Transação com dois espaços: interrupção sem descarte automático e demonstração de que `complete()` descarta a transação inteira | PASSOU |
| 5 | Erro transitório mantém a fila; recusa permanente não é descartada em silêncio; reenvio idempotente; tombstone | PASSOU (simulado) |

O teste 3 é **parcial por desenho**: sem PowerSync Service real não existe
checkpoint para reconciliar o estado local. A POC comprova que o descarte não
gera DELETE de limpeza, mas as linhas do espaço A continuam no SQLite até um
checkpoint sincronizado. Não confundir com falha do descarte.

## O que é real e o que é simulado

- **Real:** banco SQLite local do PowerSync, `trackPrevious`, fila de upload,
  `getNextCrudTransaction()`, `transaction.complete()`,
  `disconnectAndClear()`, tabela `localOnly`, VFS OPFS na página.
- **Simulado:** o backend de upload em memória (`mock-backend.ts`), incluindo
  permissão negada, erro transitório, idempotência e tombstone.
- **Não validado:** RLS, triggers, constraints, unicidade e tombstones reais no
  Postgres; Sync Streams; sessão expirada; troca de conta; múltiplas abas;
  revogação percebida por dispositivo offline.

## Verificações automatizadas

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Os testes em `classification.test.ts` e `mock-backend.test.ts` cobrem as
decisões puras. `runner.integration.test.ts` executa o runner contra o SDK real
do PowerSync com VFS em memória no Node/jsdom. A página continua sendo a
validação com OPFS no navegador.

## Limpeza

O botão “Limpar banco da POC” chama `disconnectAndClear()`. Não há SQL direto
em `ps_crud`, `ps_oplog`, `ps_data__*`, `ps_updated_rows` ou `ps_buckets`.

Quando a prova não for mais necessária, remova:

- `src/powersync-revocation-poc/`
- `prova-revogacao.html`
- a entrada `prova-revogacao` em `build.rollupOptions.input` no `vite.config.ts`
