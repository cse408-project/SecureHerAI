package com.secureherai.secureherai_api.dto.fav_place;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;

public final class FavoritePlaceResponse {
    private FavoritePlaceResponse() {}

    public record GenericResponse(boolean success, String message, String error) {}

    public record FavoritePlaceInfo(
            String id,
            String placeName,
            BigDecimal longitude,
            BigDecimal latitude,
            String address,
            @JsonProperty("img_url") String imageUrl,
            @JsonProperty("created_at") LocalDateTime createdAt) {}

    public record GetFavoritePlacesResponse(boolean success, List<FavoritePlaceInfo> favoritePlaces) {}

    public record GetFavoritePlaceResponse(boolean success, FavoritePlaceInfo favoritePlace) {}
}
