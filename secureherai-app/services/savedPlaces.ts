import api from "./api";

export type SavedPlaceInput = {
  placeName: string;
  address: string;
  latitude: number;
  longitude: number;
  img_url: string;
};

export type SavedPlace = SavedPlaceInput & { id: string };

const endpoint = "/favorite_place";

export async function listSavedPlaces() {
  const response = await api.request<{ favoritePlaces: SavedPlace[] }>(endpoint);
  return response.favoritePlaces;
}

export async function getSavedPlace(id: string) {
  const response = await api.request<{ favoritePlace: SavedPlace }>(
    endpoint + "/get_one?" + new URLSearchParams({ place_id: id }),
  );
  return response.favoritePlace;
}

export async function savePlace(place: SavedPlaceInput, id?: string) {
  await api.request(endpoint + (id ? "/update" : "/add"), {
    method: id ? "PUT" : "POST",
    body: JSON.stringify({ place_info: place, ...(id ? { place_id: id } : {}) }),
  });
}

export async function removeSavedPlace(id: string) {
  await api.request(endpoint + "/delete", { method: "DELETE", body: JSON.stringify({ place_id: id }) });
}
