-- 클라우드 적용 필요 — TWINGS · core migration 0247 — separate blog inline media from maker portfolio works
--
-- Adds `portfolio_visible boolean not null default true` to `public.maker_works` so inline
-- images/videos uploaded while drafting blog posts stay accessible inside published posts
-- without polluting the creative's public Selected work showcase or bloating `/creators/workspace`.

alter table public.maker_works
  add column if not exists portfolio_visible boolean not null default true;

update public.maker_works w
   set portfolio_visible = false
 where w.portfolio_visible = true
   and w.caption is null
   and w.link_url is null
   and exists (
     select 1
       from public.creator_posts p
      where p.user_id = w.user_id
        and coalesce(p.cover_work_id, '') <> w.id
        and jsonb_typeof(p.blocks) = 'array'
        and exists (
          select 1
            from jsonb_array_elements(p.blocks) b
           where b->>'type' = 'media'
             and b->>'workId' = w.id
        )
   );

create index if not exists idx_maker_works_portfolio_visible
  on public.maker_works (user_id, portfolio_visible, position, created_at);
