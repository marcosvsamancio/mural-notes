-- Experimento descartável da Tarefa 7.9.7 — NÃO é migration nem schema do produto.
-- Valida em PostgreSQL real: (1) paridade da derivação do operation_id (Alt. A)
-- com os vetores fixos da 7.9.2; (2) idempotência por mutation_receipts sob
-- concorrência, timeout pós-commit e rollback da vencedora.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE mutation_receipts (
  actor_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  result text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, operation_id)
);
CREATE TABLE cards (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  apply_count int NOT NULL DEFAULT 0
);
CREATE TABLE card_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  card_id uuid NOT NULL,
  operation_id uuid NOT NULL
);

-- Derivação v1 (mesma forma canônica da 7.9.2) em PL/pgSQL.
CREATE OR REPLACE FUNCTION mural_operation_id(p_user text, p_client text, p_ids bigint[])
RETURNS uuid LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  canonical text;
  hex text;
  variant_digit text;
BEGIN
  canonical := 'mural-compartilhado/operation-identity/v1' || chr(10) ||
    octet_length(p_user)::text || ':' || p_user || chr(10) ||
    octet_length(p_client)::text || ':' || p_client || chr(10) ||
    coalesce(array_length(p_ids, 1), 0)::text || ':[' ||
    coalesce(array_to_string(p_ids, ','), '') || ']';
  hex := encode(digest(canonical, 'sha256'), 'hex');
  variant_digit := lpad(to_hex((('x' || substr(hex, 17, 1))::bit(4)::int & 3) | 8), 1, '0');
  hex := substr(hex, 1, 12) || '8' || substr(hex, 14, 3) || variant_digit || substr(hex, 18);
  RETURN (substr(hex, 1, 8) || '-' || substr(hex, 9, 4) || '-' || substr(hex, 13, 4) ||
          '-' || substr(hex, 17, 4) || '-' || substr(hex, 21, 12))::uuid;
END $$;

-- Paridade com os vetores fixos da 7.9.2 (conferidos com hashlib/Python).
SELECT 'parity1', mural_operation_id('user-1', 'client-x', ARRAY[1]::bigint[])
  = '649bc1b9-fa54-8ad0-aca5-56a3ab99395d';
SELECT 'parity2', mural_operation_id('user-1', 'client-x', ARRAY[1, 23]::bigint[])
  = 'bae9c339-be50-8b58-9b7b-462b3f9d755b';
SELECT 'parity3', mural_operation_id('user-1', 'client-x', ARRAY[12, 3]::bigint[])
  = '1027dbc3-f8de-88fe-8504-984307eba159';
SELECT 'parity4', mural_operation_id('46622739-7849-4ac8-938b-42292acbd320',
  '11111111-2222-4333-8444-555555555555', ARRAY[1, 2, 3]::bigint[])
  = 'f86db040-49cf-8ce5-8a29-67f7f2e55e57';
SELECT 'parity5', mural_operation_id('usuário', 'cliente-✓', ARRAY[7]::bigint[])
  = '63133695-f1ac-8246-928f-d83dc4857564';

-- Padrão recomendado: inserir o recibo PRIMEIRO (ponto de serialização na PK);
-- quem perde a corrida recebe 0 linhas e devolve o resultado anterior mínimo,
-- sem aplicar efeito algum. Quem vence aplica mutação + atividade na mesma tx.
CREATE OR REPLACE FUNCTION apply_op(
  p_actor uuid, p_op uuid, p_card uuid, p_sleep_s int, p_fail_after_sleep boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  inserted int;
BEGIN
  INSERT INTO mutation_receipts (actor_id, operation_id, result)
  VALUES (p_actor, p_op, 'applied') ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN
    RETURN 'already:' || (SELECT result FROM mutation_receipts
                          WHERE actor_id = p_actor AND operation_id = p_op);
  END IF;
  IF p_sleep_s > 0 THEN PERFORM pg_sleep(p_sleep_s); END IF;
  IF p_fail_after_sleep THEN RAISE EXCEPTION 'simulated rollback'; END IF;
  INSERT INTO cards (id, title, apply_count) VALUES (p_card, 'Cartão', 1)
  ON CONFLICT (id) DO UPDATE SET apply_count = cards.apply_count + 1;
  INSERT INTO card_activity (card_id, operation_id) VALUES (p_card, p_op);
  RETURN 'applied';
END $$;

-- Padrão ingênuo (contraexemplo): SELECT ausente -> aplica -> insere recibo.
CREATE OR REPLACE FUNCTION apply_op_naive(
  p_actor uuid, p_op uuid, p_card uuid, p_sleep_s int)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM mutation_receipts
             WHERE actor_id = p_actor AND operation_id = p_op) THEN
    RETURN 'already';
  END IF;
  PERFORM pg_sleep(p_sleep_s);
  INSERT INTO cards (id, title, apply_count) VALUES (p_card, 'Cartão', 1)
  ON CONFLICT (id) DO UPDATE SET apply_count = cards.apply_count + 1;
  INSERT INTO card_activity (card_id, operation_id) VALUES (p_card, p_op);
  INSERT INTO mutation_receipts (actor_id, operation_id, result)
  VALUES (p_actor, p_op, 'applied');
  RETURN 'applied';
END $$;

-- Cenário sequencial: aplica, "perde a resposta" e repete (timeout pós-commit).
SELECT 'seq-first', apply_op(
  'aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-8111-8111-111111111111',
  'cccccccc-cccc-cccc-cccc-ccccccccccc1', 0, false);
SELECT 'seq-retry', apply_op(
  'aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-8111-8111-111111111111',
  'cccccccc-cccc-cccc-cccc-ccccccccccc1', 0, false);
SELECT 'seq-counts', (
  SELECT apply_count FROM cards WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1'),
  (SELECT count(*) FROM card_activity
   WHERE operation_id = '11111111-1111-8111-8111-111111111111');
