# Validação PostgreSQL v1.0.1 — Tarefa 7.2 (ambiente descartável)

Protótipo experimental para testar os mecanismos `[REC-V1]` da especificação
v1.0.1. **Não é migration, não toca o Supabase nem o banco da POC.**

## Como reproduzir

Requer Podman (ou Docker, trocando `podman` por `docker` nos scripts).

```bash
cd tools/validation/postgres-v1.0.1
bash run_all.sh            # sobe, testa e remove o container ao final
bash run_all.sh --keep     # mantém o container para inspeção
podman rm -f mural-pg-validation   # limpeza manual quando --keep
```

O script usa a imagem `docker.io/library/postgres:16-alpine`, banco
exclusivo `validation`, usuário `postgres`, senha fictícia `testonly`,
porta host `127.0.0.1:55432`. Saídas ficam em `logs/`.

## Arquivos

- `run_all.sh` — ciclo de vida do container e orquestração.
- `sql/00_schema_experimental.sql` — schema mínimo do protótipo (inclui a
  tabela descartável `mutation_receipts_exp`, só para o teste F).
- `sql/10_tests_sequential.sql` — A1–A3/A6, B, C, D, F sequencial, O2.
- `sql/15_seed_concurrent.sql` — fixtures dos testes concorrentes.
- `sql/16_tests_lists_negative.sql` — E5/E6/E7.
- `sql/20_tests_concurrent.sh` — A4, A5, E1–E4, F5, O1 com sessões psql independentes.
- `sql/30_o3_seen_at.sql` — O3: privilégios de coluna + RLS com papel `client_exp`.

Resultados e análise: `docs/RELATORIO_VALIDACAO_POSTGRESQL_TAREFA_7_2.md`.
