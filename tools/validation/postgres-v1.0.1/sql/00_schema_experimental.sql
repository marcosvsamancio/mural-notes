-- Experimental prototype schema for Tarefa 7.2 validation ONLY.
-- Disposable local database; NOT the definitive schema, NOT a migration.
-- Mirrors only the mechanisms of spec v1.0.1 under test (A-F, O1-O3).
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS validation CASCADE;
CREATE SCHEMA validation;
SET search_path = validation, public;

CREATE TABLE profiles (
  id uuid PRIMARY KEY,
  display_name text NOT NULL
);

CREATE TABLE spaces (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  created_by uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  timezone text NOT NULL CHECK (btrim(timezone) <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE space_settings (
  space_id uuid PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  trash_retention_days smallint NOT NULL DEFAULT 30 CHECK (trash_retention_days > 0)
);

CREATE TABLE space_members (
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, user_id)
);
CREATE UNIQUE INDEX space_members_one_owner
  ON space_members(space_id) WHERE role = 'owner';
CREATE INDEX space_members_user_idx ON space_members(user_id);

-- A: owner protection WITHOUT session variable.
-- Deny deleting the owner row while the parent space row still exists.
-- During FK cascade from spaces, the parent row is already gone when
-- this BEFORE DELETE trigger fires for the child row, so it allows it.
CREATE OR REPLACE FUNCTION protect_owner_membership_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role = 'owner' AND EXISTS (SELECT 1 FROM spaces s WHERE s.id = OLD.space_id) THEN
    RAISE EXCEPTION 'owner membership cannot be removed while space exists' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER trg_protect_owner_delete
  BEFORE DELETE ON space_members
  FOR EACH ROW EXECUTE FUNCTION protect_owner_membership_delete();

-- Cards with the exhaustive 1.0.1 state CHECK matrix.
CREATE TABLE cards (
  id uuid PRIMARY KEY,
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'text' CHECK (type IN ('text','list','link','event')),
  title text NOT NULL DEFAULT '',
  body text,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','archived','trash')),
  previous_state text,
  archived_at timestamptz,
  trashed_at timestamptz,
  created_by uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cards_unique_id_space UNIQUE (id, space_id),
  CONSTRAINT cards_body_text CHECK ((type='text') = (body IS NOT NULL)),
  CONSTRAINT cards_state_coherence CHECK (
       (state='active'   AND previous_state IS NULL     AND trashed_at IS NULL     AND archived_at IS NULL)
    OR (state='archived' AND previous_state IS NULL     AND trashed_at IS NULL     AND archived_at IS NOT NULL)
    OR (state='trash'    AND previous_state IS NOT DISTINCT FROM 'active'    AND trashed_at IS NOT NULL AND archived_at IS NULL)
    OR (state='trash'    AND previous_state IS NOT DISTINCT FROM 'archived'  AND trashed_at IS NOT NULL AND archived_at IS NOT NULL)
  )
);

CREATE TABLE card_list_items (
  id uuid PRIMARY KEY,
  card_id uuid NOT NULL,
  space_id uuid NOT NULL,
  text text NOT NULL CHECK (btrim(text) <> ''),
  is_checked boolean NOT NULL DEFAULT false,
  position integer NOT NULL CHECK (position >= 0),
  CONSTRAINT items_fk_cards FOREIGN KEY (card_id, space_id)
    REFERENCES cards(id, space_id) ON DELETE CASCADE,
  CONSTRAINT items_unique_pos UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX items_card_pos_idx ON card_list_items(card_id, position);

CREATE TABLE comments (
  id uuid PRIMARY KEY,
  card_id uuid NOT NULL,
  space_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (btrim(body) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comments_fk_cards FOREIGN KEY (card_id, space_id)
    REFERENCES cards(id, space_id) ON DELETE CASCADE,
  CONSTRAINT comments_unique_id_space UNIQUE (id, space_id),
  CONSTRAINT comments_unique_activity_ref UNIQUE (id, space_id, card_id, author_id)
);

CREATE TABLE card_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL,
  card_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  activity_type text NOT NULL CHECK (activity_type IN ('created','updated','commented')),
  comment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_fk_cards FOREIGN KEY (card_id, space_id)
    REFERENCES cards(id, space_id) ON DELETE CASCADE,
  CONSTRAINT activity_fk_comment FOREIGN KEY (comment_id, space_id, card_id, actor_id)
    REFERENCES comments(id, space_id, card_id, author_id) ON DELETE CASCADE,
  CONSTRAINT activity_comment_check CHECK (
    (activity_type='commented') = (comment_id IS NOT NULL)),
  CONSTRAINT activity_unique_id_space UNIQUE (id, space_id)
);
CREATE INDEX activity_space_created_idx ON card_activity(space_id, created_at DESC, id DESC);

CREATE TABLE user_activity_state (
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL,
  space_id uuid NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  PRIMARY KEY (user_id, activity_id),
  CONSTRAINT uas_fk_activity FOREIGN KEY (activity_id, space_id)
    REFERENCES card_activity(id, space_id) ON DELETE CASCADE
);
CREATE INDEX uas_activity_idx ON user_activity_state(activity_id);

CREATE TABLE labels (
  id uuid PRIMARY KEY,
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  normalized_name text NOT NULL,
  position integer NOT NULL,
  CONSTRAINT labels_unique_norm UNIQUE (space_id, normalized_name),
  CONSTRAINT labels_unique_id_space UNIQUE (id, space_id)
);

-- F prototype ONLY (disposable): operation receipts to test dedupe shape.
CREATE TABLE mutation_receipts_exp (
  actor_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  result text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, operation_id)
);

-- Prototype functions (actor param stands in for auth.uid() in Supabase).
CREATE OR REPLACE FUNCTION delete_space_exp(p_space uuid, p_actor uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM spaces WHERE id=p_space FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'space not found' USING ERRCODE='P0002'; END IF;
  IF v_creator <> p_actor THEN RAISE EXCEPTION 'only creator may delete space' USING ERRCODE='42501'; END IF;
  DELETE FROM spaces WHERE id=p_space;
END $$;

CREATE OR REPLACE FUNCTION transfer_ownership_exp(p_space uuid, p_actor uuid, p_new uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM spaces WHERE id=p_space FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'space not found' USING ERRCODE='P0002'; END IF;
  IF v_creator <> p_actor THEN RAISE EXCEPTION 'only creator may transfer' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM space_members WHERE space_id=p_space AND user_id=p_new) THEN
    RAISE EXCEPTION 'new owner must be member' USING ERRCODE='23514';
  END IF;
  UPDATE space_members SET role='member' WHERE space_id=p_space AND user_id=p_actor;
  UPDATE space_members SET role='owner' WHERE space_id=p_space AND user_id=p_new;
  UPDATE spaces SET created_by=p_new WHERE id=p_space;
END $$;

CREATE OR REPLACE FUNCTION leave_space_exp(p_space uuid, p_actor uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM spaces WHERE id=p_space FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'space not found' USING ERRCODE='P0002'; END IF;
  IF v_creator = p_actor THEN RAISE EXCEPTION 'creator cannot leave' USING ERRCODE='23514'; END IF;
  DELETE FROM space_members WHERE space_id=p_space AND user_id=p_actor;
END $$;

-- F: apply one logical edit once per (actor, operation). Returns applied/already-processed.
CREATE OR REPLACE FUNCTION apply_card_edit_exp(p_actor uuid, p_operation uuid, p_card uuid, p_new_title text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_existing text;
BEGIN
  INSERT INTO mutation_receipts_exp(actor_id, operation_id, result)
  VALUES (p_actor, p_operation, 'applied')
  ON CONFLICT (actor_id, operation_id) DO NOTHING
  RETURNING result INTO v_existing;
  IF NOT FOUND THEN RETURN 'already-processed'; END IF;
  UPDATE cards SET title=p_new_title, updated_at=now() WHERE id=p_card;
  INSERT INTO card_activity(space_id, card_id, actor_id, activity_type)
  SELECT space_id, id, p_actor, 'updated' FROM cards WHERE id=p_card;
  RETURN 'applied';
END $$;

-- E helper: reorder with exact-set validation under card lock.
CREATE OR REPLACE FUNCTION reorder_items_exp(p_card uuid, p_order uuid[])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_ids uuid[];
BEGIN
  PERFORM 1 FROM cards WHERE id=p_card FOR UPDATE;
  SELECT array_agg(id) INTO v_ids FROM card_list_items WHERE card_id=p_card;
  IF v_ids IS NULL THEN v_ids := ARRAY[]::uuid[]; END IF;
  IF cardinality(p_order) <> cardinality(v_ids)
     OR EXISTS (SELECT 1 FROM unnest(p_order) x WHERE NOT (x = ANY(v_ids)))
     OR (SELECT count(DISTINCT x) FROM unnest(p_order) x) <> cardinality(p_order) THEN
    RAISE EXCEPTION 'reorder set mismatch' USING ERRCODE='23514';
  END IF;
  UPDATE card_list_items i SET position = sub.rn
  FROM (SELECT value AS item_id, (ord-1) AS rn FROM unnest(p_order) WITH ORDINALITY AS t(value,ord)) sub
  WHERE i.id = sub.item_id AND i.card_id = p_card;
END $$;
