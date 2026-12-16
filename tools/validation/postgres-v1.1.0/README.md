# Experimentos PostgreSQL — Tarefa 7.8 (descartável)

Validação experimental dos mecanismos da especificação v1.0.1/1.1.0 §3.6
(protocolo de locks) e da equivalência de normalização (PG × SQLite × JS).
Não é migration nem implementação.

```bash
cd tools/validation/postgres-v1.1.0
bash run_all.sh            # sobe postgres:16-alpine, testa, remove o container
bash run_all.sh --keep     # mantém para inspeção
```

Saídas em `logs/`; resultados comparados de normalização em
`normalization/comparison.md`. Relatório: `docs/RELATORIO_EXPERIMENTOS_POSTGRESQL_TAREFA_7_8.md`.
