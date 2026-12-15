package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Responder;
import java.text.Normalizer;
import java.time.LocalDate;
import java.util.Locale;
import java.util.Map;

public final class DocumentMatch {
    private DocumentMatch() {}

    private static String normalize(String value) {
        StringBuilder digits = new StringBuilder();
        Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).codePoints().forEach(c -> {
            int digit = Character.digit(c, 10);
            if (digit >= 0) digits.append(digit);
            else digits.appendCodePoint(c);
        });
        return digits.toString().replaceAll("[^\\p{L}\\p{M}\\d]+", " ").strip();
    }

    private static boolean same(String actual, String expected) {
        return expected != null && !normalize(expected).isEmpty() && normalize(expected).equals(normalize(actual));
    }

    public static Map<String,Boolean> identity(NidScanner.Fields fields,String name, LocalDate birth,String number) {
        return Map.of("Name",same(fields.name(),name),"Birth date",birth.toString().equals(fields.dateOfBirth()),
                "NID",number.equals(fields.nid()));
    }

    public static Map<String,Boolean> credential(NidScanner.Fields fields,ResponderApplicationService.Application app,String name) {
        boolean matchesService = same(fields.service(),app.responderType().name())
                || (app.responderType() == Responder.ResponderType.FIRE && same(fields.service(),"Fire service"));
        return Map.of("Name",same(fields.name(),name),"Service",matchesService,
                "Badge",same(fields.badgeNumber(),app.badgeNumber()),"Branch",same(fields.branch(),app.branchName()));
    }
}
