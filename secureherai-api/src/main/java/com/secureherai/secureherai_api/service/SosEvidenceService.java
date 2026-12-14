package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class SosEvidenceService {
    public record Attachment(UUID id, String reference, boolean sharedWithResponders) {}
    private final JdbcTemplate db;
    private final AlertRepository alerts;
    private final AlertResponderRepository responders;
    private final StoredMediaService media;

    public List<Attachment> list(UUID alertId, UUID user) {
        var alert = alerts.findById(alertId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        boolean owner = alert.getUserId().equals(user);
        if (!owner && (!alert.getStatus().isAlertOngoing()
                || !responders.findByAlertIdAndResponderId(alertId, user).map(item -> switch (item.getStatus()) {
                    case ACCEPTED, EN_ROUTE, ARRIVED -> true;
                    default -> false;
                }).orElse(false))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return db.query("""
                select m.id, m.extension, e.shared_with_responders from sos_evidence e
                join stored_media m on m.id = e.media_id where e.alert_id = ? and (? or e.shared_with_responders)
                order by e.created_at, m.id
                """, (row, i) -> {
                    UUID id = row.getObject(1, UUID.class);
                    return new Attachment(id, "/api/media/" + id + "." + row.getString(2), row.getBoolean(3));
                }, alertId, owner);
    }

    @Transactional
    public Attachment attach(UUID alertId, UUID user, String reference, boolean shared) {
        requireOwner(alertId, user);
        var file = media.find(reference).filter(item -> item.owner().equals(user))
                .flatMap(item -> media.findById(item.id(), StoredMediaService.Scope.EVIDENCE, true))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        db.update("""
                insert into sos_evidence(alert_id, media_id, shared_with_responders) values (?, ?, ?)
                on conflict(alert_id, media_id) do update set shared_with_responders = excluded.shared_with_responders
                """, alertId, file.id(), shared);
        return new Attachment(file.id(), reference, shared);
    }

    @Transactional
    public void remove(UUID alertId, UUID user, UUID mediaId) {
        requireOwner(alertId, user);
        db.update("delete from sos_evidence where alert_id = ? and media_id = ?", alertId, mediaId);
    }

    private void requireOwner(UUID alertId, UUID user) {
        alerts.lockById(alertId).filter(alert -> alert.getUserId().equals(user))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }
}
