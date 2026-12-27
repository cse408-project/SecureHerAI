package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.Principal;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class VerificationController {
    private final JdbcTemplate db;
    private final org.springframework.transaction.support.TransactionTemplate transactions;
    private final EmergencyIdentity identity;
    private final NotificationService notifications;
    private final NidScanner scanner;
    private final LocalDocumentOcr ocr;
    private final ResponderDocumentService documents;
    private final ResponderApplicationService applications;

    private static UUID actor(Principal principal) { return UUID.fromString(principal.getName()); }
    private static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Review changed. Refresh and try again.");
    }

    @GetMapping("/sos/alerts/{id}/team")
    public ResponseEntity<?> team(Principal principal, @PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(db.queryForList("""
                select u.full_name as "fullName",r.responder_type as service,v.responder_verified as verified
                from alerts a join alert_responders ar on ar.alert_id=a.id
                join users u on u.id=ar.responder_id and u.role='RESPONDER' and u.is_enabled
                join responders r on r.user_id=u.id and r.is_active
                join verification_status v on v.id=u.id
                where a.user_id=? and a.id=? and a.status='ACTIVE'
                  and ar.status in ('ACCEPTED','EN_ROUTE','ARRIVED')
                order by u.full_name
                """, actor(principal), id));
    }

    @GetMapping("/user/document-processing")
    public Map<String, Boolean> processing() { return Map.of("cloudScan",scanner.enabled()); }

    @GetMapping("/user/verification")
    public ResponseEntity<?> mine(Principal principal) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(db.queryForMap("""
            select ? as "cloudScan",v.identity_verified as "identityVerified", v.responder_verified as "responderVerified",
                case when i.status='PENDING' and i.submitted_at < now()-interval '7 days' then 'EXPIRED'
                    else coalesce(i.status,'NONE') end as status,
                (u.date_of_birth is not null and trim(u.full_name)<>'' and p.nid_ciphertext is not null) as ready
            from users u join verification_status v on v.id=u.id
            left join identity_review i on i.user_id=u.id left join emergency_profile p on p.user_id=u.id
            where u.id=?
            """, scanner.enabled(),actor(principal)));
    }

    @PostMapping("/user/verification/check")
    public Map<String,Boolean> matchId(Principal principal, @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue="false") boolean consent) throws IOException {
        scanner.validateImage(file);
        UUID user = actor(principal);
        byte[] image = file.getBytes();
        String type = NidScanner.imageType(image);
        var cloud = scanner.compare(image, type, false, consent);
        var fields = cloud.nid().isBlank() || cloud.name().isBlank() || cloud.dateOfBirth().isBlank()
                ? ocr.read(image, type) : cloud;
        if (!fields.available()) return Map.of("matched", false);
        return transactions.execute(status -> {
            var rows = db.queryForList("""
                    select u.full_name,u.date_of_birth,p.nid_ciphertext from users u
                    join emergency_profile p on p.user_id=u.id
                    where u.id=? and u.date_of_birth is not null and p.nid_ciphertext is not null
                    for update of u,p
                    """, user);
            if (rows.isEmpty()) throw stale();
            var row = rows.getFirst();
            var checks = DocumentMatch.identity(fields, (String)row.get("full_name"),
                    LocalDate.parse(row.get("date_of_birth").toString()), identity.open(user,(byte[])row.get("nid_ciphertext")));
            if (checks.containsValue(false)) return Map.of("matched",false);
            UUID version = UUID.randomUUID();
            int changed = db.update("""
                    insert into identity_review(user_id,version,status,cloud_consent,matched_fields,reviewed_at)
                    values (?,?,'APPROVED',?,7,now())
                    on conflict(user_id) do update set version=excluded.version, status='APPROVED',
                    cloud_consent=excluded.cloud_consent,matched_fields=7,reviewed_at=now(),submitted_at=now(),
                    reviewed_by=null,photo=null where identity_review.status='DECLINED'
                    or (identity_review.status='PENDING' and identity_review.submitted_at < now()-interval '7 days')
                    """,user,version,consent && scanner.enabled());
            if (changed == 0) return Map.of("matched",false);
            audit(user,null,version,"NID_MATCHED");
            notifyReview(user,"APPROVED");
            return Map.of("matched",true);
        });
    }

    @PostMapping("/user/verification")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void submit(Principal principal, @RequestParam("file") MultipartFile file, @RequestParam(defaultValue="false") boolean consent) throws IOException {
        if (file.isEmpty() || file.getSize()>6*1024*1024)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a photo up to 6 MB.");
        scanner.validateImage(file);
        UUID user = actor(principal);
        UUID version = UUID.randomUUID();
        byte[] image=file.getBytes();
        boolean cloud=consent && scanner.enabled();
        byte[] photo = identity.seal(version, Base64.getEncoder().encodeToString(image));
        transactions.executeWithoutResult(status -> {
            var ready = db.queryForList("""
            select u.id from users u join emergency_profile p on p.user_id=u.id
            where u.id=? and u.date_of_birth is not null and trim(u.full_name)<>'' and p.nid_ciphertext is not null
            for update of u,p
            """, user);
        if (ready.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Save your name, birth date and NID first.");

        if (db.update("""
            insert into identity_review(user_id,version,photo,status,cloud_consent) values (?,?,?,'PENDING',?)
            on conflict(user_id) do update set matched_fields=null,version=excluded.version,cloud_consent=excluded.cloud_consent,photo=excluded.photo,status='PENDING',
                submitted_at=now(),reviewed_by=null,reviewed_at=null
            where identity_review.status in ('REVOKED','DECLINED')
               or (identity_review.status='PENDING' and identity_review.submitted_at < now()-interval '7 days')
            """, user, version, photo,cloud)==0) throw stale();
            audit(user, user, version, "NID_SUBMITTED");
        });
        if (!cloud) return;
        var fields=scanner.compare(image,NidScanner.imageType(image),false,true);
        if (!fields.available()) return;
        transactions.executeWithoutResult(status -> {
            var rows = db.queryForList("""
                select u.full_name,u.date_of_birth,p.nid_ciphertext from identity_review i
                join users u on u.id=i.user_id join emergency_profile p on p.user_id=i.user_id
                where i.version=? and i.status='PENDING' and i.cloud_consent for update of i
                """,version);
            if (rows.isEmpty()) return;
            var row=rows.getFirst();
            var matches=DocumentMatch.identity(fields,(String)row.get("full_name"),
                    LocalDate.parse(row.get("date_of_birth").toString()),identity.open(user,(byte[])row.get("nid_ciphertext")));
            int mask=(matches.get("Name")?1:0)+(matches.get("Birth date")?2:0)+(matches.get("NID")?4:0);
            if (mask==7) {
                db.update("""
                    update identity_review set status='APPROVED',photo=null,matched_fields=7,reviewed_at=now()
                    where version=?
                    """,version);
                audit(user,null,version,"NID_MATCHED");
                notifyReview(user,"APPROVED");
            } else {
                db.update("update identity_review set matched_fields=? where version=?",mask,version);
            }
        });
    }

    @DeleteMapping("/user/verification")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void withdraw(Principal principal) {
        UUID user = actor(principal);
        db.queryForList("delete from identity_review where user_id=? returning version", UUID.class, user)
                .forEach(id -> audit(user,user,id,"NID_WITHDRAWN"));
    }

    @Scheduled(fixedDelay=300000)
    public void expire() {
        db.update("delete from identity_review where status='PENDING' and submitted_at < now()-interval '7 days'");
    }

    @GetMapping("/admin/identities")
    public ResponseEntity<?> queue(Principal principal, @RequestParam(required=false) Integer page,
                                   @RequestParam(defaultValue="false") boolean approved) {
        if (page != null && (page < 0 || page > 100000)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var rows = db.queryForList("""
            select i.version,i.status,u.full_name as "fullName",u.email,u.generated from identity_review i join users u on u.id=i.user_id
            where u.is_enabled and u.id<>? and (i.status='APPROVED' or
                (i.status='PENDING' and i.submitted_at>=now()-interval '7 days'))
              and (? or i.status=?)
            order by i.status desc,i.submitted_at,i.version limit ? offset ?
            """, actor(principal), page == null, approved ? "APPROVED" : "PENDING",
                page == null ? null : 13, page == null ? 0 : page * 12);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(page == null ? rows :
                Map.of("items", rows.subList(0, Math.min(12, rows.size())), "hasMore", rows.size() > 12));
    }

    @PostMapping("/admin/identities/{version}/check")
    public ResponseEntity<?> check(Principal principal, @PathVariable UUID version) {
        UUID admin=actor(principal);
        var row=db.queryForList("""
            select i.matched_fields,i.user_id,i.photo,u.full_name,u.date_of_birth,p.nid_ciphertext from identity_review i
            join users u on i.user_id=u.id join emergency_profile p on p.user_id=i.user_id
            where i.version=? and i.user_id<>? and i.status='PENDING' and i.submitted_at>=now()-interval '7 days'
            """,version,admin).stream().findFirst().orElseThrow(VerificationController::stale);
        UUID owner=(UUID)row.get("user_id");
        String image=identity.open(version,(byte[])row.get("photo"));
        String number=identity.open(owner,(byte[])row.get("nid_ciphertext"));
        LocalDate dob=LocalDate.parse(row.get("date_of_birth").toString());
        int mask=row.get("matched_fields") instanceof Number result ? result.intValue() : 0;
        var fields=Map.of("Name",(mask&1)!=0,"Birth date",(mask&2)!=0,"NID",(mask&4)!=0);
        if (row.get("matched_fields") == null && ocr.enabled()) {
            byte[] bytes=Base64.getDecoder().decode(image);
            fields=DocumentMatch.identity(ocr.read(bytes,NidScanner.imageType(bytes)),(String)row.get("full_name"),dob,number);
        }
        if (db.queryForList("select 1 from identity_review where version=? and status='PENDING'",version).isEmpty()) throw stale();
        audit(owner,admin,version,"NID_OPENED");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of(
            "image","data:image/"+(image.startsWith("iVBOR")?"png":"jpeg")+";base64,"+image,
            "number",number,"birth",dob,"fields",fields));
    }

    public record Decision(String status, Boolean detailsConfirmed) {}

    @PutMapping("/admin/identities/{version}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void decide(Principal principal,@PathVariable UUID version,@RequestBody Decision decision) {
        UUID admin=actor(principal);
        String next=decision.status();
        if (next==null || !Set.of("APPROVED","DECLINED","REVOKED").contains(next)
                || ("APPROVED".equals(next) && !Boolean.TRUE.equals(decision.detailsConfirmed())))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Confirm that the saved details match the submitted document.");
        var owners=db.queryForList("""
            update identity_review set status=?,photo=null,reviewed_by=?,reviewed_at=now()
            where version=? and user_id<>? and status=? and
                (?='REVOKED' or (submitted_at>=now()-interval '7 days' and exists(
                    select 1 from responder_document_audit where media_id=? and actor_id=? and action='NID_OPENED')))
            returning user_id
            """,UUID.class,next,admin,version,admin,"REVOKED".equals(next)?"APPROVED":"PENDING",next,version,admin);
        if (owners.isEmpty()) throw stale();
        audit(owners.getFirst(),admin,version,"NID_"+next);
        notifyReview(owners.getFirst(), next);
    }

    private void notifyReview(UUID owner, String status) {
        notifications.accountUpdate(owner, "identity", "Identity review updated", switch (status) {
            case "APPROVED" -> "Your ID details have been checked.";
            case "REVOKED" -> "Your verification has been removed. Review your profile.";
            default -> "Your ID could not be verified. Check your details and try again.";
        });
    }

    @PostMapping("/responder-application/submit")
    public ResponderApplicationService.Application submitCredential(Principal principal,
            @jakarta.validation.Valid @RequestBody ResponderApplicationService.Request request,
            @RequestParam UUID version, @RequestParam(defaultValue="false") boolean manual) throws IOException {
        UUID user = actor(principal);
        String name = db.queryForObject("select full_name from users where id=?",String.class,user);
        if (!manual) {
            var content = documents.read(user,user,false);
            if (!version.equals(content.id())) throw stale();
            var app = new ResponderApplicationService.Application(user,request.responderType(),
                    request.badgeNumber().strip().toUpperCase(Locale.ROOT),request.branchName().strip(),
                    request.address(),request.workLatitude(),request.workLongitude(),"DRAFT",null,null);
            boolean cloud = Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select 1 from responder_documents where user_id=? and media_id=?
                    and cloud_consent and field_comparison_consent and expires_at>now())
                    """, Boolean.class,user,version));
            var checks = scanner.compareStaff(content.bytes(),content.type(),app,name,cloud);
            if (checks.isEmpty()) checks = DocumentMatch.credential(ocr.read(content.bytes(),content.type()),app,name);
            if (checks.size()!=4 || checks.containsValue(false))
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"Credential did not match.");
        }
        return applications.submitChecked(user,request,version,name,!manual);
    }

    @PostMapping("/admin/responder-applications/{id}/check")
    public ResponseEntity<?> credential(Principal principal,@PathVariable UUID id,@RequestParam UUID version) throws IOException {
        var app=applications.find(id).filter(a->"PENDING".equals(a.status())).orElseThrow(VerificationController::stale);
        var doc=documents.find(id).filter(d->version.equals(d.id())).orElseThrow(VerificationController::stale);
        String name=db.queryForObject("select full_name from users where id=?",String.class,id);
        var content=documents.read(id,actor(principal),true);
        if (!version.equals(content.id())) throw stale();
        record Consent(boolean cloud, boolean fields) {}
        var consent = db.query("""
                select cloud_consent, field_comparison_consent from responder_documents
                where user_id=? and media_id=? and expires_at>now()
                """, (row, index) -> new Consent(row.getBoolean(1), row.getBoolean(2)), id, version)
                .stream().findFirst().orElseThrow(VerificationController::stale);

        var checks = scanner.compareStaff(content.bytes(), doc.type(), app, name, consent.cloud() && consent.fields());
        if (checks.isEmpty()) {
            // Older uploads only authorized sending the document itself.
            var fields = consent.cloud() && !consent.fields()
                    ? scanner.compare(content.bytes(), doc.type(), true, true) : NidScanner.Fields.EMPTY;
            if (!fields.available()) fields = ocr.read(content.bytes(), doc.type());
            checks = DocumentMatch.credential(fields, app, name);
        }
        if (documents.find(id).filter(d->version.equals(d.id())).isEmpty()
                || applications.find(id).filter(app::equals).isEmpty()
                || !Objects.equals(name, db.queryForObject("select full_name from users where id=?", String.class, id))) throw stale();
        audit(id,actor(principal),version,"FIELDS_CHECKED");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(checks);
    }

    private void audit(UUID user,UUID reviewer,UUID version,String action) {
        db.update("insert into responder_document_audit(user_id,actor_id,media_id,action) values (?,?,?,?)",user,reviewer,version,action);
    }
}
