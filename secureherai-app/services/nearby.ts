export type NearbyPreferences = { available: boolean; shareArea: boolean; receiveNotices: boolean };

export type NearbyNotice = {
  id: string;
  latitude: number;
  longitude: number;
  time: string;
  expiresAt: string;
};
