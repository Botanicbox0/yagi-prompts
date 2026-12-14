-- 클라우드 적용 필요 — TWINGS · core migration 0246 — widen maker_work_uploads for 200 MB format video & audio presigns
alter table public.maker_work_uploads
  drop constraint if exists maker_work_uploads_mime_check,
  drop constraint if exists maker_work_uploads_bytes_check,
  drop constraint if exists maker_work_uploads_key_check,
  add constraint maker_work_uploads_mime_check check (
    mime in (
      'image/jpeg',
      'image/png',
      'image/webp',
      'video/mp4',
      'video/quicktime',
      'audio/mpeg',
      'audio/wav',
      'audio/mp4',
      'audio/aac'
    )
  ),
  add constraint maker_work_uploads_bytes_check check (bytes > 0 and bytes <= 209715200),
  add constraint maker_work_uploads_key_check check (
    storage_key ~ '^[0-9a-f-]{36}/upl_[0-9a-f]{32}\.(jpg|png|webp|mp4|mov|mp3|wav|m4a|aac)$'
    and storage_key like (user_id::text || '/' || upload_id || '.%')
  );
