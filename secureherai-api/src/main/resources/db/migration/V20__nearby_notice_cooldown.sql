alter table nearby_broadcast add column notified_at timestamptz;

update nearby_broadcast b set notified_at = b.recorded_at
where exists (select 1 from nearby_notice n where n.alert_id = b.alert_id);
