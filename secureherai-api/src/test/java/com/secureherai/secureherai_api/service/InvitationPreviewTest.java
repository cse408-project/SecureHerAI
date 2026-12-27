package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.User;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.*;

class InvitationPreviewTest {
    @Test
    void showsOnlyTheAreaAndDistanceToItsCenter() {
        var owner = new User();
        owner.setFullName("Sample Example");
        owner.setDateOfBirth(LocalDate.now().minusYears(28));
        var viewer = new User();
        viewer.setCurrentLatitude(new BigDecimal("23.795"));
        viewer.setCurrentLongitude(new BigDecimal("90.425"));
        viewer.setLastLocationUpdate(LocalDateTime.now());
        var work = new Responder();
        work.setWorkLatitude(23.82);
        work.setWorkLongitude(90.425);
        var alert = new Alert();
        alert.setLatitude(new BigDecimal("23.79747"));
        alert.setLongitude(new BigDecimal("90.42404"));
        var first = InvitationPreview.of(alert, owner, viewer, work);
        assertEquals(new InvitationPreview("SE", "18-29", 2379, 9042, 0L, false), first);
        alert.setLatitude(new BigDecimal("23.79001"));
        assertEquals(first, InvitationPreview.of(alert, owner, viewer, work));
        viewer.setLastLocationUpdate(LocalDateTime.now().minusHours(1));
        assertEquals(new InvitationPreview("SE", "18-29", 2379, 9042, 3L, true),
                InvitationPreview.of(alert, owner, viewer, work));
    }

    @Test
    void dispatchUsesTheRegisteredWorkplaceOnlyWhenTheDeviceLocationIsUnavailable() {
        var viewer = new User();
        var responder = new Responder(viewer, Responder.ResponderType.OTHER, "TEST-04");
        var alert = new Alert();
        alert.setLatitude(new BigDecimal("23.79747"));
        alert.setLongitude(new BigDecimal("90.42404"));
        var now = LocalDateTime.now();
        assertEquals(Double.MAX_VALUE, NotificationService.dispatchDistance(alert, responder, now));
        responder.setWorkLatitude(23.82);
        responder.setWorkLongitude(90.425);
        assertTrue(NotificationService.dispatchDistance(alert, responder, now) < 3);
        viewer.setCurrentLatitude(new BigDecimal("22.0"));
        viewer.setCurrentLongitude(new BigDecimal("90.425"));
        viewer.setLastLocationUpdate(now);
        assertTrue(NotificationService.dispatchDistance(alert, responder, now) > 15);
        viewer.setLastLocationUpdate(now.minusMinutes(16));
        assertTrue(NotificationService.dispatchDistance(alert, responder, now) < 3);
    }

    @Test
    void hidesInitialsForMinorsAndHandlesMissingProfileOrLocation() {
        var owner = new User();
        owner.setFullName("Test Example");
        assertNull(InvitationPreview.of(new Alert(), owner, new User(), null).initials());
        owner.setDateOfBirth(LocalDate.now().minusYears(17));
        assertEquals(new InvitationPreview(null, "Under 18", null, null, null, false),
                InvitationPreview.of(new Alert(), owner, new User(), null));
    }
}
