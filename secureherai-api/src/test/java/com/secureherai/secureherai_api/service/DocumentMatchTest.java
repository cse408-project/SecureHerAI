package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Responder;
import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class DocumentMatchTest {
    private final LocalDate birth = LocalDate.of(1998, 3, 26);

    private final NidScanner scanner = new NidScanner("test", NidScanner.ALTERNATIVE, 1);

    @Test void configuredKeyEnablesDocumentComparisonWithConsent() throws Exception {
        assertTrue(scanner.enabled());
        assertFalse(new NidScanner(" ", NidScanner.ALTERNATIVE, 1).enabled());
        assertFalse(new NidScanner("test", "unsupported", 1).enabled());
        assertFalse(new NidScanner("test", NidScanner.ALTERNATIVE, 0).enabled());
        var fake = fixtureScanner();
        for (var sample : DocumentSample.values()) {
            boolean staff = sample == DocumentSample.STAFF;
            assertFalse(fake.compare(sample.image(), "image/png", staff, false).available());
            var fields = fake.compare(sample.image(), "image/png", staff, true);
            assertFalse(sample.matches(fields).containsValue(false));
        }
        assertFalse(fake.compare(DocumentSample.NID.image(), "image/png", false, true).available());
    }

    private NidScanner fixtureScanner() {
        return new NidScanner("test", NidScanner.ALTERNATIVE, 2) {
            @Override java.util.Map<String, Boolean> checkStaff(byte[] png, String mime, StaffDecision.Expected expected)
                    throws java.io.IOException {
                assertArrayEquals(DocumentSample.STAFF.image(), png);
                assertEquals("image/png", mime);
                assertEquals(new StaffDecision.Expected("Fixture Person", "DEMO-82", "Medical", "Sample Branch"), expected);
                return java.util.Map.of("Name", true, "Badge", true, "Service", true, "Branch", true);
            }
            @Override Fields extract(byte[] png, String mime, boolean staff) throws java.io.IOException {
                assertEquals("image/png",mime);
                assertArrayEquals((staff ? DocumentSample.STAFF : DocumentSample.NID).image(), png);
                return new Fields("Fixture Person","1998-03-26","1234567890","DEMO-82","Medical","Sample Branch");
            }
        };
    }

    @Test void sampleTestsOnlySendGeneratedImagesAndShareTheLimit() {
        var sampleScanner = fixtureScanner();
        for (var sample : DocumentSample.values()) {
            var checks = sampleScanner.testSample(sample);
            assertEquals(sample == DocumentSample.NID ? 3 : 4,checks.size());
            assertFalse(checks.containsValue(false));
        }
        var limit = assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> sampleScanner.testSample(DocumentSample.NID));
        assertEquals(429,limit.getStatusCode().value());
    }

    @Test void identityRequiresWholeFields() throws Exception {
        var fields = scanner.parse("""
                {"name":"Sample Person","dateOfBirth":"1998-03-26","nid":"0123 456 789"}
                """,false);
        assertFalse(DocumentMatch.identity(fields,"sample person",birth,"0123456789").containsValue(false));
        assertFalse(DocumentMatch.identity(fields,"Sample",birth.plusDays(1),"1234567890").containsValue(true));
        assertFalse(scanner.parse("{}",false).available());
    }

    @Test void fireServiceAcceptsTheLabelShownInTheApplication() {
        var application = new ResponderApplicationService.Application(null, Responder.ResponderType.FIRE,
                "DEMO-82","Sample Branch","Station",23.75,90.4,"PENDING",null,null);
        for (String service : java.util.List.of("Fire service", "FIRE", "Fire service trainee")) {
            var fields = new NidScanner.Fields("Test Name","","","DEMO-82",service,"Sample Branch");
            assertEquals(!service.endsWith("trainee"), DocumentMatch.credential(fields,application,"Test Name").get("Service"));
        }
    }

    @Test void occupationSuggestionsRequireAnExplicitServiceOrJobTitle() {
        assertEquals(Responder.ResponderType.MEDICAL, ResponderApplicationService.suggestedService("নার্স"));
        assertEquals(Responder.ResponderType.POLICE, ResponderApplicationService.suggestedService(" Police Officer "));
        assertEquals(Responder.ResponderType.SECURITY, ResponderApplicationService.suggestedService("security guard"));
        assertNull(ResponderApplicationService.suggestedService("medical student"));
        assertNull(ResponderApplicationService.suggestedService(null));
    }

    @Test void credentialFieldsAreComparedIndependently() throws Exception {
        var application = new ResponderApplicationService.Application(null, Responder.ResponderType.MEDICAL,
                "DOC-123","Clinic One","Station",23.75,90.4,"PENDING",null,null);
        var fields = scanner.parse("""
                {"name":"Test Name","service":"Medical","badgeNumber":"Doc 123","branch":"Clinic Two"}
                """,true);
        assertEquals(Map.of("Name",true,"Service",true,"Branch",false,"Badge",true),
                DocumentMatch.credential(fields,application,"Test Name"));
        assertFalse(DocumentMatch.credential(NidScanner.Fields.EMPTY,application,"Test Name").containsValue(true));
    }
}
