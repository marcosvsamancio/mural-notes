-- "Fixar" passa a ser Prioridade. A coluna is_pinned fica sem uso (a função de
-- upload ainda a cita); pedidos antigos de fixar são convertidos pelo gatilho.
begin;
-- Sem gatilhos durante a conversão: não muda datas nem a ordem de atividade.
alter table public.cards disable trigger user;
update public.cards set is_priority = true, is_pinned = false where is_pinned;
alter table public.cards enable trigger user;

create or replace function private.pin_to_priority()
returns trigger language plpgsql set search_path = '' as $f$
begin
  if new.is_pinned then
    new.is_priority := true;
    new.is_pinned := false;
  end if;
  return new;
end;
$f$;
revoke all on function private.pin_to_priority() from public, anon, authenticated;
create trigger cards_pin_to_priority before insert or update on public.cards
  for each row execute function private.pin_to_priority();
commit;
