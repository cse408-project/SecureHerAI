package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AutomaticVerificationTest {
    private final UUID user = UUID.randomUUID();
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final TransactionTemplate tx = mock(TransactionTemplate.class);
    private final NidScanner scanner = mock(NidScanner.class);
    private final LocalDocumentOcr ocr = mock(LocalDocumentOcr.class);
    private final EmergencyIdentity identity = mock(EmergencyIdentity.class);
    private final ResponderDocumentService documents = mock(ResponderDocumentService.class);
    private final ResponderApplicationService applications = mock(ResponderApplicationService.class);
    private final VerificationController controller = new VerificationController(db,tx,identity,
            mock(NotificationService.class),scanner,ocr,documents,applications);
    private final byte[] bytes = {1,2,3};

    @Test void mismatchDoesNotSubmitOrStoreThePhoto() throws Exception {
        var file = new MockMultipartFile("file",bytes);
        when(scanner.compare(bytes,"image/jpeg",false,true)).thenReturn(NidScanner.Fields.EMPTY);
        when(ocr.read(bytes,"image/jpeg")).thenReturn(new NidScanner.Fields("Other","1998-03-26","1234567890","","",""));
        when(tx.execute(any())).thenAnswer(call -> call.<TransactionCallback<?>>getArgument(0).doInTransaction(null));
        when(db.queryForList(contains("for update"),eq(user))).thenReturn(List.of(Map.of(
                "full_name","Fixture Person","date_of_birth","1998-03-26","nid_ciphertext",bytes)));
        when(identity.open(user,bytes)).thenReturn("1234567890");
        assertEquals(Map.of("matched",false),controller.matchId(user::toString,file,true));
        verify(ocr).read(bytes,"image/jpeg");
        verify(db).queryForList(contains("for update"),eq(user));
        verifyNoMoreInteractions(db);
    }

    @Test void staffMismatchRequiresAnExplicitEscalation() throws Exception {
        var version = UUID.randomUUID();
        var request = new ResponderApplicationService.Request(Responder.ResponderType.MEDICAL,
                "DEMO-82","Test Clinic","Test Road",23.7,90.4,null);
        when(db.queryForObject(anyString(),eq(String.class),eq(user))).thenReturn("Fixture Person");
        when(documents.read(user,user,false)).thenReturn(new ResponderDocumentService.Content(version,"image/jpeg",bytes));
        when(ocr.read(bytes,"image/jpeg")).thenReturn(NidScanner.Fields.EMPTY);
        var error = assertThrows(ResponseStatusException.class, () ->
                controller.submitCredential(user::toString,request,version,false));
        assertEquals(422,error.getStatusCode().value());
        verifyNoInteractions(applications);
        controller.submitCredential(user::toString,request,version,true);
        verify(applications).submitChecked(user,request,version,"Fixture Person",false);
    }
}
