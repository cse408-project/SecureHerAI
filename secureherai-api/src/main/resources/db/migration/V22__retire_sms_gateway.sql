drop index if exists sms_gateway_relay_candidates;

update alert_delivery
set state = 'CANCELLED'
where channel = 'SMS_GATEWAY' and state = 'QUEUED';
