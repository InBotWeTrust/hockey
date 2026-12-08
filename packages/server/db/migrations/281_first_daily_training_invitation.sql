-- An existing completed game must never become a new invitation on rollout.
-- New accounts inherit their own eligibility boundary at creation time.
alter table users add column initial_training_invitation_eligible_after timestamptz not null default now();
