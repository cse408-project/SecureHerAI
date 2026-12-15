package com.secureherai.secureherai_api.service;

import com.google.firebase.auth.FirebaseToken;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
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
        service.link(owner, google("first", "subject"));
        assertEquals("subject", account.getGoogleSubject());
        assertEquals("first", account.getFirebaseUid());
        var rejected = assertThrows(ResponseStatusException.class,
                () -> service.link(owner, google("other", "subject")));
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

    @Test
    void passwordOnlyIdentityCannotBeMistakenForGoogle() {
        var failure = assertThrows(ResponseStatusException.class,
                () -> service.link(UUID.randomUUID(), identity("uid", "member@example.test", true)));
        assertEquals(HttpStatus.BAD_REQUEST, failure.getStatusCode());
        verifyNoInteractions(users);
    }

    @Test
    void googleSignInRecordsTheProviderForNewAndExistingAccounts() {
        when(users.saveAndFlush(any(User.class))).thenAnswer(call -> call.getArgument(0));
        var token = google("uid", "subject");
        User created = service.findOrCreate(token);
        assertEquals("subject", created.getGoogleSubject());
        created.setId(UUID.randomUUID());
        created.setGoogleSubject(null);
        when(users.findByFirebaseUid("uid")).thenReturn(Optional.of(created));
        when(users.lockById(created.getId())).thenReturn(Optional.of(created));
        assertEquals("subject", service.findOrCreate(token).getGoogleSubject());
        assertThrows(ResponseStatusException.class, () -> service.link(created.getId(), google("uid", "replacement")));
        assertEquals("subject", created.getGoogleSubject());
    }

    private FirebaseToken google(String uid, String subject) {
        var token = identity(uid, "member@example.test", true);
        when(token.getClaims()).thenReturn(Map.of("firebase", Map.of("identities", Map.of("google.com", List.of(subject)))));
        return token;
    }

    private FirebaseToken identity(String uid, String email, boolean verified) {
        var identity = mock(FirebaseToken.class);
        when(identity.getUid()).thenReturn(uid);
        when(identity.getEmail()).thenReturn(email);
        when(identity.isEmailVerified()).thenReturn(verified);
        return identity;
    }
}
