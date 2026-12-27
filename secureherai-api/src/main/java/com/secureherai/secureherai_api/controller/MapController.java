package com.secureherai.secureherai_api.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/map")
public class MapController {
    private static final String CLIENT_ID = "SecureHerAI";
    private final OkHttpClient client = new OkHttpClient.Builder().callTimeout(Duration.ofSeconds(8)).build();
    private final ObjectMapper json;
    private final SearchProvider searchProvider;
    private final String searchUrl;
    private final String routeUrl;
    private final JdbcTemplate reports;

    private enum SearchProvider { NOMINATIM, PHOTON }

    public MapController(ObjectMapper json, @Value("${app.maps.search-url}") String searchUrl,
                         @Value("${app.maps.search-provider}") String searchProvider,
                         @Value("${app.maps.route-url}") String routeUrl, JdbcTemplate reports) {
        this.json = json;
        this.searchProvider = SearchProvider.valueOf(searchProvider.trim().toUpperCase(Locale.ROOT));
        this.searchUrl = searchUrl;
        this.routeUrl = routeUrl;
        this.reports = reports;
    }

    public record Place(String label, double longitude, double latitude) {}
    public record Point(double longitude, double latitude) {
        void validate() {
            if (!Double.isFinite(longitude) || !Double.isFinite(latitude)
                    || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid coordinates.");
            }
        }
    }
    public record Directions(Point origin, Point destination, String mode, Boolean compare) {
        public Directions(Point origin, Point destination, String mode) { this(origin,destination,mode,false); }
    }
    public record Route(List<List<Double>> coordinates, double kilometers, int seconds, List<Route> alternatives) {}

    public record Incident(String id, double longitude, double latitude, String incidentType, boolean generated) {}

    @GetMapping("/incidents")
    public List<Incident> incidents() {
        return reports.query("""
            select id::text, case when generated then longitude else round(longitude,2) end,
                   case when generated then latitude else round(latitude,2) end, incident_type, generated, created_at as recorded
            from incident_reports where lower(visibility)='public'
                and latitude between -90 and 90 and longitude between -180 and 180
            order by recorded desc, 1
            """,
            (r,i) -> new Incident(r.getString(1), r.getDouble(2), r.getDouble(3), r.getString(4), r.getBoolean(5)));
    }

    @GetMapping("/search")
    public List<Place> search(@RequestParam String q) {
        String query = q.strip();
        if (query.length() < 2 || query.length() > 120) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a place name between 2 and 120 characters.");
        }
        String provider = requireProvider(searchUrl, "Place search is unavailable.");
        if (searchProvider == SearchProvider.PHOTON) return searchPhoton(provider, query);
        HttpUrl url = searchRequest(provider + "/search", query)
                .addQueryParameter("format", "jsonv2").addQueryParameter("countrycodes", "bd").build();
        var places = new ArrayList<Place>();
        for (JsonNode item : call(new Request.Builder().url(url).build())) {
            places.add(new Place(item.path("display_name").asText(), item.path("lon").asDouble(), item.path("lat").asDouble()));
        }
        return places;
    }

    private List<Place> searchPhoton(String provider, String query) {
        HttpUrl url = searchRequest(provider + "/api/", query).addQueryParameter("countrycode", "BD").build();
        var places = new ArrayList<Place>();
        for (JsonNode feature : call(new Request.Builder().url(url).build()).path("features")) {
            JsonNode properties = feature.path("properties");
            JsonNode coordinates = feature.path("geometry").path("coordinates");
            if (!"BD".equalsIgnoreCase(properties.path("countrycode").asText()) || coordinates.size() < 2
                    || !coordinates.path(0).isNumber() || !coordinates.path(1).isNumber()) continue;
            var label = new LinkedHashSet<String>();
            for (String key : List.of("name", "street", "district", "city", "state", "country")) {
                String value = properties.path(key).asText("").strip();
                if (!value.isEmpty()) label.add(value);
            }
            if (!label.isEmpty()) places.add(new Place(String.join(", ", label),
                    coordinates.path(0).asDouble(), coordinates.path(1).asDouble()));
        }
        return places;
    }

    private static HttpUrl.Builder searchRequest(String url, String query) {
        return HttpUrl.get(url).newBuilder().addQueryParameter("q", query).addQueryParameter("limit", "6");
    }

    @PostMapping("/route")
    public Route route(@RequestBody Directions input) {
        if (input.origin() == null || input.destination() == null || input.mode() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an origin, destination, and travel mode.");
        }
        input.origin().validate();
        input.destination().validate();
        String costing = switch (input.mode()) {
            case "walking" -> "pedestrian";
            case "cycling" -> "bicycle";
            case "driving" -> "auto";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported travel mode.");
        };
        String provider = requireProvider(routeUrl, "Directions are unavailable.");
        var payload = json.createObjectNode();
        payload.putArray("locations").addPOJO(toValhalla(input.origin())).addPOJO(toValhalla(input.destination()));
        payload.put("costing", costing);
        payload.put("shape_format", "polyline6");
        if (Boolean.TRUE.equals(input.compare())) payload.put("alternates", 2);
        var result = call(new Request.Builder().url(provider + "/route")
                .post(okhttp3.RequestBody.create(payload.toString(), MediaType.get("application/json"))).build());
        var alternatives = new ArrayList<Route>();
        if (Boolean.TRUE.equals(input.compare())) {
            for (var alternate : result.path("alternates")) {
                if (alternatives.size() == 2) break;
                try {
                    alternatives.add(parseRoute(alternate.path("trip"), List.of()));
                } catch (ResponseStatusException ignored) {
                    // A malformed alternate must not hide the primary route.
                }
            }
        }
        return parseRoute(result.path("trip"), alternatives);
    }

    private static Route parseRoute(JsonNode trip, List<Route> alternatives) {
        var coordinates = new ArrayList<List<Double>>();
        for (var leg : trip.path("legs")) {
            decodePolyline(leg.path("shape").asText(), coordinates);
        }
        if (coordinates.size() < 2) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No route was found.");
        return new Route(coordinates, trip.path("summary").path("length").asDouble(),
                trip.path("summary").path("time").asInt(), alternatives);
    }

    private static void decodePolyline(String shape, List<List<Double>> coordinates) {
        int latitude = 0;
        int longitude = 0;
        int[] cursor = {0};
        try {
            while (cursor[0] < shape.length()) {
                latitude += readDelta(shape, cursor);
                longitude += readDelta(shape, cursor);
                coordinates.add(List.of(longitude / 1e6, latitude / 1e6));
            }
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Directions returned an invalid route.");
        }
    }

    private static int readDelta(String shape, int[] cursor) {
        int value = 0;
        for (int shift = 0; shift <= 30 && cursor[0] < shape.length(); shift += 5) {
            int unit = shape.charAt(cursor[0]++) - 63;
            if (unit < 0 || unit > 63) break;
            value |= (unit & 31) << shift;
            if (unit < 32) return (value & 1) == 1 ? ~(value >>> 1) : value >>> 1;
        }
        throw new IllegalArgumentException("Incomplete polyline");
    }

    private static Map<String, Double> toValhalla(Point point) {
        return Map.of("lon", point.longitude(), "lat", point.latitude());
    }

    private static String requireProvider(String url, String unavailable) {
        if (url.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, unavailable);
        return url.strip().replaceAll("/+$", "");
    }

    private JsonNode call(Request request) {
        var identified = request.newBuilder().header("User-Agent", CLIENT_ID + "/1.0")
                .header("X-Client-Id", CLIENT_ID).build();
        try (var response = client.newCall(identified).execute()) {
            if (response.code() == 400 || response.code() == 404 || response.code() == 422) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No result was found.");
            }
            if (!response.isSuccessful() || response.body() == null) throw new IOException();
            return json.readTree(response.body().byteStream());
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Map search or directions is temporarily unavailable.");
        }
    }
}
