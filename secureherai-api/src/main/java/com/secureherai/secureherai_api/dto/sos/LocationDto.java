package com.secureherai.secureherai_api.dto.sos;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * DTO for representing user location in SOS requests
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class LocationDto {
    
    @NotNull(message = "Latitude is required")
    @DecimalMin(value = "-90.0", message = "Latitude must be greater than or equal to -90.0")
    @DecimalMax(value = "90.0", message = "Latitude must be less than or equal to 90.0")
    private BigDecimal latitude;
    
    @NotNull(message = "Longitude is required")
    @DecimalMin(value = "-180.0", message = "Longitude must be greater than or equal to -180.0")
    @DecimalMax(value = "180.0", message = "Longitude must be less than or equal to 180.0")
    private BigDecimal longitude;
    
    private String address;

    private Instant observedAt;
    private BigDecimal accuracyMeters;

    public LocationDto(BigDecimal latitude, BigDecimal longitude, String address) {
        this(latitude, longitude, address, null, null);
    }

    public boolean isRecentAndUsable(Instant now) {
        return observedAt != null && !observedAt.isBefore(now.minusSeconds(30))
                && !observedAt.isAfter(now.plusSeconds(10))
                && accuracyMeters != null && accuracyMeters.signum() >= 0
                && accuracyMeters.compareTo(BigDecimal.valueOf(250)) <= 0;
    }
}
