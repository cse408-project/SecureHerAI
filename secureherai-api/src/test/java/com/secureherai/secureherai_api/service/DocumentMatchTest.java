package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Responder;
import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class DocumentMatchTest {
    private final LocalDate birth = LocalDate.of(1998, 3, 26);

    private final NidScanner scanner = new NidScanner("test","gemini-2.5-flash-lite",false,1);

    @Test void personalDocumentsAreDisabledByDefault() {
        assertFalse(scanner.enabled());
        assertFalse(scanner.compare(new byte[1],"image/png",false,true).available());
        var paid = new NidScanner("test","gemini-2.5-flash-lite",true,1);
        assertFalse(paid.compare(new byte[1],"image/png",true,false).available());
    }

    @Test void identityRequiresWholeFields() throws Exception {
        var fields = scanner.parse("""
                {"name":"Sample Person","dateOfBirth":"1998-03-26","nid":"0123 456 789"}
                """,false);
        assertFalse(DocumentMatch.identity(fields,"sample person",birth,"0123456789").containsValue(false));
        assertFalse(DocumentMatch.identity(fields,"Sample",birth.plusDays(1),"1234567890").containsValue(true));
        assertFalse(scanner.parse("{}",false).available());
    }

    @Test void credentialFieldsAreComparedIndependently() throws Exception {
        var application = new ResponderApplicationService.Application(null, Responder.ResponderType.MEDICAL,
                "DOC-123","Clinic One","Station","PENDING",null,null);
        var fields = scanner.parse("""
                {"name":"Test Name","service":"Medical","badgeNumber":"Doc 123","branch":"Clinic Two"}
                """,true);
        assertEquals(Map.of("Name",true,"Service",true,"Branch",false,"Badge",true),
                DocumentMatch.credential(fields,application,"Test Name"));
        assertFalse(DocumentMatch.credential(NidScanner.Fields.EMPTY,application,"Test Name").containsValue(true));
    }
}
