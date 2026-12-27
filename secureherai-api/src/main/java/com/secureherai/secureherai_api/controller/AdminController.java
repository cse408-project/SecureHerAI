package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.DocumentSample;
import com.secureherai.secureherai_api.service.NidScanner;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {
    private final JdbcTemplate db;
    private final NidScanner scanner;
    private final Environment environment;

    private boolean sampleTestsAvailable() {
        return environment.matchesProfiles("local") && scanner.enabled();
    }

    @PostMapping("/document-samples/{sample}")
    public Map<String,Boolean> testDocument(@PathVariable DocumentSample sample) {
        if (!sampleTestsAvailable()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return scanner.testSample(sample);
    }

    @GetMapping("/evidence")
    public ResponseEntity<?> evidence(@RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue="false") boolean paged) {
        if (page < 0 || page > 100000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var rows = db.queryForList("""
                with cases as (
                    select alert_id as id, 'SOS' as kind, count(*) as files, max(created_at) as recent
                        from sos_evidence group by alert_id
                    union all
                    select report_id, 'Report', count(*), max(uploaded_at)
                        from report_evidence group by report_id
                    order by recent desc, id, kind limit 13 offset ?
                )
                select c.*, coalesce(a.incident_type,r.incident_type) as "incidentType",
                    coalesce(a.triggered_at,r.incident_time) as "triggeredAt", a.trigger_method as "triggerMethod",
                    coalesce(a.generated,r.generated) as generated, coalesce(a.status::text,r.status::text) as status,
                    coalesce(a.address,r.address) as address, a.severity,
                    case when r.anonymous is not true then u.full_name end as "victimName"
                from cases c
                left join alerts a on c.kind='SOS' and a.id=c.id
                left join incident_reports r on c.kind='Report' and r.id=c.id
                left join users u on u.id=coalesce(a.user_id,r.user_id)
                order by c.recent desc, c.id, c.kind
                """,page * 12);
        var items = rows.subList(0, Math.min(12, rows.size()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(paged
                ? java.util.Map.of("items", items, "hasMore", rows.size() > 12) : items);
    }

    @GetMapping("/stats")
    public ResponseEntity<?> overview(Principal principal) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(db.queryForMap("""
            select ? as "documentSamples", (select count(*) from users where is_enabled) as accounts,
                (select count(*) from identity_review i join users u on u.id=i.user_id
                 where u.is_enabled and u.id<>? and i.status='PENDING'
                 and i.submitted_at>=now()-interval '7 days') as identities,
                (select count(*) from responder_applications a join users u on u.id=a.user_id
                 where u.is_enabled and u.role in ('USER','RESPONDER') and a.status='PENDING') as applications,
                (select count(*) from users u join responders r on r.user_id=u.id
                 where u.role='RESPONDER' and u.is_enabled and r.is_active) as responders,
                (select count(*) from district_archive where state='STAGED') as staged,
                (select count(*) from district_archive where state='PUBLISHED') as published,
                (select count(*) from district_feedback) as corrections
            """,sampleTestsAvailable(), UUID.fromString(principal.getName())));
    }

    @GetMapping("/activity")
    public ResponseEntity<?> activity() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(db.queryForList("""
            with days as (select (now() at time zone 'Asia/Dhaka')::date - n as day from generate_series(0,6) n),
            daily_alerts as (
                select triggered_at::date as day,count(*) as total,count(*) filter(where generated) as examples
                from alerts where deleted_at is null and triggered_at >= (select min(day) from days) group by 1
            ), daily_reports as (
                select created_at::date as day,count(*) as total,count(*) filter(where generated) as examples
                from incident_reports where created_at >= (select min(day) from days) group by 1
            )
            select to_char(d.day,'DD Mon') as day,coalesce(a.total,0) as alerts,coalesce(r.total,0) as reports,
                coalesce(a.examples,0)+coalesce(r.examples,0) as generated
            from days d left join daily_alerts a using(day) left join daily_reports r using(day) order by d.day
            """));
    }

    public record Search(@Size(max=120) String query, @jakarta.validation.constraints.Pattern(regexp="USER|RESPONDER|ADMIN") String role,
                         @jakarta.validation.constraints.Min(0) @jakarta.validation.constraints.Max(10000) int page) {}

    @PostMapping("/directory")
    public ResponseEntity<?> directory(@Valid @RequestBody Search search) {
        String filter = search.query() == null ? "" : search.query().strip();
        var rows = db.queryForList("""
            select u.id,u.full_name as "fullName",u.email,u.role,u.is_enabled as enabled,u.generated,
                r.responder_type as service,r.status,r.branch_name as branch
            from users u left join responders r on r.user_id=u.id and u.role='RESPONDER'
            where (?::text is null or u.role=?) and
                strpos(lower(concat_ws(' ',u.full_name,u.email,u.phone,r.branch_name,r.badge_number,r.address,u.occupation)),lower(?))>0
            order by u.generated,u.full_name,u.id limit 21 offset ?
            """,search.role(),search.role(),filter,search.page()*20);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of(
                "accounts",rows.subList(0,Math.min(20,rows.size())),"hasMore",rows.size()>20));
    }

    @GetMapping("/users/{id}")
    public ResponseEntity<?> account(@PathVariable UUID id) {
        var result=db.queryForList("""
            select u.id,u.full_name as "fullName",u.email,u.phone,u.date_of_birth as dob,u.role,u.generated,
                u.is_enabled as enabled,u.is_account_non_locked as unlocked,u.is_verified as verified,
                u.created_at as joined,u.occupation,u.work_address as workplace,
                case when u.profile_picture like '/api/media/%' then u.profile_picture end as "profilePicture",
                u.work_latitude as "workLatitude",u.work_longitude as "workLongitude",
                v.identity_verified as "identityVerified",v.responder_verified as "responderVerified",
                r.responder_type as service,r.status,r.branch_name as branch,r.badge_number as badge,
                r.is_active as active,r.last_status_update as "statusUpdated",r.address,
                r.work_latitude as latitude,r.work_longitude as longitude,
                a.status as application,a.submitted_at as submitted,a.reviewed_at as reviewed,a.review_note as note,
                a.responder_type as "requestedService",a.badge_number as "requestedBadge",a.branch_name as "requestedBranch",
                a.address as "requestedAddress",a.work_latitude as "requestedLatitude",a.work_longitude as "requestedLongitude",
                d.expires_at as "documentExpires", d.uploaded_at as "documentUploaded",
                (select count(*) from alerts where user_id=u.id and deleted_at is null) as alerts,
                (select count(*) from incident_reports where user_id=u.id and not anonymous) as reports,
                (select count(*) from alert_responders where responder_id=u.id and accepted_at is not null) as responses,
                (select count(*) from trusted_contacts where user_id=u.id) as contacts
            from users u join verification_status v on v.id=u.id
            left join responders r on r.user_id=u.id and u.role='RESPONDER'
            left join responder_applications a on a.user_id=u.id
            left join responder_documents d on d.user_id=u.id and d.expires_at>now()
            where u.id=?
            """,id);
        if (result.isEmpty()) return ResponseEntity.notFound().build();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result.getFirst());
    }

    public record Lookup(@NotBlank @Email @Size(max=255) String email) {}

    @PostMapping("/users/lookup")
    public ResponseEntity<?> lookup(@Valid @RequestBody Lookup lookup) {
        var result=db.queryForList("""
            select full_name as "fullName",role,is_verified as verified,is_enabled as enabled
            from users where lower(email)=lower(?) limit 1
            """,lookup.email()).stream().findFirst().orElse(Map.of());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }
}
