package com.secureherai.secureherai_api.dto.fav_place;

import java.math.BigDecimal;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public final class FavoritePlaceRequest {
    private FavoritePlaceRequest() {}

    public record PlaceInfo(
            @NotBlank(message = "Place name is required") String placeName,
            @NotNull @DecimalMin("-90") @DecimalMax("90") BigDecimal latitude,
            @NotNull @DecimalMin("-180") @DecimalMax("180") BigDecimal longitude,
            String address,
            @JsonProperty("img_url") String imageUrl) {}

    @JsonIgnoreProperties("userId")
    public record AddPlaceInfo(@JsonProperty("place_info") @Valid @NotNull PlaceInfo placeInfo) {}

    @JsonIgnoreProperties("userId")
    public record UpdatePlaceInfo(
            @JsonProperty("place_id") @NotBlank String placeId,
            @JsonProperty("place_info") @Valid @NotNull PlaceInfo placeInfo) {}

    @JsonIgnoreProperties("userId")
    public record PlaceId(@JsonProperty("place_id") @NotBlank String placeId) {}
}
