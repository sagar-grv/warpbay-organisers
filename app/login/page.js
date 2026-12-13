import LoginForm from "./LoginForm";
// Read the sign-in options per request, not at build time: turning the emergency password on or off
// in the environment must take effect without a redeploy.
export const dynamic = "force-dynamic";

// Google sign-in is only offered when the OAuth client is actually configured on this
// deployment; without GOOGLE_CLIENT_ID the route sends people to an error page.
export default function Login() {
  return <LoginForm googleEnabled={Boolean(process.env.GOOGLE_CLIENT_ID)} passwordEnabled={Boolean(process.env.EMERGENCY_ADMIN_EMAIL)} />;
}
