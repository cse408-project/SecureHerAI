package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.User;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Period;
import java.util.Locale;

/** Only coarse information is available before accepting an assignment. */
public record InvitationPreview(String initials, String ageBand, Integer latitudeCell, Integer longitudeCell,
                                Long distanceKm, boolean fromWork) {
    public static InvitationPreview of(Alert alert, User owner, User viewer, Responder workplace) {
        String band = ageBand(owner);
        String initials = band == null || "Under 18".equals(band) ? null : initials(owner.getFullName());
        if (alert.getLatitude() == null || alert.getLongitude() == null)
            return new InvitationPreview(initials, band, null, null, null, false);
        var cell = NearbyNoticeService.area(alert.getLatitude().doubleValue(), alert.getLongitude().doubleValue());
        boolean fresh = hasRecentLocation(viewer, LocalDateTime.now());
        boolean fromWork = !fresh && hasWorkLocation(workplace);
        Long distance = null;
        if (fresh || fromWork) {
            // Measure to the cell center so repeated requests cannot reveal a more precise point.
            distance = Math.round(NotificationService.calculateDistance(
                    BigDecimal.valueOf(cell.centerLatitude()), BigDecimal.valueOf(cell.centerLongitude()),
                    fresh ? viewer.getCurrentLatitude() : BigDecimal.valueOf(workplace.getWorkLatitude()),
                    fresh ? viewer.getCurrentLongitude() : BigDecimal.valueOf(workplace.getWorkLongitude())));
        }
        return new InvitationPreview(initials, band, cell.latitude(), cell.longitude(), distance, fromWork);
    }

    static boolean hasRecentLocation(User viewer, LocalDateTime now) {
        return viewer != null && viewer.getLastLocationUpdate() != null
                && viewer.getLastLocationUpdate().isAfter(now.minusMinutes(15))
                && viewer.getCurrentLatitude() != null && viewer.getCurrentLongitude() != null;
    }

    static boolean hasWorkLocation(Responder workplace) {
        return workplace != null && workplace.getWorkLatitude() != null && workplace.getWorkLongitude() != null;
    }

    public static String ageBand(User owner) {
        var birth = owner == null ? null : owner.getDateOfBirth();
        var today = LocalDate.now();
        if (birth == null || birth.isAfter(today)) return null;
        int age = Period.between(birth, today).getYears();
        if (age < 18) return "Under 18";
        if (age < 30) return "18-29";
        if (age < 45) return "30-44";
        if (age < 60) return "45-59";
        return "60+";
    }

    private static String initials(String name) {
        if (name == null || name.isBlank()) return null;
        String[] words = name.strip().split("\\s+");
        StringBuilder result = new StringBuilder();
        for (var word : words) {
            if (Character.isLetter(word.codePointAt(0))) result.appendCodePoint(word.codePointAt(0));
            if (result.codePointCount(0, result.length()) == 2) break;
        }
        return result.isEmpty() ? null : result.toString().toUpperCase(Locale.ROOT);
    }
}
