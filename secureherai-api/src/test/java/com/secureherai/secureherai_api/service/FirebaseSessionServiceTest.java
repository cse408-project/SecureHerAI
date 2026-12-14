package com.secureherai.secureherai_api.service;

import com.google.firebase.auth.FirebaseToken;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class FirebaseSessionServiceTest {
    private final UserRepository users = mock(UserRepository.class);
    private final FirebaseAccountDeletion deletions = mock(FirebaseAccountDeletion.class);
    private final FirebaseSessionService service = new FirebaseSessionService(users, deletions);

    @Test
    void unverifiedEmailCannotCreateOrLinkAnAccount() {
        var identity = identity("uid", "member@example.test", false);
        var rejected = assertThrows(ResponseStatusException.class, () -> service.findOrCreate(identity));
        assertEquals(HttpStatus.FORBIDDEN, rejected.getStatusCode());
        verifyNoInteractions(users);
    }

    @Test
    void verifiedEmailAloneCannotTakeOverAPasswordAccount() {
        var identity = identity("uid", "member@example.test", true);
        when(users.findByEmail("member@example.test")).thenReturn(Optional.of(new User()));
        var rejected = assertThrows(ResponseStatusException.class, () -> service.findOrCreate(identity));
        assertEquals(HttpStatus.CONFLICT, rejected.getStatusCode());
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void verifiedIdentityCreatesAUserAndThenFindsThatUserByUid() {
        var identity = identity("uid", "Member@example.test", true);
        when(users.saveAndFlush(any(User.class))).thenAnswer(call -> call.getArgument(0));
        User created = service.findOrCreate(identity);
        assertEquals(User.Role.USER, created.getRole());
        assertEquals("uid", created.getFirebaseUid());
        assertEquals("member@example.test", created.getEmail());
        when(users.findByFirebaseUid("uid")).thenReturn(Optional.of(created));
        assertSame(created, service.findOrCreate(identity));
        verify(users, times(1)).saveAndFlush(any(User.class));
    }

    @Test
    void signedInUserCanLinkAMatchingEmailButCannotReplaceAnExistingUid() {
        UUID owner = UUID.randomUUID();
        User account = new User();
        account.setEmail("member@example.test");
        when(users.lockById(owner)).thenReturn(Optional.of(account));
        service.link(owner, identity("first", account.getEmail(), true));
        assertEquals("first", account.getFirebaseUid());
        var rejected = assertThrows(ResponseStatusException.class,
                () -> service.link(owner, identity("other", account.getEmail(), true)));
        assertEquals(HttpStatus.CONFLICT, rejected.getStatusCode());
    }

    @Test
    void pendingDeletionPreventsRecreation() {
        when(deletions.contains("uid")).thenReturn(true);
        var rejected = assertThrows(ResponseStatusException.class,
                () -> service.findOrCreate(identity("uid", "member@example.test", true)));
        assertEquals(HttpStatus.FORBIDDEN, rejected.getStatusCode());
        verify(users, never()).saveAndFlush(any());
    }

    private FirebaseToken identity(String uid, String email, boolean verified) {
        var identity = mock(FirebaseToken.class);
        when(identity.getUid()).thenReturn(uid);
        when(identity.getEmail()).thenReturn(email);
        when(identity.isEmailVerified()).thenReturn(verified);
        return identity;
    }
}
