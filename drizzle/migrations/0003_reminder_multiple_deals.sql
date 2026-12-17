alter table public.payment_reminders add column deal_ids uuid[] not null default '{}';
update public.payment_reminders set deal_ids = array[deal_id] where deal_id is not null;
comment on column public.payment_reminders.deal_ids is 'Every deal this reminder is about; deal_id holds the first one.';