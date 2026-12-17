-- Cliente autenticado não pode escrever direto em cards.
do $t$
begin
  if pg_catalog.has_table_privilege('authenticated', 'public.cards', 'INSERT')
     or pg_catalog.has_table_privilege('authenticated', 'public.cards', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.cards', 'DELETE')
     or not pg_catalog.has_table_privilege('authenticated', 'public.cards', 'SELECT')
  then
    raise exception 'FALHOU: privilégios de cards';
  end if;
  raise notice 'PASSOU: cards somente leitura para authenticated';
end;
$t$;
