import { browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { exchangeableToken, firebaseAuth } from "./firebaseClient";

export async function firebaseGoogleIdToken(): Promise<string | null> {
  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(firebaseAuth(), provider, browserPopupRedirectResolver);
    return exchangeableToken(result.user);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "auth/popup-closed-by-user") return null;
    throw error;
  }
}
