package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class SosEvidenceService {
    public record Attachment(UUID id, String reference, boolean sharedWithResponders, boolean publicAllowed,
                             boolean voiceTrigger, boolean publicReport, String contentType, UUID reportId, boolean mine) {}
    private final JdbcTemplate db;
    private final AlertRepository alerts;
    private final AlertResponderRepository responders;
    private final StoredMediaService media;

    public record Workspace(List<Attachment> files, boolean owner, boolean canEdit) {}

    public List<Attachment> list(UUID alertId, UUID user) {
        return workspace(alertId, user).files();
    }

    public Workspace workspace(UUID alertId, UUID user) {
        var alert = alerts.findById(alertId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        boolean owner = alert.getUserId().equals(user);
        String role = db.queryForObject("select role from users where id=? and is_enabled", String.class, user);
        boolean staff = "ADMIN".equals(role);
        boolean assigned = "RESPONDER".equals(role) && responders.findByAlertIdAndResponderId(alertId, user)
                .map(item -> switch (item.getStatus()) {
                    case ACCEPTED, EN_ROUTE, ARRIVED, RESOLVED -> true;
                    default -> false;
                }).orElse(false);
        if (!owner && !staff && !assigned) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var files = db.query("""
                select m.id, m.extension, e.shared_with_responders, e.public_allowed, e.voice_trigger,
                    exists(select 1 from incident_reports r where r.alert_id=e.alert_id and r.user_id=?
                        and r.visibility='public'), m.content_type, null::uuid, m.owner=?, e.created_at
                from sos_evidence e join stored_media m on m.id=e.media_id
                where e.alert_id = ? and (? or e.shared_with_responders)
                union all
                select m.id, m.extension, true, e.public_allowed, false, r.visibility='public',
                    m.content_type, r.id, e.uploader_id=?, e.uploaded_at
                from incident_reports r join report_evidence e on e.report_id=r.id
                join stored_media m on e.file_url='/api/media/' || m.id || '.' || m.extension
                where r.alert_id=? and r.user_id=? and not exists (
                    select 1 from sos_evidence s where s.alert_id=r.alert_id and s.media_id=m.id)
                order by 10, 1
                """, (row, i) -> {
                    UUID id = row.getObject(1, UUID.class);
                    return new Attachment(id, "/api/media/" + id + "." + row.getString(2), row.getBoolean(3),
                            row.getBoolean(4), row.getBoolean(5), row.getBoolean(6), row.getString(7),
                            row.getObject(8, UUID.class), row.getBoolean(9));
                }, alert.getUserId(), user, alertId, owner || staff, user, alertId, alert.getUserId());
        return new Workspace(files, owner, owner || assigned);
    }

    @Transactional
    public Attachment attach(UUID alertId, UUID user, String reference) {
        requireContributor(alertId, user);
        var file = media.find(reference).filter(item -> item.owner().equals(user))
                .flatMap(item -> media.findById(item.id(), StoredMediaService.Scope.EVIDENCE, true))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        for (var existing : list(alertId, user)) {
            if (existing.id().equals(file.id())) return existing;
        }
        if (file.sizeBytes() == null || file.sizeBytes() > StoredMediaService.EVIDENCE_LIMIT)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a file up to 5 MB.");
        requireSpace(alertId);
        db.update("""
                insert into sos_evidence(alert_id, media_id, shared_with_responders) values (?, ?, true)
                on conflict(alert_id, media_id) do nothing
                """, alertId, file.id());
        return list(alertId,user).stream().filter(item -> item.id().equals(file.id())).findFirst().orElseThrow();
    }

    // Both manual and automatic uploads hold the alert lock before counting.
    private void requireSpace(UUID alertId) {
        Integer count = db.queryForObject("select count(*) from sos_evidence where alert_id=?", Integer.class, alertId);
        if (count != null && count >= StoredMediaService.MAX_CASE_FILES)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This SOS already has two attachments.");
    }

    @Transactional
    public void visibility(UUID alertId, UUID user, UUID file, boolean allow) {
        requireContributor(alertId,user);
        // Store the owner's choice now. Media access still requires a linked public report.
        int updated = db.update("""
                update sos_evidence set public_allowed=? where alert_id=? and media_id=?
                and exists(select 1 from stored_media m where m.id=? and m.owner=?)
                """, allow,alertId,file,file,user);
        if (updated == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    public static final int MAX_TRIGGER_BYTES = 20 * 16000 * 2 + 44;

    @Transactional(rollbackFor = IOException.class)
    public void trigger(UUID alertId, UUID user, UUID requestId, byte[] bytes) throws IOException {
        var alert = alerts.lockById(alertId).filter(item -> item.getUserId().equals(user)
                && java.util.Set.of("voice","motion","manual").contains(item.getTriggerMethod()) && requestId.equals(item.getClientRequestId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (Boolean.TRUE.equals(db.queryForObject(
                "select trigger_audio_received from alerts where id=?", Boolean.class, alert.getId()))) return;
        if (bytes.length == 0 || bytes.length > MAX_TRIGGER_BYTES)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid trigger clip size.");
        requireSpace(alertId);
        var file = media.storeTriggerAudio(user, bytes);
        db.update("""
                insert into sos_evidence(alert_id, media_id, shared_with_responders, voice_trigger)
                values (?, ?, true, ?)
                """, alertId,file.id(),"voice".equalsIgnoreCase(alert.getTriggerMethod()));
        db.update("update alerts set trigger_audio_received=true where id=?",alertId);
    }

    @Transactional
    public void remove(UUID alertId, UUID user, UUID mediaId) {
        requireContributor(alertId, user);
        if (db.update("""
                delete from sos_evidence where alert_id=? and media_id=?
                and exists(select 1 from stored_media m where m.id=? and m.owner=?)
                """, alertId, mediaId, mediaId, user) == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private void requireContributor(UUID alertId, UUID user) {
        var alert = alerts.lockById(alertId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (alert.getUserId().equals(user)) return;
        if (!Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from alert_responders ar join users u on u.id=ar.responder_id
                where ar.alert_id=? and u.id=? and u.role='RESPONDER' and u.is_enabled
                and ar.status in ('ACCEPTED','EN_ROUTE','ARRIVED','RESOLVED'))
                """, Boolean.class, alertId, user))) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
}
