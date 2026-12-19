package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AlertDeliveryServiceTest {
    @Test void permittedEmailIncludesThePointAndLiveLink() {
        var db = mock(JdbcTemplate.class);
        var users = mock(UserRepository.class);
        var mail = mock(JavaMailSender.class);
        var access = mock(TrustedContactAlertAccess.class);
        var service = new AlertDeliveryService(db,null,users,null,null,mail,null,access,"","","mail.example.test");
        var alert = new Alert();
        alert.setUserId(UUID.randomUUID());
        String email = "friend@example.test";
        when(users.findById(alert.getUserId())).thenReturn(Optional.of(new User()));
        when(db.queryForList(contains("trusted_contacts"),eq(String.class),eq(alert.getUserId()),eq(email)))
                .thenReturn(List.of("Friend"));
        when(access.link(alert,email)).thenReturn("https://example.test/invite");
        when(access.latest(alert)).thenReturn(new TrustedContactAlertAccess.Location(
                new java.math.BigDecimal("23.79747"),new java.math.BigDecimal("90.42404"),java.time.Instant.now()));
        assertEquals(202,service.sendMail(email,alert));
        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(message.capture());
        assertTrue(message.getValue().getText().contains("https://maps.google.com/?q=23.79747,90.42404"));
        assertTrue(message.getValue().getText().contains("https://example.test/invite"));
    }

    @Test void mailUsesCurrentRelationshipAndSkipsRemovedContact() {
        var db = mock(JdbcTemplate.class);
        var users = mock(UserRepository.class);
        var mail = mock(JavaMailSender.class);
        var access = mock(TrustedContactAlertAccess.class);
        var service = new AlertDeliveryService(db, null, users, null, null, mail, null, access,
                "sender@example.test", "", "mail.example.test");
        var alert = new Alert();
        var owner = UUID.randomUUID();
        alert.setUserId(owner);
        var user = new User();
        user.setFullName("Test Sender");
        when(users.findById(owner)).thenReturn(Optional.of(user));
        String email = "recipient@example.test";
        when(db.queryForList(contains("trusted_contacts"), eq(String.class), eq(owner), eq(email)))
                .thenReturn(List.of("Sister")).thenReturn(List.of());
        assertEquals(202, service.sendMail(email, alert));
        assertEquals(410, service.sendMail(email, alert));
        var sent = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail, times(1)).send(sent.capture());
        assertArrayEquals(new String[]{email}, sent.getValue().getTo());
        assertTrue(sent.getValue().getText().contains("Test Sender"));
        assertTrue(sent.getValue().getText().contains("Sister"));
        assertFalse(sent.getValue().getText().contains("location"));
        verify(access,never()).latest(any());
    }
}
