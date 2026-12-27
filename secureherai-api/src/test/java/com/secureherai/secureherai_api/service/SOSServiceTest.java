package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.NotificationJobRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.secureherai.secureherai_api.entity.AlertResponder;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import org.springframework.web.server.ResponseStatusException;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SOSServiceTest {
    @Mock AlertRepository alerts;
    @Mock AlertResponderRepository assignments;
    @Mock ResponderRepository staff;
    @Mock NotificationService notifications;
    @Mock UserRepository users;
    @Mock NotificationJobRepository jobs;
    @Mock SettingsService settings;
    @Mock CancelledAlertService cancelledAlerts;
    @InjectMocks SOSService service;
    private final UUID user = UUID.randomUUID();
    private final UUID attempt = UUID.randomUUID();

    @Test
    void createsAlertWithoutLocationAndQueuesDelivery() {
        when(users.lockById(user)).thenReturn(Optional.of(new User()));
        when(alerts.save(any())).thenAnswer(invocation -> {
            Alert alert = invocation.getArgument(0);
            alert.setId(UUID.randomUUID());
            return alert;
        });

        Alert result = service.createManualAlert(user, attempt, null);

        assertEquals(attempt, result.getClientRequestId());
        assertNull(result.getLatitude());
        assertNull(result.getLongitude());
        verify(jobs).queueSosDelivery(result.getId());
    }

    @Test
    void deviceVoiceRetriesUseOneRequestAndRejectExpiredTriggers() {
        Alert existing = new Alert();
        when(users.lockById(user)).thenReturn(Optional.of(new User()));
        when(alerts.findByUserIdAndClientRequestId(user, attempt)).thenReturn(Optional.of(existing));
        assertSame(existing, service.createDeviceVoiceAlert(user, attempt, null, java.util.List.of(), System.currentTimeMillis()));
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> service.createDeviceVoiceAlert(user, attempt, null, java.util.List.of(), 1L));
        verifyNoInteractions(jobs);
    }

    @Test
    void retriesReturnExistingAlertWithoutEnqueuingAgain() {
        Alert existing = new Alert();
        when(users.lockById(user)).thenReturn(Optional.of(new User()));
        when(alerts.findByUserIdAndClientRequestId(user, attempt)).thenReturn(Optional.of(existing));

        assertSame(existing, service.createManualAlert(user, attempt, null));
        verifyNoInteractions(jobs);
        verify(alerts, never()).save(any());
    }

    @Test
    void alertCanBeCancelledBeforeAnyResponderAccepts() {
        Alert waiting = new Alert();
        UUID id = UUID.randomUUID();
        waiting.setUserId(user);
        waiting.setStatus(com.secureherai.secureherai_api.enums.AlertStatus.WAITING);
        when(alerts.lockById(id)).thenReturn(Optional.of(waiting));
        when(alerts.save(waiting)).thenReturn(waiting);

        assertNotNull(service.cancelAlert(id, user).getCanceledAt());
        assertFalse(waiting.getStatus().isAlertOngoing());
        assertSame(waiting, service.cancelAlert(id, user));
        verify(alerts).save(waiting);
    }

    @Test
    void accidentalPhraseSubstringDoesNotTrigger() {
        when(settings.getSosKeyword(user)).thenReturn("help");

        assertNull(service.processVoiceTranscript(user, attempt, "I don't need help.", null));
        verifyNoInteractions(alerts, jobs);
    }

    @Test
    void phraseMatchingRetainsBanglaMarksAndNormalizesPunctuation() {
        assertEquals("help me", SOSService.normalizePhrase("  Help me! "));
        String bangla = "\u0986\u09AE\u09BE\u0995\u09C7 \u09B8\u09BE\u09B9\u09BE\u09AF\u09CD\u09AF \u0995\u09B0\u09C1\u09A8";
        assertEquals(bangla, SOSService.normalizePhrase(bangla + "\u0964"));
    }

    private Alert prepareResponse(AlertStatus status) {
        var viewer = new User();
        viewer.setId(user);
        viewer.setRole(User.Role.RESPONDER);
        var alert = new Alert();
        alert.setId(attempt);
        alert.setUserId(UUID.randomUUID());
        alert.setStatus(status == AlertStatus.PENDING ? AlertStatus.WAITING : AlertStatus.ACTIVE);
        when(users.lockById(user)).thenReturn(Optional.of(viewer));
        when(staff.findByUserId(user)).thenReturn(Optional.of(new Responder()));
        when(alerts.lockById(attempt)).thenReturn(Optional.of(alert));
        when(assignments.findByAlertIdAndResponderId(attempt,user)).thenReturn(Optional.of(new AlertResponder(attempt,user,status)));
        return alert;
    }

    @Test
    void retriesDoNotNotifyTwiceAndProgressCannotRunBackwards() {
        var alert = prepareResponse(AlertStatus.PENDING);
        for (var next : java.util.List.of(AlertStatus.ACCEPTED,AlertStatus.ACCEPTED,AlertStatus.EN_ROUTE,AlertStatus.ARRIVED))
            service.respond(attempt,user,0,next,null,null);
        assertEquals(AlertStatus.ACTIVE,alert.getStatus());
        verify(notifications).sendAlertStatusUpdate(alert.getUserId(),attempt,"ACCEPTED",user);
        assertThrows(ResponseStatusException.class, () -> service.respond(attempt,user,0,AlertStatus.EN_ROUTE,null,null));
    }

    @Test
    void lastWithdrawalReopensAndQueuesExactlyOneReplacement() {
        var alert = prepareResponse(AlertStatus.ARRIVED);
        service.respond(attempt,user,0,AlertStatus.CANCELED,null,null);
        service.respond(attempt,user,0,AlertStatus.CANCELED,null,null);
        assertEquals(AlertStatus.WAITING,alert.getStatus());
        verify(jobs).queueReplacementResponders(attempt);
        verify(notifications).sendAlertStatusUpdate(alert.getUserId(),attempt,"CANCELED",user);
    }

    @Test
    void oneResponseEndingDoesNotFinishAnotherAssignment() {
        var alert = prepareResponse(AlertStatus.ACCEPTED);
        when(assignments.countActiveByAlertId(attempt)).thenReturn(1L);
        service.respond(attempt,user,0,AlertStatus.RESOLVED,null,null);
        assertEquals(AlertStatus.ACTIVE,alert.getStatus());
        verify(notifications).sendAlertStatusUpdate(alert.getUserId(),attempt,"RESPONSE_COMPLETE",user);
        verifyNoInteractions(jobs);
    }

    @Test
    void invitationsDoNotGrantAccessToDetailsOrResolution() {
        var alert = prepareResponse(AlertStatus.FORWARDED);
        when(alerts.findById(attempt)).thenReturn(Optional.of(alert));
        assertEquals(false,service.getAlertDetails(attempt,user).get("success"));
        assertThrows(ResponseStatusException.class, () -> service.respond(attempt,user,0,AlertStatus.RESOLVED,null,null));
        assertThrows(ResponseStatusException.class, () -> service.respond(attempt,user,0,AlertStatus.ACCEPTED,null,null));
        verifyNoInteractions(notifications);
    }
}
