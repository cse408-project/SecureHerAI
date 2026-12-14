do $migration$
declare
    spatial_schema text;
begin
    select n.nspname into spatial_schema from pg_extension e
        join pg_namespace n on e.extnamespace = n.oid where e.extname = 'postgis';
    if spatial_schema is null then
        return;
    end if;
    execute format($ddl$
        create index nearby_presence_geo_idx on nearby_presence using gist
        ((%1$I.st_setsrid(%1$I.st_makepoint((longitude_cell + 0.5) / 100.0,
            (latitude_cell + 0.5) / 100.0), 4326)::%1$I.geography))
        where latitude_cell is not null and longitude_cell is not null
    $ddl$, spatial_schema);
    execute format($ddl$
        create function nearby_postgis_match(sender uuid, lat_cell integer, lon_cell integer,
            meters double precision, limit_count integer)
        returns table (recipient_id uuid)
        language sql stable set search_path from current as $function$
            with origin as (
                select %1$I.st_setsrid(%1$I.st_makepoint((lon_cell + 0.5) / 100.0,
                    (lat_cell + 0.5) / 100.0), 4326)::%1$I.geography as position
            )
            select p.user_id from nearby_presence p
            join nearby_preferences pref on pref.user_id = p.user_id and pref.receive_notices
            cross join origin
            where p.user_id <> sender and p.expires_at > now()
              and p.latitude_cell is not null and p.longitude_cell is not null
              and %1$I.st_dwithin(%1$I.st_setsrid(%1$I.st_makepoint((p.longitude_cell + 0.5) / 100.0,
                    (p.latitude_cell + 0.5) / 100.0), 4326)::%1$I.geography, origin.position, meters)
            order by %1$I.st_distance(%1$I.st_setsrid(%1$I.st_makepoint((p.longitude_cell + 0.5) / 100.0,
                    (p.latitude_cell + 0.5) / 100.0), 4326)::%1$I.geography, origin.position), p.user_id
            limit limit_count
        $function$
    $ddl$, spatial_schema);
end
$migration$;
