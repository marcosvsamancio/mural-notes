-- Decisão de 27/12/2026: cartão não tem cor; só etiquetas.
begin;
do $d$
begin
  if exists (select 1 from public.cards where color is not null) then
    raise exception 'Há cartões com cor gravada; nada foi removido.';
  end if;
end;
$d$;
alter table public.cards drop column color;
commit;
