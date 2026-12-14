import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";
import { GoogleAuthProvider, signInWithCredential } from "firebase/auth";
import { exchangeableToken, firebaseAuth } from "./firebaseClient";

export async function firebaseGoogleIdToken(): Promise<string | null> {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) throw new Error("The Google OAuth web client ID is missing.");
  GoogleSignin.configure({ webClientId });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const selected = await GoogleSignin.signIn();
  if (!isSuccessResponse(selected)) return null;
  const googleToken = selected.data.idToken;
  if (!googleToken) throw new Error("Google returned no ID token.");
  try {
    const credential = GoogleAuthProvider.credential(googleToken);
    const result = await signInWithCredential(firebaseAuth(), credential);
    return await exchangeableToken(result.user);
  } finally {
    await GoogleSignin.signOut().catch(() => {});
  }
}
