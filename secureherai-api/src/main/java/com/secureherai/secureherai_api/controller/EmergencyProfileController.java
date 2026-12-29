package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.AlertLocationService;
import com.secureherai.secureherai_api.service.EmergencyIdentity;
import com.secureherai.secureherai_api.service.NidScanner;
import com.secureherai.secureherai_api.service.LocalDocumentOcr;
import org.springframework.web.multipart.MultipartFile;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class EmergencyProfileController {
    private final NidScanner scanner;
    private final LocalDocumentOcr ocr;
    private final JdbcTemplate db;
    private final EmergencyIdentity identity;
    private final AlertLocationService locations;

    public EmergencyProfileController(JdbcTemplate db, EmergencyIdentity identity, AlertLocationService locations, NidScanner scanner, LocalDocumentOcr ocr) {
        this.ocr = ocr;
        this.scanner = scanner;
        this.db = db;
        this.identity = identity;
        this.locations = locations;
    }

    public record Home(@NotNull UUID placeId) {}
    public record Profile(@Size(max = 3) String bloodGroup, @Size(max = 500) String allergies,
                          @Size(max = 1000) String medicalNotes, @Size(max = 17) String nid, Boolean removeNid) {}

    @GetMapping("/user/safety-setup")
    public Map<String, Object> setup(Principal principal) {
        return db.queryForMap("""
                select p.home_id as "homeId", f.place_name as "homeName", p.reviewed_at is not null as reviewed,
                    u.is_verified as "emailVerified", coalesce(trim(u.phone),'') <> '' as "hasPhone",
                    coalesce(s.setup_step,1) as step, coalesce(s.voice_phrase_set,false) as "voiceConfigured",
                    coalesce(s.push_notifications,false) as "pushEnabled", coalesce(s.sms_alerts,false) as "textsEnabled",
                    exists(select 1 from trusted_contacts where user_id=u.id and trim(phone) <> '') as "hasContact",
                    exists(select 1 from trusted_contacts where user_id=u.id and sms_enabled and
                        regexp_replace(phone,'[[:space:]()-]','','g') ~ '^([+]?88)?01[3-9][0-9]{8}$') as "hasTextRecipient"
                from users u left join settings s on s.user_id=u.id
                left join emergency_profile p on p.user_id=u.id
                left join favorite_places f on f.id=p.home_id and f.user_id=u.id where u.id=?
                """, UUID.fromString(principal.getName()));
    }

    public record Progress(@NotNull @Min(0) @Max(3) Integer step) {}

    @PutMapping("/user/safety-setup")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void progress(Principal principal, @Valid @RequestBody Progress change) {
        int saved = db.update("""
                insert into settings (id, user_id, email_alerts, sms_alerts, push_notifications, sos_keyword,
                                      setup_step, created_at, updated_at)
                select gen_random_uuid(), id, coalesce(email_alerts,true), coalesce(sms_alerts,true),
                       coalesce(push_notifications,true), 'help', ?, now(), now() from users where id=?
                on conflict (user_id) do update set setup_step=excluded.setup_step, updated_at=now()
                """, change.step(), UUID.fromString(principal.getName()));
        if (saved == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Account unavailable.");
    }

    @PutMapping("/user/safety-setup/home")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void home(Principal principal, @Valid @RequestBody Home request) {
        int saved = db.update("""
                insert into emergency_profile(user_id, home_id)
                select user_id, id from favorite_places where user_id=? and id=? and trim(place_name) <> ''
                and latitude between -90 and 90 and longitude between -180 and 180
                on conflict(user_id) do update set home_id=excluded.home_id
                """, UUID.fromString(principal.getName()), request.placeId());
        if (saved == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Saved place unavailable.");
    }

    private Map<String, Object> details(UUID owner) {
        return db.queryForMap("""
                select u.full_name as "fullName", case when u.profile_picture like '/api/media/%'
                        then u.profile_picture end as "profilePicture", u.phone, u.email,
                        to_char(u.date_of_birth, 'YYYY-MM-DD') as "dateOfBirth",
                    p.blood_group as "bloodGroup", p.allergies, p.medical_notes as "medicalNotes",
                    p.nid_suffix as "nidSuffix", v.identity_verified as "identityVerified",
                    v.responder_verified as "responderVerified"
                from users u join verification_status v on v.id=u.id left join emergency_profile p on p.user_id=u.id where u.id=?
                """, owner);
    }

    @GetMapping("/user/emergency-profile")
    public ResponseEntity<?> profile(Principal principal) {
        var result = details(UUID.fromString(principal.getName()));
        result.put("nidAvailable", identity.available());
        result.put("cloudScan",scanner.enabled());
        result.put("localScan",ocr.enabled());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }

    @PostMapping(value = "/user/emergency-profile/scan", consumes = "multipart/form-data")
    public ResponseEntity<?> scan(@RequestParam("file") MultipartFile file, @RequestParam(defaultValue="false") boolean consent) throws java.io.IOException {
        if (!identity.available()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "NID storage is unavailable.");
        if (!ocr.enabled()) return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("nid", scanner.scan(file,consent)));
        scanner.validateImage(file);
        byte[] bytes=file.getBytes();
        String type=NidScanner.imageType(bytes);
        String number=scanner.compare(bytes,type,false,consent).nid();
        if (number.isEmpty()) number=ocr.read(bytes,type).nid();
        if (number.isEmpty()) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT,"No clear number returned. Enter it manually.");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("nid",number));
    }

    @PutMapping("/user/emergency-profile")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void save(Principal principal, @Valid @RequestBody Profile request) {
        UUID owner = UUID.fromString(principal.getName());
        String blood = request.bloodGroup();
        if (blood != null && !Set.of("", "A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-").contains(blood))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid blood group.");
        String nid = request.nid();
        boolean replace = nid != null && !nid.isBlank();
        if (replace && (Boolean.TRUE.equals(request.removeNid()) || !nid.matches("[0-9]{10}|[0-9]{13}|[0-9]{17}")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid NID.");
        db.update("""
                insert into emergency_profile(user_id, blood_group, allergies, medical_notes, reviewed_at)
                values(?, nullif(?, ''), nullif(trim(?), ''), nullif(trim(?), ''), now())
                on conflict(user_id) do update set blood_group=excluded.blood_group, allergies=excluded.allergies,
                    medical_notes=excluded.medical_notes, reviewed_at=excluded.reviewed_at
                """, owner, blood, request.allergies(), request.medicalNotes());
        if (replace || Boolean.TRUE.equals(request.removeNid())) {
            db.update("update emergency_profile set nid_ciphertext=?, nid_suffix=? where user_id=?",
                    replace ? identity.seal(owner, nid) : null, replace ? nid.substring(nid.length() - 4) : null, owner);
        }
    }

    @GetMapping("/responder/alerts/{alertId}/emergency-profile")
    @Transactional
    public ResponseEntity<?> emergency(Principal principal, @PathVariable UUID alertId,
                                       @RequestParam(defaultValue = "false") boolean revealNid) {
        UUID responder = UUID.fromString(principal.getName());
        var alert = db.queryForList("""
                select a.user_id, a.latitude, a.longitude, a.triggered_at as "triggeredAt",
                    a.location_observed_at as "observedAt", a.address
                from alerts a join alert_responders ar on ar.alert_id=a.id
                join responders r on r.user_id=ar.responder_id and r.is_active
                join users u on u.id=r.user_id and u.is_enabled and u.role='RESPONDER'
                where a.id=? and r.user_id=? and a.status='ACTIVE' and ar.status in ('ACCEPTED','EN_ROUTE','ARRIVED')
                for share of a, ar, r
                """, alertId, responder).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No active assignment."));
        UUID owner = (UUID) alert.remove("user_id");
        var result = details(owner);
        result.put("trigger", alert);
        result.put("current", locations.current(alertId, owner).orElse(null));
        result.put("contacts", db.queryForList("""
                select name, phone, relationship, email from trusted_contacts where user_id=? order by created_at
                """, owner));
        result.put("places", db.queryForList("""
                select f.place_name as name, f.address, f.latitude, f.longitude, coalesce(f.id=p.home_id,false) as home
                from favorite_places f left join emergency_profile p on p.user_id=f.user_id
                where f.user_id=? order by home desc, f.place_name
                """, owner));
        if (revealNid && result.get("nidSuffix") != null) {
            byte[] value = db.queryForObject("select nid_ciphertext from emergency_profile where user_id=?", byte[].class, owner);
            if (value != null) result.put("nid", identity.open(owner, value));
        }
        db.update("insert into emergency_profile_access(alert_id, responder_id, revealed_nid) values(?,?,?)",
                alertId, responder, result.containsKey("nid"));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }
}
