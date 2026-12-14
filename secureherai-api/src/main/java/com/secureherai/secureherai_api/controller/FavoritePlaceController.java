package com.secureherai.secureherai_api.controller;

import java.security.Principal;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.secureherai.secureherai_api.dto.fav_place.FavoritePlaceRequest;
import com.secureherai.secureherai_api.dto.fav_place.FavoritePlaceResponse;
import com.secureherai.secureherai_api.service.FavoritePlaceService;

@RestController
@RequestMapping("/api/favorite_place")
public class FavoritePlaceController {
    private final FavoritePlaceService places;

    public FavoritePlaceController(FavoritePlaceService places) {
        this.places = places;
    }

    @PostMapping("/add")
    public ResponseEntity<FavoritePlaceResponse.GenericResponse> add(
            Principal principal, @Valid @RequestBody FavoritePlaceRequest.AddPlaceInfo request) {
        return mutation(places.addFavoritePlace(UUID.fromString(principal.getName()), request));
    }

    @GetMapping
    public FavoritePlaceResponse.GetFavoritePlacesResponse list(Principal principal) {
        return places.getFavoritePlaces(UUID.fromString(principal.getName()));
    }

    @GetMapping("/get_one")
    public ResponseEntity<Object> get(
            Principal principal,
            @RequestParam(name = "place_id", required = false) String placeId,
            @Valid @RequestBody(required = false) FavoritePlaceRequest.PlaceId legacyRequest) {
        String id = placeId != null ? placeId : legacyRequest == null ? null : legacyRequest.placeId();
        try {
            if (id == null) return ResponseEntity.badRequest().body(invalidId());
            Object response = places.getOneFavoritePlace(UUID.fromString(principal.getName()), UUID.fromString(id));
            return ResponseEntity.status(response instanceof FavoritePlaceResponse.GetFavoritePlaceResponse
                    ? HttpStatus.OK : HttpStatus.NOT_FOUND).body(response);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(invalidId());
        }
    }

    @PutMapping("/update")
    public ResponseEntity<FavoritePlaceResponse.GenericResponse> update(
            Principal principal, @Valid @RequestBody FavoritePlaceRequest.UpdatePlaceInfo request) {
        return mutation(places.updateFavoritePlace(UUID.fromString(principal.getName()), request));
    }

    @DeleteMapping("/delete")
    public ResponseEntity<FavoritePlaceResponse.GenericResponse> delete(
            Principal principal, @Valid @RequestBody FavoritePlaceRequest.PlaceId request) {
        try {
            return mutation(places.deleteFavoritePlace(UUID.fromString(principal.getName()), UUID.fromString(request.placeId())));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(invalidId());
        }
    }

    private static ResponseEntity<FavoritePlaceResponse.GenericResponse> mutation(FavoritePlaceResponse.GenericResponse response) {
        return ResponseEntity.status(response.success() ? HttpStatus.OK : HttpStatus.BAD_REQUEST).body(response);
    }

    private static FavoritePlaceResponse.GenericResponse invalidId() {
        return new FavoritePlaceResponse.GenericResponse(false, null, "A valid saved place ID is required.");
    }
}
