package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CancelledAlertService {
    private final AlertRepository alerts;
    private final UserRepository users;
    private final StoredMediaService media;
    private final JdbcTemplate db;

    @Transactional
    public void delete(UUID id, UUID owner) {
        users.lockById(owner).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        var alert = alerts.lockById(id).filter(item -> owner.equals(item.getUserId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (alert.getStatus() != AlertStatus.DELETED || alert.getCanceledAt() == null)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only cancelled alerts can be deleted.");
        if (Boolean.TRUE.equals(db.queryForObject(
                "select exists(select 1 from incident_reports where alert_id=?)", Boolean.class, id)))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Delete the linked report first.");

        var files = db.queryForList("""
                select m.id from stored_media m where m.storage_scope='EVIDENCE' and (
                    exists(select 1 from sos_evidence s where s.alert_id=? and s.media_id=m.id)
                    or exists(select 1 from alerts a where a.id=? and a.audio_recording='/api/media/' || m.id || '.' || m.extension))
                order by m.id for update
                """, UUID.class, id, id);
        if (alert.getClientRequestId() != null) {
            db.update("insert into deleted_sos_requests (user_id,request_id,expires_at) values (?,?,?)",
                    owner, alert.getClientRequestId(), OffsetDateTime.now().plusHours(25));
        }
        db.update("delete from notification_jobs where alert_id=?", id);
        db.update("delete from notifications where alert_id=?", id);
        // Paths, invitations, delivery, contact access and evidence links cascade from alerts.
        if (db.update("delete from alerts where id=? and user_id=?", id, owner) != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        files.forEach(media::removeUnusedEvidence);
    }

    public void rejectReplay(UUID owner, UUID requestId) {
        if (Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from deleted_sos_requests where user_id=? and request_id=?)
                """, Boolean.class, owner, requestId)))
            throw new ResponseStatusException(HttpStatus.GONE, "This cancelled alert was deleted.");
    }

    @Scheduled(fixedDelay = 3600000)
    public void expire() {
        db.update("delete from deleted_sos_requests where expires_at <= current_timestamp");
    }
}
