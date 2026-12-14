alter table users add column firebase_uid varchar(128);
alter table users add constraint users_firebase_uid_unique unique (firebase_uid);
