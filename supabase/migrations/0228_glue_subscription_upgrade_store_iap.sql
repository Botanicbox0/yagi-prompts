-- 클라우드 적용 필요. 0227(core) 바로 다음에 연달아 적용한다 (새 테이블은 이 파일 전까지 권한이 열려 있다).
-- No browser role may read a plan-change order, a store transaction or a store notification.
do $$
declare private_table text;
begin
  foreach private_table in array array['creator_subscription_plan_changes', 'store_subscription_transactions', 'store_server_notifications'] loop
    execute format('alter table public.%I enable row level security', private_table);
    execute format('alter table public.%I force row level security', private_table);
    execute format('revoke all on public.%I from public, anon, authenticated', private_table);
    execute format('grant select, insert, update, delete on public.%I to service_role', private_table);
  end loop;
end $$;
