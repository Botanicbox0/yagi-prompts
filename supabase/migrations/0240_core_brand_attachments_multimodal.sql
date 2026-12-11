-- Allow multimodal brief attachments (audio, video, images, documents, plain text) in brand_attachments.
-- Keeps contract_pdf_only intact (contracts remain strictly application/pdf).
do $$
declare
  c text;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.brand_attachments'::regclass
      and contype = 'c'
      and conname <> 'contract_pdf_only'
      and pg_get_constraintdef(oid) like '%mime%'
  loop
    execute format('alter table public.brand_attachments drop constraint %I', c);
  end loop;
end $$;

alter table public.brand_attachments
  add constraint brand_attachments_mime_check check (
    mime in (
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'audio/mpeg',
      'audio/wav',
      'audio/mp4',
      'audio/aac',
      'audio/ogg',
      'audio/webm',
      'application/pdf',
      'text/plain',
      'text/markdown',
      'text/csv',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  );
