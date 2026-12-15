-- All tables in this file live only inside a fresh demo cluster.
create temporary table places as
select row_number() over ()::int n, * from (values
 ('Mirpur',23.807,90.368), ('Uttara',23.873,90.400), ('Dhanmondi',23.746,90.375),
 ('Mohammadpur',23.764,90.358), ('Gulshan',23.793,90.416), ('Badda',23.781,90.427),
 ('Bashundhara',23.815,90.433), ('Farmgate',23.757,90.389), ('Shahbagh',23.739,90.400),
 ('Motijheel',23.732,90.419), ('Old Dhaka',23.711,90.408), ('Jatrabari',23.711,90.436)
) a(area,lat,lon);

create temporary table people as
select i, md5('person'||i)::uuid id,
 (array['Nila','Arif','Rupa','Tanvir','Maliha','Rafi','Ishrat','Nabil','Anika','Sajid','Mim','Raihan','Joya','Rana'])[1+(i-1)%14]
 ||' '||(array['Rahman','Islam','Hasan','Akter','Sarker','Khan','Karim','Ahmed','Haque','Chowdhury','Alam','Hossain','Kabir'])[(i-1)/14+1] full_name,
 'person'||i||'@example.test' email, '+88000'||lpad(i::text,8,'0') phone,
 case when i>180 then 'ADMIN' when i>150 then 'RESPONDER' else 'USER' end role,
 case when i between 163 and 170 then 'MEDICAL'
      when i between 171 and 175 then 'FIRE' when i between 176 and 180 then 'OTHER'
      else 'POLICE' end kind,
 'Dhaka'::text district,1 as base,area, case when i in (1,2,3,151,163,171) then 23.755+i*0.000001 else lat+(i%5)*0.0002 end lat,
 case when i in (1,2,3,151,163,171) then 90.395 else lon+(i%7)*0.0002 end lon
from generate_series(1,182) i join places on n=1+(i-1)%12;


update people set area='Farmgate' where i in (1,2,3,151,163,171);
insert into people
select i,md5('person'||i)::uuid,
 (array['Shanta','Rubel','Farah','Sohan','Tisha','Kamal','Nusrat','Ashik','Tasnim','Jamil','Sadia','Nayeem',
 'Raisa','Sakib','Farhan','Tania','Ratul','Shaila','Nadia','Iqbal','Bithi','Sumon','Lamia','Saif','Oishi','Rifat','Dipa','Sabbir'])[1+i%28]
 ||' '||(array['Ali','Islam','Mahmud','Rahman','Shah','Begum','Haque','Alam','Das','Akter','Ahmed','Anwar',
 'Khan','Karim','Sarker','Nahar','Sultana','Miah','Chowdhury','Khatun','Hossain','Jahan','Roy','Akash','Kazi','Kabir','Hasan','Talukder'])[1+((i-183)/28)],
 'person'||i||'@example.test','+88000'||lpad(i::text,8,'0'),role,kind,district,base,area,lat,lon
from national, jsonb_to_recordset(data->'people') as r(i integer,role text,kind text,district text,base integer,area text,lat numeric,lon numeric);
insert into users(id,email,full_name,password_hash,role,phone,date_of_birth,is_verified,is_enabled,
 is_account_non_expired,is_account_non_locked,is_credentials_non_expired,email_alerts,push_notifications,
 sms_alerts,is_profile_complete,contribution_points,created_at,updated_at,current_latitude,current_longitude,last_location_update)
select id,email,full_name,'!',role,phone,date '1984-01-01'+((i*137)%8000),true,true,true,true,true,
 false,false,false,true,0,now()-interval '2 years',now(),lat,lon,now() from people;
insert into settings(id,user_id,email_alerts,push_notifications,sms_alerts,created_at,updated_at,sos_keyword)
select md5('settings'||i)::uuid,id,false,false,false,now(),now(),'help me' from people;
update users u set occupation=case when p.role='RESPONDER' or p.i between 4 and 20 or (p.base>1 and p.i=p.base+3)
    then initcap(p.kind) else (array['Student','Teacher','Shopkeeper','Engineer','Driver'])[1+p.i%5] end,
    work_address='Unit SIM-'||p.i||', Training Centre, '||p.area||', '||p.district||', Bangladesh',
    work_latitude=p.lat, work_longitude=p.lon from people p where u.id=p.id;
update settings s set setup_step=case when p.i=26 then 1 else 0 end, voice_phrase_set=p.i<>26,
    sos_keyword=case when p.i=26 then 'help' else 'help me' end from people p where s.user_id=p.id;
insert into responders(user_id,is_active,last_status_update,address,badge_number,branch_name,responder_type,status,work_latitude,work_longitude,verified_name)
select id,true,now(),'Unit SIM-'||i||', Training Centre, '||area||', '||district||', Bangladesh','SIM-'||i,area||' Training Unit',kind,'AVAILABLE',lat,lon,full_name from people where role='RESPONDER';
insert into responder_applications(user_id,responder_type,badge_number,branch_name,address,work_latitude,work_longitude,
 status,submitted_at,reviewed_at,reviewed_by,verified_name,review_note)
select id,kind,'SIM-'||i,area||' Training Unit','Unit SIM-'||i||', Training Centre, '||area||', '||district||', Bangladesh',lat,lon,
 case when role='RESPONDER' then 'APPROVED' when i=19 then 'DECLINED' when i=20 then 'CHANGES_NEEDED' else 'PENDING' end,
 now()-((i%300+2)||' hours')::interval,case when role='RESPONDER' or i in (19,20) then now()-interval '1 hour' end,
 case when role='RESPONDER' or i in (19,20) then md5('person181')::uuid end,case when role='RESPONDER' then full_name end,
 case when i in (19,20) then 'Badge number differs from the sample credential.' end
from people where i between 4 and 20 or role='RESPONDER' or (base>1 and i=base+3);

insert into favorite_places(id,user_id,latitude,longitude,created_at,address,img_url,place_name)
select md5('place'||i||'-'||k)::uuid,id,lat+0.002*k,lon-0.003*k,now()-interval '5 months',
 area||', '||district,'',case when k=0 then 'Home' when i%2=1 then 'Campus' else 'Work' end
from people cross join generate_series(0,1) k where role='USER';
insert into emergency_profile(user_id,home_id,blood_group,allergies,medical_notes,reviewed_at)
select id,md5('place'||i||'-0')::uuid,(array['O+','B+','A+','AB+'])[1+i%4],
 case when i%4=1 then 'Peanuts' else 'None reported' end,'Training profile '||i,now() from people where role='USER';
update emergency_profile set home_id=null, reviewed_at=null where user_id=md5('person26')::uuid;
update users set phone=null,occupation='Nurse' where id=md5('person26')::uuid;
insert into trusted_contacts(id,user_id,name,email,phone,relationship,created_at,share_location,sms_enabled)
select md5('contact'||a.i||'-'||k)::uuid,a.id,b.full_name,b.email,b.phone,
 (array['Friend','Cousin','Colleague'])[k],now()-interval '6 months',k<>2,false
from people a cross join generate_series(1,3) k join people b on b.i=a.base+(a.i-a.base+(array[1,7,14])[k])%(case when a.base=1 then 150 else 10 end)
where a.role='USER' and (k<3 or a.i<=50);
insert into nearby_preferences select id,true,true from people where role='USER';
insert into nearby_presence select id,md5('presence'||i)::uuid,2375,9039,now(),now()+interval '2 hours',now()+interval '2 hours'
from people where i=3;

create temporary table incidents as
select n,md5('incident'||n)::uuid id,md5('person'||author)::uuid owner,
 lat,lon,area,district,base,ordinal,cluster,now()-minutes*interval '1 minute' at_time,category t
from national,jsonb_to_recordset(data->'incidents') as r(n integer,author integer,lat numeric,lon numeric,
 area text,district text,base integer,ordinal integer,minutes integer,category integer,cluster boolean);

insert into incident_reports(id,user_id,anonymous,latitude,longitude,created_at,updated_at,incident_time,
 address,description,incident_type,status,visibility,author_attribution)
select id,owner,n%7=0,lat,lon,at_time+interval '30 seconds',at_time+interval '30 seconds',at_time,
 area||', '||district,
 case when n%3=0 then (array['বাস স্টপে একজন যাত্রীকে হয়রানি করা হয়।','বাজারে ভিড়ের মধ্যে ব্যাগ হারিয়েছি।','মোড়ে একটি সাইকেল দুর্ঘটনা ঘটেছে।','রাস্তার বাতি নষ্ট ছিল।','ক্যাম্পাসের কাছে একজন অসুস্থ হয়ে পড়েন।','একজন পথচারীকে ধাক্কা দেওয়া হয়।'])[t]
 else (array['A passenger reported repeated unwanted comments at the bus stop.','A bag went missing near a busy market entrance.','A cyclist fell at a crowded intersection.','The street lights were out along a residential lane.','A student felt faint near the campus gate.','A pedestrian was pushed near a crowded crossing.'])[t] end
 ||' · '||area||' · SIM-'||n,
 (array['harassment','theft','accident','other','emergency','assault'])[t],
 case when n%3=0 then 'resolved' else 'submitted' end,
 case when cluster then 'public' when n>18 and n%9=0 then 'private' when n>18 and n%17=0 then 'officials_only' else 'public' end,n%7<>0
from incidents;
insert into report_claims(id,report_id,claimant_id,note,status,attributed,updated_at)
select md5('claim'||n)::uuid,id,md5('person'||(1+n%150))::uuid,'I was also there and can share a second account.',
 (array['PENDING','APPROVED','DECLINED'])[1+(n-1)%3],true,now() from incidents where n<=18 and n%7<>0;

insert into alerts(id,user_id,triggered_at,updated_at,latitude,longitude,address,status,trigger_method,
 incident_type,severity,poke_count,location_observed_at,resolved_at,canceled_at,alert_message,verification_status)
select md5('alert'||n)::uuid,owner,at_time,at_time+interval '15 minutes',lat,lon,area||', '||district,
 case when n%9=0 then 'EXPIRED' when n%5=0 then 'CANCELED' else 'FINISHED' end,
 case when n%4=0 then 'voice' else 'manual' end,'emergency','MEDIUM',0,at_time,
 case when n%9<>0 and n%5<>0 then at_time+interval '15 minutes' end,
 case when n%9<>0 and n%5=0 then at_time+interval '1 minute' end,'Assistance requested','pending'
from incidents where n<=120 or (base>1 and ordinal<4);
update incident_reports r set alert_id=a.id from alerts a where a.triggered_at=r.incident_time and a.user_id=r.user_id and a.status='FINISHED';
insert into alert_responders(alert_id,responder_id,status,created_at,accepted_at,arrival_time,forwarded_at)
select a.id,md5('person'||(case when i.base=1 then 151+(i.n+k)%30 else i.base+10+(i.n+k)%2 end))::uuid,
 case when k=1 then 'REJECTED' when k=2 then 'FORWARDED' else 'RESOLVED' end,
 a.triggered_at,case when k in(0,3) then a.triggered_at+interval '1 minute' end,
 case when k in(0,3) then a.triggered_at+interval '8 minutes' end,
 case when k=2 then a.triggered_at+interval '15 seconds' end
from alerts a join incidents i on a.id=md5('alert'||i.n)::uuid cross join generate_series(0,3) k
where a.status='FINISHED' and (k=0 or (i.n%4=k and (i.base=1 or k=3)));

insert into alerts(id,user_id,triggered_at,updated_at,latitude,longitude,address,status,trigger_method,
 incident_type,severity,poke_count,location_observed_at,alert_message,verification_status)
select md5('open'||i)::uuid,id,now()-interval '2 minutes',now(),lat,lon,area||', '||district,
 case when i<=23 or i>182 then 'WAITING' else 'ACTIVE' end,'manual','emergency','HIGH',0,now()-interval '2 minutes',
 'Please send assistance','pending' from people where i between 21 and 25 or (i>182 and i=base+4);
insert into alert_responders(alert_id,responder_id,status,created_at,accepted_at)
select md5('open'||i)::uuid,md5('person'||(case when i<=23 then 151 else 140+i end))::uuid,
 case when i<=23 then 'PENDING' when i=24 then 'ACCEPTED' else 'EN_ROUTE' end,now()-interval '2 minutes',
 case when i>23 then now()-interval '1 minute' end from generate_series(21,25) i;
insert into alert_responders(alert_id,responder_id,status,created_at,accepted_at)
values(md5('open24')::uuid,md5('person171')::uuid,'ARRIVED',now()-interval '2 minutes',now()-interval '1 minute');
insert into alert_responders(alert_id,responder_id,status,created_at)
select md5('open'||i)::uuid,md5('person'||(base+10))::uuid,'PENDING',now()-interval '2 minutes'
from people where i>182 and i=base+4;
insert into alert_location select id,user_id,latitude+0.0006,longitude+0.0009,now() from alerts where status='ACTIVE';
insert into nearby_broadcast(alert_id,user_id) select id,user_id from alerts where status='WAITING';
insert into nearby_notice(id,alert_id,recipient_id,latitude_cell,longitude_cell,expires_at)
select md5('notice'||i)::uuid,md5('open'||i)::uuid,md5('person3')::uuid,floor(lat*100),floor(lon*100),
 now()+case when i=21 then interval '10 minutes' else interval '-1 minute' end from people where i between 21 and 22;
insert into notifications(user_id,priority,created_at,sent_at,channel,status,type,title,message,alert_id)
select responder_id,1,created_at,created_at,'IN_APP','SENT','EMERGENCY_NEARBY','SOS nearby','A training alert needs a response.',alert_id from alert_responders where status='PENDING';
insert into notifications(user_id,priority,created_at,sent_at,channel,status,type,title,message,read_at)
select id,2,now()-k*interval '1 day',now()-k*interval '1 day','IN_APP',
 case when k<=2 then 'SENT' else 'READ' end,'SYSTEM_NOTIFICATION',
 (array['Safety settings','Profile updated','Account activity','Emergency details','Notification settings','Welcome'])[k],
 (array['Check your saved places before going outside.','Your training profile is ready.','You signed in on a new device.','Review your emergency information.','In-app updates are active.','Explore the Bangladesh training map.'])[k],
 case when k>2 then now()-(k-1)*interval '1 day' end from people cross join generate_series(1,6) k;


update incident_reports set generated=true;
update alerts set generated=true, alert_message='Generated · ' || alert_message;
update users set generated=true where role<>'ADMIN';
