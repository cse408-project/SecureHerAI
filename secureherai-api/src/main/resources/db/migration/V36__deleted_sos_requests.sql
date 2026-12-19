-- Reject retries from the offline queues without retaining case data.
create table deleted_sos_requests (
    user_id uuid not null references users(id) on delete cascade,
    request_id uuid not null,
    expires_at timestamptz not null,
    primary key (user_id, request_id)
);
create index deleted_sos_expiry on deleted_sos_requests(expires_at);
alter table deleted_sos_requests enable row level security;
revoke all on deleted_sos_requests from public;
