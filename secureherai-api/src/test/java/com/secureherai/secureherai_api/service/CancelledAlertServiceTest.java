package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.web.server.ResponseStatusException;

import java.sql.DriverManager;
import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CancelledAlertServiceTest {
    @Test
    void removesOnlyCancelledOwnedCaseAndExclusiveFilesAndRejectsDelayedRetry() throws Exception {
        var id = UUID.randomUUID();
        var owner = UUID.randomUUID();
        var stranger = UUID.randomUUID();
        var request = UUID.randomUUID();
        var shared = UUID.randomUUID();
        var recording = UUID.randomUUID();
        var users = mock(UserRepository.class);
        var alerts = mock(AlertRepository.class);
        var alert = new Alert();
        alert.setUserId(owner);
        alert.setStatus(AlertStatus.ACTIVE);
        alert.setClientRequestId(request);
        when(users.lockById(any())).thenReturn(Optional.of(new User()));
        when(alerts.lockById(id)).thenReturn(Optional.of(alert));
        try (var connection = DriverManager.getConnection("jdbc:h2:mem:" + id + ";MODE=PostgreSQL")) {
            var db = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            db.execute("create table alerts(id uuid primary key, user_id uuid, audio_recording varchar)");
            db.execute("create table deleted_sos_requests(user_id uuid, request_id uuid, expires_at timestamp with time zone)");
            db.execute("create table stored_media(id uuid primary key, storage_scope varchar, extension varchar)");
            db.execute("create table users(profile_picture varchar)");
            db.execute("create table favorite_places(img_url varchar)");
            db.execute("create table report_evidence(file_url varchar)");
            db.execute("create table incident_reports(alert_id uuid)");
            db.execute("create table notifications(alert_id uuid)");
            db.execute("create table notification_jobs(alert_id uuid)");
            db.execute("create table sos_evidence(alert_id uuid references alerts(id) on delete cascade, media_id uuid)");
            db.update("insert into alerts values (?,?,null)", id, owner);
            db.update("insert into stored_media values (?,'EVIDENCE','mp4'), (?,'EVIDENCE','wav')", shared, recording);
            db.update("insert into sos_evidence values (?,?), (?,?)", id, shared, id, recording);
            db.update("insert into report_evidence values (?)", "/api/media/"+shared+".mp4");
            db.update("insert into notifications values (?)", id);
            db.update("insert into notification_jobs values (?)", id);
            var storage = new StoredMediaService(db, mock(AlertResponderRepository.class), ".", "", "", "", "", "", "", "local", "test-key");
            var service = new CancelledAlertService(alerts,users,storage,db);
            assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class, () -> service.delete(id, owner)).getStatusCode());
            alert.setStatus(AlertStatus.DELETED);
            alert.setCanceledAt(LocalDateTime.now());
            assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class, () -> service.delete(id,stranger)).getStatusCode());
            db.update("insert into incident_reports values (?)", id);
            assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class, () -> service.delete(id,owner)).getStatusCode());
            db.update("delete from incident_reports");
            service.rejectReplay(owner, request);
            service.delete(id,owner);
            assertEquals(shared, db.queryForObject("select id from stored_media", UUID.class));
            for (String table : new String[]{"alerts","sos_evidence","notifications","notification_jobs"})
                assertEquals(0,db.queryForObject("select count(*) from " + table, Integer.class));
            assertEquals(HttpStatus.GONE, assertThrows(ResponseStatusException.class, () -> service.rejectReplay(owner,request)).getStatusCode());
            service.rejectReplay(owner, UUID.randomUUID());
        }
    }
}
