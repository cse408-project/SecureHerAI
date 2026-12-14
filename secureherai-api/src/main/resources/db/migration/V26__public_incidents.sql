create table public_incidents (
    id uuid primary key default gen_random_uuid(),
    article text unique not null,
    state varchar(10) not null default 'PENDING' check (state in ('PENDING','PUBLISHED','DISMISSED')),
    discovered_at timestamptz not null default now(),
    reviewed_by uuid references users(id) on delete set null,
    reviewed_at timestamptz,
    incident_day date,
    category varchar(16) check(category in ('assault','theft','harassment','emergency','other')),
    summary varchar(500),
    district varchar(60),
    place varchar(140),
    latitude numeric(9,6) check(latitude between 20 and 27),
    longitude numeric(9,6) check(longitude between 88 and 93),
    location_source text,
    check (state <> 'PUBLISHED' or (incident_day is not null and category is not null
        and summary is not null and district is not null)),
    check ((latitude is null and longitude is null and location_source is null) or
        (latitude is not null and longitude is not null and place is not null and location_source is not null))
);

create unique index source_event_once on public_incidents(incident_day,category,lower(district),lower(place))
    where state='PUBLISHED' and place is not null;

insert into public_incidents (state,reviewed_at,incident_day,category,summary,district,place,latitude,longitude,location_source,article)
values
('PUBLISHED',now(),'2025-08-25','assault','A fatal assault was reported inside Kamalapur Railway Station in the early morning.','Dhaka','Kamalapur Railway Station',23.73051,90.42631,
 'https://mapcarta.com/W429426172/Map','https://www.thedailystar.net/news/bangladesh/crime-justice/news/woman-hacked-death-kamalapur-railway-station-youth-held-3971226'),
('PUBLISHED',now(),'2025-10-20','theft','A motorcyclist was injured during an early morning robbery in Rayerbagh.','Dhaka','Rayerbagh',null,null,null,
 'https://www.thedailystar.net/news/bangladesh/crime-justice/news/police-constable-stabbed-mugged-rayerbagh-4014586'),
('PUBLISHED',now(),'2026-08-24','assault','An alleged mob assault near Jatrabari intersection resulted in a death.','Dhaka','Jatrabari intersection',23.7101,90.4344,
 'https://gims.oneacebd.com/n1exp/storage/reports/2024-06-12_01.%20Traffic%20Survey%20Data%20Report_R1.pdf#page=19','https://www.thedailystar.net/news/news/man-dies-after-alleged-mob-beating-dhakas-jatrabari-4255821'),
('PUBLISHED',now(),'2026-11-18','theft','A residential robbery was reported in the Bandar area. The private address is withheld.','Chattogram','Bandar',null,null,null,
 'https://www.thedailystar.net/news/crime-justice/news/6-arrested-over-armed-robbery-of-gold-cash-ctgs-bandar-area-4339791'),
('PUBLISHED',now(),'2026-11-25','theft','Police reported an attempted theft of personal belongings early in the morning at Jatrabari intersection.','Dhaka','Jatrabari intersection',23.7101,90.4344,
 'https://gims.oneacebd.com/n1exp/storage/reports/2024-06-12_01.%20Traffic%20Survey%20Data%20Report_R1.pdf#page=19','https://www.thedailystar.net/news/crime-justice/news/three-arrested-over-alleged-snatching-attempts-jatrabari-4332931'),
('PUBLISHED',now(),'2026-12-12','emergency','Police reported two explosions outside Mohammadpur Bus Stand on Saturday evening.','Dhaka','Mohammadpur Bus Stand',23.75699,90.36174,
 'https://mapcarta.com/N3712961702','https://www.thedailystar.net/news/crime-justice/news/5-bombs-explode-across-dhaka-4359256');
