package com.secureherai.secureherai_api.service;

import java.util.UUID;

import com.secureherai.secureherai_api.dto.fav_place.FavoritePlaceRequest;
import com.secureherai.secureherai_api.dto.fav_place.FavoritePlaceResponse;
import com.secureherai.secureherai_api.entity.FavoritePlace;
import com.secureherai.secureherai_api.exception.AuthenticationException;
import com.secureherai.secureherai_api.repository.FavoritePlaceRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class FavoritePlaceService {
    private final FavoritePlaceRepository places;
    private final UserRepository users;

    public FavoritePlaceService(FavoritePlaceRepository places, UserRepository users) {
        this.places = places;
        this.users = users;
    }

    @Transactional
    public FavoritePlaceResponse.GenericResponse addFavoritePlace(UUID userId, FavoritePlaceRequest.AddPlaceInfo request) {
        lockOwner(userId);
        var input = request.placeInfo();
        String name = input.placeName().trim();
        if (places.existsByUserIdAndPlaceName(userId, name)) return failure("A saved place already uses this name.");
        places.save(new FavoritePlace(userId, name, input.longitude(), input.latitude(),
                optionalText(input.address()), optionalText(input.imageUrl())));
        return success("Place saved.");
    }

    public FavoritePlaceResponse.GetFavoritePlacesResponse getFavoritePlaces(UUID userId) {
        return new FavoritePlaceResponse.GetFavoritePlacesResponse(true,
                places.findByUserId(userId).stream().map(FavoritePlaceService::info).toList());
    }

    public Object getOneFavoritePlace(UUID userId, UUID placeId) {
        return places.findByUserIdAndId(userId, placeId)
                .<Object>map(place -> new FavoritePlaceResponse.GetFavoritePlaceResponse(true, info(place)))
                .orElseGet(() -> failure("Saved place not found."));
    }

    @Transactional
    public FavoritePlaceResponse.GenericResponse updateFavoritePlace(UUID userId, FavoritePlaceRequest.UpdatePlaceInfo request) {
        UUID placeId;
        try {
            placeId = UUID.fromString(request.placeId());
        } catch (IllegalArgumentException e) {
            return failure("A valid saved place ID is required.");
        }
        lockOwner(userId);
        var place = places.findByUserIdAndId(userId, placeId).orElse(null);
        if (place == null) return failure("Saved place not found.");
        var input = request.placeInfo();
        String name = input.placeName().trim();
        if (!name.equals(place.getPlaceName()) && places.existsByUserIdAndPlaceName(userId, name)) {
            return failure("A saved place already uses this name.");
        }
        place.setPlaceName(name);
        place.setAddress(optionalText(input.address()));
        place.setImageUrl(optionalText(input.imageUrl()));
        place.setLatitude(input.latitude());
        place.setLongitude(input.longitude());
        return success("Place updated.");
    }

    @Transactional
    public FavoritePlaceResponse.GenericResponse deleteFavoritePlace(UUID userId, UUID placeId) {
        lockOwner(userId);
        var place = places.findByUserIdAndId(userId, placeId).orElse(null);
        if (place == null) return failure("Saved place not found.");
        places.delete(place);
        return success("Place removed.");
    }

    private void lockOwner(UUID userId) {
        users.lockById(userId).orElseThrow(() -> new AuthenticationException("Account is unavailable."));
    }

    private static String optionalText(String input) {
        return input == null ? "" : input.trim();
    }

    private static FavoritePlaceResponse.FavoritePlaceInfo info(FavoritePlace place) {
        return new FavoritePlaceResponse.FavoritePlaceInfo(place.getId().toString(), place.getPlaceName(),
                place.getLongitude(), place.getLatitude(), place.getAddress(), place.getImageUrl(), place.getCreatedAt());
    }

    private static FavoritePlaceResponse.GenericResponse success(String message) {
        return new FavoritePlaceResponse.GenericResponse(true, message, null);
    }

    private static FavoritePlaceResponse.GenericResponse failure(String message) {
        return new FavoritePlaceResponse.GenericResponse(false, null, message);
    }
}
