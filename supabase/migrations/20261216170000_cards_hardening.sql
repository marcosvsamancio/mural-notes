-- Correções da auditoria de 16/12/2026. Requer a Fatia A (20261215120000).
-- Não redefine upload_crud_transaction: independe das migrations de listas.
--  1) cartões só são gravados pelo endpoint de upload;
--  2) last_activity_at acompanha as edições.
begin;

revoke insert, update, delete on table public.cards from authenticated;

create or replace function private.touch_card_activity()
returns trigger language plpgsql set search_path = '' as $f$
begin
  new.last_activity_at := pg_catalog.now();
  return new;
end;
$f$;
revoke all on function private.touch_card_activity() from public, anon, authenticated;

drop trigger if exists cards_touch_activity on public.cards;
create trigger cards_touch_activity before update on public.cards
  for each row execute function private.touch_card_activity();

notify pgrst, 'reload schema';
commit;
