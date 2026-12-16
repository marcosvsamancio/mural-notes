-- Experimental schema for Tarefa 7.8 lock-protocol validation ONLY (v1.1.0 §3.6).
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS validation CASCADE;
CREATE SCHEMA validation;
SET search_path = validation, public;

CREATE TABLE profiles (id uuid PRIMARY KEY, display_name text NOT NULL);
CREATE TABLE spaces (
  id uuid PRIMARY KEY, name text NOT NULL,
  created_by uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  timezone text NOT NULL DEFAULT 'America/Cuiaba');
CREATE TABLE space_settings (
  space_id uuid PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  trash_retention_days smallint NOT NULL DEFAULT 30);
CREATE TABLE space_members (
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, user_id));
CREATE UNIQUE INDEX space_members_one_owner ON space_members(space_id) WHERE role='owner';

CREATE OR REPLACE FUNCTION protect_owner_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role='owner' AND EXISTS (SELECT 1 FROM spaces s WHERE s.id=OLD.space_id) THEN
    RAISE EXCEPTION 'owner membership cannot be removed while space exists' USING ERRCODE='23514';
  END IF; RETURN OLD;
END $$;
CREATE TRIGGER trg_protect BEFORE DELETE ON space_members
  FOR EACH ROW EXECUTE FUNCTION protect_owner_delete();

CREATE TABLE cards (
  id uuid PRIMARY KEY, space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'text' CHECK (type IN ('text','list','link','event')),
  title text NOT NULL DEFAULT '', state text NOT NULL DEFAULT 'active'
    CHECK (state IN ('active','archived','trash')),
  previous_state text, archived_at timestamptz, trashed_at timestamptz,
  created_by uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cards_uq UNIQUE (id, space_id),
  CONSTRAINT cards_state_coherence CHECK (
       (state='active'   AND previous_state IS NULL AND trashed_at IS NULL AND archived_at IS NULL)
    OR (state='archived' AND previous_state IS NULL AND trashed_at IS NULL AND archived_at IS NOT NULL)
    OR (state='trash'    AND previous_state IS NOT DISTINCT FROM 'active'   AND trashed_at IS NOT NULL AND archived_at IS NULL)
    OR (state='trash'    AND previous_state IS NOT DISTINCT FROM 'archived' AND trashed_at IS NOT NULL AND archived_at IS NOT NULL))
);
CREATE TABLE card_list_items (
  id uuid PRIMARY KEY, card_id uuid NOT NULL, space_id uuid NOT NULL,
  text text NOT NULL, position integer NOT NULL,
  CONSTRAINT items_fk FOREIGN KEY (card_id, space_id) REFERENCES cards(id, space_id) ON DELETE CASCADE,
  CONSTRAINT items_pos UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED);
CREATE TABLE labels (
  id uuid PRIMARY KEY, space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name text NOT NULL, normalized_name text NOT NULL, position integer NOT NULL,
  CONSTRAINT labels_uq_norm UNIQUE (space_id, normalized_name));

-- §2.16 proposed tombstones (experimental copy only)
CREATE TABLE sync_tombstones (
  entity_type text NOT NULL CHECK (entity_type IN ('spaces','cards','card_list_items','labels','comments')),
  entity_id uuid NOT NULL, space_id uuid NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  operation_id uuid,
  PRIMARY KEY (entity_type, entity_id));
CREATE INDEX tombstones_space_idx ON sync_tombstones(space_id, entity_type);

CREATE OR REPLACE FUNCTION adv(entity_type text, entity_id uuid) RETURNS void LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(entity_type || ':' || entity_id::text, 0))
$$;
CREATE OR REPLACE FUNCTION tombstoned(entity_type text, entity_id uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM sync_tombstones WHERE sync_tombstones.entity_type=$1 AND sync_tombstones.entity_id=$2)
$$;
CREATE OR REPLACE FUNCTION entity_deleted() RETURNS void LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'ENTITY_DELETED' USING ERRCODE='23514'; END $$;

-- Operation prototypes following §3.6 order: space -> card -> advisory -> tombstone check.
CREATE OR REPLACE FUNCTION delete_space_proto(p_space uuid, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM spaces WHERE id=p_space FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'space not found' USING ERRCODE='P0002'; END IF;
  PERFORM adv('spaces', p_space);
  IF tombstoned('spaces', p_space) THEN PERFORM entity_deleted(); END IF;
  IF v_creator <> p_actor THEN RAISE EXCEPTION 'only creator may delete space' USING ERRCODE='42501'; END IF;
  INSERT INTO sync_tombstones(entity_type,entity_id,space_id) VALUES ('spaces',p_space,p_space)
    ON CONFLICT DO NOTHING;
  DELETE FROM spaces WHERE id=p_space;
END $$;

CREATE OR REPLACE FUNCTION transfer_proto(p_space uuid, p_actor uuid, p_new uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM spaces WHERE id=p_space FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'space not found' USING ERRCODE='P0002'; END IF;
  IF v_creator <> p_actor THEN RAISE EXCEPTION 'only creator may transfer' USING ERRCODE='42501'; END IF;
  UPDATE space_members SET role='member' WHERE space_id=p_space AND user_id=p_actor;
  UPDATE space_members SET role='owner' WHERE space_id=p_space AND user_id=p_new;
  UPDATE spaces SET created_by=p_new WHERE id=p_space;
END $$;

CREATE OR REPLACE FUNCTION leave_proto(p_space uuid, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM spaces WHERE id=p_space FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'space not found' USING ERRCODE='P0002'; END IF;
  IF v_creator = p_actor THEN RAISE EXCEPTION 'creator cannot leave' USING ERRCODE='23514'; END IF;
  DELETE FROM space_members WHERE space_id=p_space AND user_id=p_actor;
END $$;

CREATE OR REPLACE FUNCTION create_card_proto(p_space uuid, p_card uuid, p_actor uuid, p_title text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM spaces WHERE id=p_space FOR KEY SHARE;
  PERFORM adv('cards', p_card);
  IF tombstoned('spaces', p_space) OR tombstoned('cards', p_card) THEN PERFORM entity_deleted(); END IF;
  INSERT INTO cards(id,space_id,type,title,created_by) VALUES (p_card,p_space,'list',p_title,p_actor);
END $$;

CREATE OR REPLACE FUNCTION insert_item_proto(p_space uuid, p_card uuid, p_item uuid, p_text text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM spaces WHERE id=p_space FOR KEY SHARE;
  PERFORM 1 FROM cards WHERE id=p_card FOR KEY SHARE;
  PERFORM adv('card_list_items', p_item);
  IF tombstoned('spaces', p_space) OR tombstoned('cards', p_card) OR tombstoned('card_list_items', p_item) THEN
    PERFORM entity_deleted();
  END IF;
  INSERT INTO card_list_items(id,card_id,space_id,text,position)
  SELECT p_item,p_card,p_space,p_text, COALESCE(MAX(position),-1)+1 FROM card_list_items WHERE card_id=p_card;
END $$;

CREATE OR REPLACE FUNCTION delete_card_proto(p_space uuid, p_card uuid, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_exists boolean;
BEGIN
  PERFORM 1 FROM spaces WHERE id=p_space FOR KEY SHARE;
  SELECT EXISTS (SELECT 1 FROM cards WHERE id=p_card FOR UPDATE) INTO v_exists;
  PERFORM adv('cards', p_card);
  IF tombstoned('spaces', p_space) OR tombstoned('cards', p_card) THEN PERFORM entity_deleted(); END IF;
  IF NOT v_exists THEN RAISE EXCEPTION 'card not found' USING ERRCODE='P0002'; END IF;
  INSERT INTO sync_tombstones(entity_type,entity_id,space_id) VALUES ('cards',p_card,p_space)
    ON CONFLICT DO NOTHING;
  DELETE FROM cards WHERE id=p_card;
END $$;

CREATE OR REPLACE FUNCTION empty_trash_proto(p_space uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE r record; n int := 0;
BEGIN
  PERFORM 1 FROM spaces WHERE id=p_space FOR KEY SHARE;
  FOR r IN SELECT id FROM cards WHERE space_id=p_space AND state='trash' ORDER BY id FOR UPDATE LOOP
    PERFORM adv('cards', r.id);
    INSERT INTO sync_tombstones(entity_type,entity_id,space_id) VALUES ('cards',r.id,p_space)
      ON CONFLICT DO NOTHING;
    DELETE FROM cards WHERE id=r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION update_title_proto(p_card uuid, p_title text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_space uuid;
BEGIN
  SELECT space_id INTO v_space FROM cards WHERE id=p_card FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'card not found' USING ERRCODE='P0002'; END IF;
  PERFORM adv('cards', p_card);
  IF tombstoned('cards', p_card) THEN PERFORM entity_deleted(); END IF;
  UPDATE cards SET title=p_title WHERE id=p_card;
END $$;
