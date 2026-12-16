\set ON_ERROR_STOP on
CREATE EXTENSION IF NOT EXISTS unaccent;
-- Candidate A (labels): lower + trim only
CREATE OR REPLACE FUNCTION label_a(x text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(x)) $$;
-- Candidate C (labels): trim, collapse whitespace, unaccent, lower (server-authoritative proposal)
CREATE OR REPLACE FUNCTION label_c(x text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT regexp_replace(unaccent(lower(btrim(x))), '\s+', ' ', 'g') $$;
-- Candidate E_lower (emails): trim + lower
CREATE OR REPLACE FUNCTION email_lower(x text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(x)) $$;
-- Candidate E_strip (exploratory, NOT recommended): also remove +tag and dots in local part
CREATE OR REPLACE FUNCTION email_strip(x text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN position('@' IN lower(btrim(x))) > 0
    THEN replace(split_part(lower(btrim(x)),'@',1),'.','')::text || '@' || split_part(lower(btrim(x)),'@',2)
    ELSE lower(btrim(x)) END $$;

WITH labels(id, input) AS (VALUES
  ('L01','  Compras  '),('L02','Árvore'),('L03','árvore'),('L04','Maçã'),('L05','maca'),
  ('L06','İSTANBUL'),('L07','istanbul'),('L08','éetude'),('L09','étude'),
  ('L10','Café   com  leite'),('L11','   '),('L12','Straße'),('L13','Æsop'),('L14','Œuvre'),
  ('L15','Åsa'),('L16','Åsa'),('L17','ＦＵＬＬＷＩＤＴＨ'),('L18','Σίσυφος')
), emails(id, input) AS (VALUES
  ('E01','  User.Name+tag@Example.COM '),('E02','USER@EXAMPLE.COM'),('E03','İstanbul@Example.com'),
  ('E04','user..dots@example.com'),('E05','user@DOMÎNE.com'),('E06','plain@example.com')
)
SELECT json_build_object(
  'labels', (SELECT json_agg(json_build_object('id',id,'a',label_a(input),'c',label_c(input)) ORDER BY id) FROM labels),
  'emails', (SELECT json_agg(json_build_object('id',id,'lower',email_lower(input),'strip',email_strip(input)) ORDER BY id) FROM emails),
  'pg_version', current_setting('server_version'),
  'db_collation', (SELECT datcollate FROM pg_database WHERE datname=current_database()),
  'db_ctype', (SELECT datctype FROM pg_database WHERE datname=current_database()),
  'unaccent_available', (SELECT count(*) > 0 FROM pg_extension WHERE extname='unaccent')
);
