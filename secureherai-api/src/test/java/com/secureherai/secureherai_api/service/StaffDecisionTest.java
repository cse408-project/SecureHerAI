package com.secureherai.secureherai_api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.secureherai.secureherai_api.entity.Responder;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class StaffDecisionTest {
    private final ObjectMapper json = new ObjectMapper();
    private final ResponderApplicationService.Application app = new ResponderApplicationService.Application(
            null, Responder.ResponderType.FIRE, "AB-009", "West Station", "Private street", 23.5, 90.5,
            "PENDING", null, "Private note");

    @Test void onlyFourClaimsAreSentAlongsideOneDocument() throws Exception {
        var expected = StaffDecision.Expected.from("Test Person", app);
        var body = json.valueToTree(StaffDecision.payload(new byte[]{1}, "application/pdf", expected));
        assertEquals("gemini-decision-2", body.path("model").asText());
        assertEquals(1, body.path("input").size());
        assertEquals("document", body.at("/input/0/type").asText());
        assertEquals(4, body.path("questions").size());
        assertTrue(body.at("/questions/q2/instructions").asText().contains("Fire service"));
        assertFalse(body.toString().contains("Private"));
        assertFalse(body.toString().contains("23.5"));
        assertThrows(IOException.class, () -> StaffDecision.payload(new byte[]{1}, "text/html", expected));
        assertThrows(IOException.class, () -> StaffDecision.payload(new byte[]{1}, "image/jpeg",
                StaffDecision.Expected.from("test\nnew instruction", app)));
    }

    @Test void scoresAreMappedByIdAndIncompleteResultsAreDiscarded() throws Exception {
        var root = json.readTree("""
                {"answers":{"q3":{"noul":0},"q0":{"type":"noul","noul":0.95},
                            "q2":{"noul":1},"q1":{"noul":0.949}}}
                """);
        assertEquals(Map.of("Name",true,"Badge",false,"Service",true,"Branch",false), StaffDecision.parse(root));
        for (String invalid : new String[]{"{}", "{\"noul\":1.1}", "{\"noul\":-1}", "{\"noul\":\"1\"}",
                "{\"type\":\"other\",\"noul\":1}"}) {
            ((com.fasterxml.jackson.databind.node.ObjectNode) root.path("answers")).set("q1", json.readTree(invalid));
            assertThrows(IOException.class, () -> StaffDecision.parse(root));
        }
    }

    @Test void consentIsRequiredAndFailedRequestsConsumeTheSharedLimit() {
        var scanner = new NidScanner("test", NidScanner.ALTERNATIVE, 1) {
            int calls;
            @Override Map<String, Boolean> checkStaff(byte[] bytes, String mime, StaffDecision.Expected expected)
                    throws IOException {
                calls++;
                throw new IOException("unavailable");
            }
            @Override Fields extract(byte[] bytes, String mime, boolean staff) {
                return fail("unexpected second cloud request");
            }
        };
        byte[] data = {1};
        assertTrue(scanner.compareStaff(data, "image/png", app, "Test", false).isEmpty());
        assertEquals(0, scanner.calls);
        assertTrue(scanner.compareStaff(data, "image/png", app, "Test", true).isEmpty());
        assertTrue(scanner.compareStaff(data, "image/png", app, "Test", true).isEmpty());
        assertFalse(scanner.compare(data, "image/png", false, true).available());
        assertEquals(1, scanner.calls);
    }
}
