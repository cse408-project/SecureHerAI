package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.AlertResponder;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ResponderControllerTest {
    @Mock private AlertRepository alerts;
    @Mock private AlertResponderRepository alertResponders;
    @Mock private ResponderRepository responders;
    @Mock private UserRepository users;
    @Mock private com.secureherai.secureherai_api.service.NotificationService notifications;
    @InjectMocks private ResponderController controller;

    private final UUID alertId = UUID.randomUUID();
    private final UUID sender = UUID.randomUUID();
    private final UUID recipient = UUID.randomUUID();
    private final AlertResponder invitation = new AlertResponder(alertId, sender, AlertStatus.PENDING);

    @BeforeEach
    void waitingAlert() {
        var user = new User();
        user.setRole(User.Role.RESPONDER);
        when(users.lockById(sender)).thenReturn(Optional.of(user));
        var alert = new Alert();
        alert.setStatus(AlertStatus.WAITING);
        when(alerts.lockById(alertId)).thenReturn(Optional.of(alert));
        when(alertResponders.findByAlertIdAndResponderId(alertId, sender)).thenReturn(Optional.of(invitation));
    }

    @Test
    void forwardsToAnEligibleRecipientAndDoesNotRepeatTheHandoff() {
        var account = new User();
        account.setRole(User.Role.RESPONDER);
        var responder = new Responder(account, Responder.ResponderType.OTHER, "TEST-02");
        when(responders.findByUserIdIn(List.of(recipient))).thenReturn(List.of(responder));
        var target = new AlertResponder(alertId, recipient, AlertStatus.PENDING);
        when(alertResponders.findByAlertIdAndResponderId(alertId, recipient)).thenReturn(Optional.of(target));

        var request = new ResponderController.ForwardInvitation(alertId, List.of(recipient, recipient), null);
        assertEquals(1, controller.forwardAlert(sender::toString, request).get("forwardedCount"));
        assertEquals(AlertStatus.FORWARDED, invitation.getStatus());
        assertEquals(sender, target.getForwardedFromResponderId());
        assertEquals(AlertStatus.PENDING, target.getStatus());
        assertEquals(0, controller.forwardAlert(sender::toString, request).get("forwardedCount"));
        verify(alertResponders, times(1)).save(target);
    }

    @Test
    void keepsTheOriginalInvitationWhenTheRequestedResponderIsUnavailable() {
        when(responders.findByUserIdIn(List.of(recipient))).thenReturn(List.of());
        var request = new ResponderController.ForwardInvitation(alertId, List.of(recipient), null);
        var error = assertThrows(ResponseStatusException.class, () -> controller.forwardAlert(sender::toString, request));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        assertEquals(AlertStatus.PENDING, invitation.getStatus());
        verify(alertResponders, never()).save(any());
    }
    @Test
    void forwardingCannotReopenADeclinedInvitation() {
        var account = new User();
        account.setRole(User.Role.RESPONDER);
        var responder = new Responder(account, Responder.ResponderType.OTHER, "TEST-03");
        when(responders.findByUserIdIn(List.of(recipient))).thenReturn(List.of(responder));
        var declined = new AlertResponder(alertId, recipient, AlertStatus.REJECTED);
        when(alertResponders.findByAlertIdAndResponderId(alertId, recipient)).thenReturn(Optional.of(declined));
        var request = new ResponderController.ForwardInvitation(alertId, List.of(recipient), null);
        var error = assertThrows(ResponseStatusException.class, () -> controller.forwardAlert(sender::toString, request));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        assertEquals(AlertStatus.REJECTED, declined.getStatus());
        verify(alertResponders, never()).save(any());
    }
}
