-- Our phone number and bank details, printed at the foot of tax invoices.
alter table public.business_profile
  add column phone text,
  add column bank_name text,
  add column bank_account_no text,
  add column bank_ifsc text,
  add column bank_branch text;
