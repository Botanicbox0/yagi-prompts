-- Keep existing applications, visibility, consent and upper bounds intact.
alter table platform_creator_applications
  drop constraint platform_creator_applications_sample_urls_check,
  drop constraint platform_creator_applications_message_check,
  add constraint platform_creator_applications_sample_urls_check check (cardinality(sample_urls) <= 3),
  add constraint platform_creator_applications_message_check check (length(message) <= 2000);
