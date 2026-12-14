alter table alert_delivery add column receipt_checked_at timestamptz;
create index sms_receipts_due_idx on alert_delivery(receipt_checked_at, provider_accepted_at)
    where channel = 'SMS_GATEWAY' and state = 'PROVIDER_ACCEPTED' and provider_message_id like 'twilio:%';
