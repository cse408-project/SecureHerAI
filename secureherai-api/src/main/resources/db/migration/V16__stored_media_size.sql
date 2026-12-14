alter table stored_media add column size_bytes bigint check (size_bytes > 0);
