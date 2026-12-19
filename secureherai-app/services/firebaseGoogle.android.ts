import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";
import { GoogleAuthProvider, signInWithCredential } from "firebase/auth";
import { exchangeableToken, firebaseAuth } from "./firebaseClient";
import { googleSignInError } from "./googleSignInError";

export async function firebaseGoogleIdToken(): Promise<string | null> {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) throw new Error("The Google OAuth web client ID is missing.");
  let selected;
  try {
    GoogleSignin.configure({ webClientId });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    selected = await GoogleSignin.signIn();
  } catch (error) {
    const failure = googleSignInError(error, "Google");
    if (!failure) return null;
    throw failure;
  }
  if (!isSuccessResponse(selected)) return null;
  try {
    const googleToken = selected.data.idToken;
    if (!googleToken) throw googleSignInError({ code: "MISSING_ID_TOKEN" }, "Google");
    const credential = GoogleAuthProvider.credential(googleToken);
    const result = await signInWithCredential(firebaseAuth(), credential).catch(error => {
      throw googleSignInError(error, "Firebase");
    });
    return await exchangeableToken(result.user);
  } finally {
    await GoogleSignin.signOut().catch(() => {});
  }
}
