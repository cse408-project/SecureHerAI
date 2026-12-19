package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SosEvidenceServiceTest {
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final AlertRepository alerts = mock(AlertRepository.class);
    private final StoredMediaService media = mock(StoredMediaService.class);
    private final SosEvidenceService service = new SosEvidenceService(db, alerts, mock(AlertResponderRepository.class), media);
    private final UUID owner = UUID.randomUUID(), id = UUID.randomUUID(), request = UUID.randomUUID();

    @Test
    void linkedReportFilesAndSosFilesShareOneListWithoutExposingPrivateFiles() throws Exception {
        try (var connection = java.sql.DriverManager.getConnection("jdbc:h2:mem:" + id + ";MODE=PostgreSQL")) {
            var database = new JdbcTemplate(new org.springframework.jdbc.datasource.SingleConnectionDataSource(connection,true));
            database.execute("create table users(id uuid, role varchar, is_enabled boolean)");
            database.execute("create table alerts(id uuid, user_id uuid)");
            database.execute("create table stored_media(id uuid, extension varchar, content_type varchar, owner uuid)");
            database.execute("create table incident_reports(id uuid, alert_id uuid, user_id uuid, visibility varchar)");
            database.execute("create table sos_evidence(alert_id uuid, media_id uuid, shared_with_responders boolean, public_allowed boolean, voice_trigger boolean, created_at timestamp)");
            database.execute("create table report_evidence(report_id uuid, uploader_id uuid, file_url varchar, public_allowed boolean, uploaded_at timestamp)");
            var report = UUID.randomUUID();
            var first = UUID.randomUUID();
            var second = UUID.randomUUID();
            database.update("insert into users values (?, 'USER', true)",owner);
            database.update("insert into alerts values (?, ?)",id,owner);
            database.update("insert into incident_reports values (?,?,?,'private')",report,id,owner);
            database.update("insert into stored_media values (?,'m4a','audio/mp4',?), (?,'mp4','video/mp4',?)",first,owner,second,owner);
            database.update("insert into sos_evidence values (?,?,true,false,true,now())",id,first);
            database.update("insert into report_evidence values (?,?,?,false,now())",report,owner,"/api/media/"+second+".mp4");
            var alert = new Alert();
            alert.setUserId(owner);
            when(alerts.findById(id)).thenReturn(Optional.of(alert));
            var repository = mock(AlertResponderRepository.class);
            var storage = new StoredMediaService(database, repository, ".", "", "", "", "", "", "", "local", "fixture-signing-key");
            var files = new SosEvidenceService(database,alerts,repository,storage).list(id,owner);
            assertEquals(2, files.size());
            assertTrue(files.stream().anyMatch(f -> f.mine() && f.voiceTrigger() && first.equals(f.id())));
            assertTrue(files.stream().anyMatch(f -> f.mine() && report.equals(f.reportId()) && second.equals(f.id())));
            assertEquals(1, storage.linkedSosFiles(report,owner,true,false).size());
            var stranger = UUID.randomUUID();
            assertTrue(storage.linkedSosFiles(report,stranger,false,false).isEmpty());
            database.update("update incident_reports set visibility='public'");
            assertTrue(storage.linkedSosFiles(report,stranger,false,false).isEmpty());
            database.update("update sos_evidence set public_allowed=true");
            assertEquals(1,storage.linkedSosFiles(report,stranger,false,false).size());
        }
    }

    @Test
    void onlyTheMatchingTriggerRequestCanAttachOnce() throws Exception {
        var alert = mock(Alert.class);
        when(alerts.lockById(id)).thenReturn(Optional.of(alert));
        when(alert.getUserId()).thenReturn(owner);
        when(alert.getId()).thenReturn(id);
        when(alert.getClientRequestId()).thenReturn(request);
        var bytes = new byte[] {1,2,3};
        when(alert.getTriggerMethod()).thenReturn("text");
        assertThrows(ResponseStatusException.class, () -> service.trigger(id, owner, request, bytes));
        when(alert.getTriggerMethod()).thenReturn("voice");
        assertThrows(ResponseStatusException.class, () -> service.trigger(id, owner, UUID.randomUUID(), bytes));
        assertThrows(ResponseStatusException.class, () -> service.trigger(id, UUID.randomUUID(), request, bytes));
        verifyNoInteractions(media);
        when(db.queryForObject(anyString(), eq(Boolean.class), eq(id))).thenReturn(false,true);
        when(media.storeTriggerAudio(owner,bytes)).thenReturn(
                new StoredMediaService.Media(UUID.randomUUID(),owner,"audio/wav","wav","local"));
        service.trigger(id,owner,request,bytes);
        service.trigger(id,owner,request,bytes);
        verify(media,times(1)).storeTriggerAudio(owner,bytes);
        verify(db).update("update alerts set trigger_audio_received=true where id=?", id);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"manual", "motion"})
    void acceptsTwentySecondsWithoutFlaggingAsVoice(String method) throws Exception {
        var alert = mock(Alert.class);
        when(alerts.lockById(id)).thenReturn(Optional.of(alert));
        when(alert.getUserId()).thenReturn(owner);
        when(alert.getId()).thenReturn(id);
        when(alert.getClientRequestId()).thenReturn(request);
        when(alert.getTriggerMethod()).thenReturn(method);
        var bytes = new byte[20 * 16000 * 2 + 44];
        assertThrows(ResponseStatusException.class, () -> service.trigger(id,owner,request,new byte[bytes.length+1]));
        var fileId = UUID.randomUUID();
        when(media.storeTriggerAudio(owner,bytes)).thenReturn(
            new StoredMediaService.Media(fileId,owner,"audio/wav","wav","local"));
        service.trigger(id,owner,request,bytes);
        verify(db).update(contains("insert into sos_evidence"),eq(id),eq(fileId),eq(false));
    }

    @Test
    void fullAlertRejectsAnotherClipBeforeWritingStorage() {
        var alert = mock(Alert.class);
        var request = UUID.randomUUID();
        when(alerts.lockById(id)).thenReturn(Optional.of(alert));
        when(alert.getUserId()).thenReturn(owner);
        when(alert.getId()).thenReturn(id);
        when(alert.getClientRequestId()).thenReturn(request);
        when(alert.getTriggerMethod()).thenReturn("voice");
        when(db.queryForObject(contains("count(*)"), eq(Integer.class), eq(id))).thenReturn(2);
        var error = assertThrows(ResponseStatusException.class, () -> service.trigger(id,owner,request,new byte[100]));
        assertEquals(409, error.getStatusCode().value());
        verifyNoInteractions(media);
    }

    @Test
    void ownerCanChooseVisibilityBeforeLinkingAReport() {
        var alert = mock(Alert.class);
        when(alerts.lockById(id)).thenReturn(Optional.of(alert));
        when(alert.getUserId()).thenReturn(owner);
        var file = UUID.randomUUID();
        when(db.update(contains("update sos_evidence"),anyBoolean(),eq(id),eq(file),eq(file),eq(owner))).thenReturn(1);
        service.visibility(id,owner,file,true);
        service.visibility(id,owner,file,false);
        verify(db).update(contains("update sos_evidence"),eq(true),eq(id),eq(file),eq(file),eq(owner));
        verify(db).update(contains("update sos_evidence"),eq(false),eq(id),eq(file),eq(file),eq(owner));
        assertThrows(ResponseStatusException.class, () -> service.visibility(id,owner,UUID.randomUUID(),true));
        assertThrows(ResponseStatusException.class, () -> service.visibility(id,UUID.randomUUID(),file,true));
    }

    @Test
    void roleAloneDoesNotGiveRespondersAccess() {
        var viewer = UUID.randomUUID();
        var alert = mock(Alert.class);
        when(alerts.findById(id)).thenReturn(Optional.of(alert));
        when(alert.getUserId()).thenReturn(owner);
        when(db.queryForObject(anyString(),eq(String.class),eq(viewer))).thenReturn("RESPONDER","ADMIN");
        assertThrows(ResponseStatusException.class, () -> service.list(id,viewer));
        assertTrue(service.list(id,viewer).isEmpty());
        assertThrows(ResponseStatusException.class, () -> service.visibility(id,viewer,UUID.randomUUID(),true));
    }
}
