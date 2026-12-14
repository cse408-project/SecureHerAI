package com.secureherai.secureherai_api.repository;

import com.secureherai.secureherai_api.dto.notification.NotificationResponseDto;
import com.secureherai.secureherai_api.entity.Notification;
import com.secureherai.secureherai_api.entity.User;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.ActiveProfiles;

import java.time.LocalDateTime;
import java.util.List;

import static com.secureherai.secureherai_api.entity.Notification.NotificationStatus.*;
import static org.junit.jupiter.api.Assertions.*;

@DataJpaTest
@ActiveProfiles("test")
class NotificationRepositoryTest {
    @Autowired TestEntityManager db;
    @Autowired NotificationRepository inbox;

    @Test
    void countsSentAndPendingAndScopesReadChangesToOwner() {
        var owner = db.persist(createTestUser(501));
        var other = db.persist(createTestUser(502));
        var unread = List.of(PENDING, SENT);
        var sent = add(owner, SENT);
        add(owner, PENDING);
        add(owner, READ);
        var theirs = add(other, SENT);
        db.flush();
        assertFalse(NotificationResponseDto.fromEntity(sent).isRead());
        assertEquals(2, inbox.countByUserIdAndStatusIn(owner.getId(), unread));
        var page = inbox.findByUserIdAndStatusInOrderByCreatedAtDescIdDesc(owner.getId(), unread, PageRequest.of(0, 1));
        assertEquals(2, page.getTotalElements());
        assertEquals(1, page.getContent().size());
        assertEquals(0, inbox.markAsRead(theirs.getId(), owner.getId(), READ, LocalDateTime.now()));
        assertEquals(2, inbox.markAllAsRead(owner.getId(), unread, READ, LocalDateTime.now()));
        db.clear();
        assertTrue(NotificationResponseDto.fromEntity(inbox.findById(sent.getId()).orElseThrow()).isRead());
        assertEquals(0, inbox.countByUserIdAndStatusIn(owner.getId(), unread));
        assertEquals(1, inbox.countByUserIdAndStatusIn(other.getId(), unread));
    }

    private Notification add(User owner, Notification.NotificationStatus status) {
        var row = new Notification();
        row.setUserId(owner.getId());
        row.setStatus(status);
        row.setTitle("Test");
        row.setMessage("Review completed");
        row.setType(Notification.NotificationType.SYSTEM_NOTIFICATION);
        row.setChannel(Notification.NotificationChannel.IN_APP);
        return db.persist(row);
    }

    private User createTestUser(int uniqueId) {
        User user = new User();
        user.setFullName("Test User " + uniqueId);
        user.setEmail("test.user" + uniqueId + "@example.com");
        user.setPhone("+9876543" + String.format("%03d", uniqueId));
        user.setPasswordHash("hashedPassword");
        user.setRole(User.Role.USER);
        user.setEmailAlerts(true);
        user.setSmsAlerts(true);
        user.setPushNotifications(true);
        user.setIsVerified(true);
        user.setIsAccountNonExpired(true);
        user.setIsAccountNonLocked(true);
        user.setIsCredentialsNonExpired(true);
        user.setIsEnabled(true);
        user.setCreatedAt(LocalDateTime.now());
        return user;
    }
}
